import { createHash } from "node:crypto";
import { ORPCError } from "@orpc/server";
import type {
  AddVpnProfilesInput,
  AddVpnProfilesResult,
  BotVpnStatus,
  ComputerMode,
  ComputerVpnOverview,
  ComputerVpnRuntimeState,
  VpnProfileCooldown,
  VpnProfileInfo,
  VpnSetupStatus,
  VpnSwitchPrompt,
  VpnTestOutcome,
  VpnTestResult,
} from "@rakazo/contracts";
import { VPN_PROFILES_PER_SPACE } from "@rakazo/contracts";
import { ClientError, retry } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  readVpnFallbackProfiles,
  resolvePendingPromptsForComputer,
  runAsSystem,
  stripProfileFromFallbacks,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";

export interface SupervisorVpnEnv {
  sandboxProvider: string;
  sandboxSupervisorUrl?: string;
  sandboxSupervisorToken?: string;
}

interface SupervisorVpnBridgeState {
  bridge: string;
  profile: string | null;
  locked: boolean;
  running: boolean;
  state: ComputerVpnRuntimeState;
  exitIp: string | null;
  exitCountry: string | null;
}

/** A profile as the host reports it: `owner` is the Space that uploaded it, none for the operator's. */
export interface HostVpnProfile {
  id: string;
  name?: string;
  owner?: string | null;
  countryCode: string;
  countryName: string;
  serverLabel: string;
  up: boolean;
  handshakeAgeSec: number | null;
  endpoint?: string | null;
  exitIp?: string | null;
  exitCountry?: string | null;
  latencyMs?: number | null;
  failReason?: string | null;
  cooldown?: VpnProfileCooldown | null;
}

export interface SupervisorVpnStatusResponse {
  supported: boolean;
  killSwitchAvailable?: boolean;
  hostIp: string | null;
  hostCountry: string | null;
  profiles: HostVpnProfile[];
  bridges: Record<string, SupervisorVpnBridgeState>;
  setup?: Omit<VpnSetupStatus, "canManageSetup">;
}

/** A VPN request the person can fix: a bad file, a VPN still in use, one that is not theirs. */
export class VpnProfileError extends ClientError {}

/**
 * BondBot: where each VPN last came out, from tests and from bots using it. Kept per process; a
 * bot on the VPN or a new test fills it again after a restart.
 */
const lastProfileExit = new Map<string, string>();

/** The host part of a WireGuard endpoint: `1.2.3.4:51820` or `[2001:db8::1]:51820`. */
export function endpointHost(endpoint: string | null | undefined): string | null {
  if (!endpoint) return null;
  const bracketed = /^\[([^\]]+)\]:\d+$/.exec(endpoint);
  if (bracketed) return bracketed[1] ?? null;
  const at = endpoint.lastIndexOf(":");
  return at > 0 && endpoint.indexOf(":") === at ? endpoint.slice(0, at) : endpoint;
}

function toProfileInfo(profile: HostVpnProfile): VpnProfileInfo {
  const exitIp = profile.exitIp ?? lastProfileExit.get(profile.id) ?? null;
  return {
    exitIp,
    exitCountry: profile.exitCountry ?? null,
    latencyMs: profile.latencyMs ?? null,
    failReason: profile.failReason ?? null,
    serverIp: endpointHost(profile.endpoint),
    id: profile.id,
    name: profile.name || profile.serverLabel || profile.id,
    countryCode: profile.countryCode,
    countryName: profile.countryName,
    serverLabel: profile.serverLabel,
    up: profile.up,
    handshakeAgeSec: profile.handshakeAgeSec,
    shared: !profile.owner,
    ...(profile.cooldown ? { cooldown: profile.cooldown } : {}),
  };
}

/** The profiles a Space may see and assign: its own uploads and the operator's shared files. */
export function visibleVpnProfiles(profiles: HostVpnProfile[], spaceId: string): VpnProfileInfo[] {
  return profiles
    .filter((profile) => !profile.owner || profile.owner === spaceId)
    .map(toProfileInfo);
}

export function bridgeNameForHomeKey(homeKey: string): string {
  const hash = createHash("sha256").update(homeKey).digest("hex").slice(0, 7);
  return `rakazo-c${hash}`;
}

export function supervisorVpnCredentials(
  env: SupervisorVpnEnv | undefined,
): { url: string; token: string } | undefined {
  if (
    env?.sandboxProvider !== "docker" ||
    !env.sandboxSupervisorToken ||
    !env.sandboxSupervisorUrl
  ) {
    return undefined;
  }
  return {
    url: env.sandboxSupervisorUrl.replace(/\/$/, ""),
    token: env.sandboxSupervisorToken,
  };
}

const supervisorCredentials = supervisorVpnCredentials;

function fallbackVpnSetup(
  env: SupervisorVpnEnv | undefined,
  reason: string,
  supervisorReachable = false,
): Omit<VpnSetupStatus, "canManageSetup"> {
  return {
    dockerComputers: env?.sandboxProvider === "docker",
    supervisorReachable,
    restrictedEgress: false,
    dnsConfigured: false,
    vpnManagerRunning: false,
    canAutoInstall: false,
    reason,
  };
}

export async function fetchSupervisorVpnStatus(
  env: SupervisorVpnEnv | undefined,
): Promise<SupervisorVpnStatusResponse> {
  const creds = supervisorCredentials(env);
  if (!creds) {
    const reason =
      env?.sandboxProvider !== "docker"
        ? "Per-bot VPNs require Docker bot computers (`SANDBOX_PROVIDER=docker`)."
        : "Docker supervisor connection (`SANDBOX_SUPERVISOR_URL` / token) is not configured.";
    return {
      supported: false,
      hostIp: null,
      hostCountry: null,
      profiles: [],
      bridges: {},
      setup: fallbackVpnSetup(env, reason, false),
    };
  }
  try {
    const res = await fetch(`${creds.url}/vpn/status`, {
      headers: { authorization: `Bearer ${creds.token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      getLogger().warn("supervisor vpn status failed", { status: res.status });
      return {
        supported: false,
        hostIp: null,
        hostCountry: null,
        profiles: [],
        bridges: {},
        setup: fallbackVpnSetup(env, `The Docker supervisor answered ${res.status}.`, false),
      };
    }
    return (await res.json()) as SupervisorVpnStatusResponse;
  } catch (error) {
    getLogger().warn("supervisor vpn status unreachable", { error: String(error) });
    return {
      supported: false,
      hostIp: null,
      hostCountry: null,
      profiles: [],
      bridges: {},
      setup: fallbackVpnSetup(env, "The Docker supervisor could not be reached.", false),
    };
  }
}

export async function setupSupervisorVpn(
  env: SupervisorVpnEnv | undefined,
): Promise<SupervisorVpnStatusResponse> {
  const creds = supervisorCredentials(env);
  if (!creds) {
    throw new VpnProfileError("BAD_REQUEST", "VPNs need Docker bot computers on this server.");
  }
  const res = await fetch(`${creds.url}/vpn/setup`, {
    method: "POST",
    headers: { authorization: `Bearer ${creds.token}`, "content-type": "application/json" },
    body: JSON.stringify({}),
    signal: AbortSignal.timeout(180_000),
  });
  const data = (await res.json().catch(() => ({}))) as SupervisorVpnStatusResponse & {
    error?: string;
  };
  if (!res.ok) {
    throw new VpnProfileError("BAD_REQUEST", data.error ?? `VPN setup failed (${res.status}).`);
  }
  return data;
}

export async function setSupervisorHomeVpn(
  env: SupervisorVpnEnv | undefined,
  homeKey: string,
  policy: { profile: string | null; locked: boolean },
): Promise<SupervisorVpnBridgeState> {
  const creds = supervisorCredentials(env);
  if (!creds) {
    throw new ORPCError("BAD_REQUEST", {
      message: "Per-computer VPN requires the Docker supervisor",
    });
  }
  const res = await fetch(`${creds.url}/vpn/homes/${encodeURIComponent(homeKey)}`, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${creds.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(policy),
    signal: AbortSignal.timeout(12_000),
  });
  const body = (await res.json().catch(() => ({}))) as SupervisorVpnBridgeState & {
    error?: string;
  };
  if (!res.ok) {
    throw new ORPCError(res.status === 400 ? "BAD_REQUEST" : "INTERNAL_SERVER_ERROR", {
      message: supervisorVpnMessage(
        res.status,
        body.error,
        "Supervisor VPN update failed",
        "update",
      ),
    });
  }
  return body;
}

/**
 * A supervisor refusal (4xx) explains itself to the member. A failure (5xx) can carry raw VPN
 * manager output such as iptables stderr or host paths, so it is logged and not shown.
 */
export function supervisorVpnMessage(
  status: number,
  detail: string | undefined,
  fallback: string,
  operation: string,
): string {
  if (status < 500 && detail) return detail;
  if (detail) getLogger().warn("supervisor vpn request failed", { operation, status, detail });
  return `${fallback} (${status})`;
}

export interface SupervisorVpnRotateResponse {
  previousProfile: string | null;
  profile: string;
  profileName: string;
  countryCode: string;
  countryName: string;
  bridge: SupervisorVpnBridgeState;
}

export async function rotateSupervisorHomeVpn(
  env: SupervisorVpnEnv | undefined,
  homeKey: string,
  input: {
    country?: string;
    reason?: string;
    domain?: string;
    cooldownSec?: number;
    owner?: string;
  },
): Promise<SupervisorVpnRotateResponse> {
  const creds = supervisorCredentials(env);
  if (!creds) {
    throw new ORPCError("BAD_REQUEST", {
      message: "Per-computer VPN requires the Docker supervisor",
    });
  }
  const res = await fetch(`${creds.url}/vpn/homes/${encodeURIComponent(homeKey)}/rotate`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${creds.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as SupervisorVpnRotateResponse & {
    error?: string;
  };
  if (!res.ok) {
    const code =
      res.status === 409
        ? "CONFLICT"
        : res.status === 400
          ? "BAD_REQUEST"
          : "INTERNAL_SERVER_ERROR";
    throw new ORPCError(code, {
      message: supervisorVpnMessage(
        res.status,
        body.error,
        "Supervisor VPN rotation failed",
        "rotate",
      ),
    });
  }
  return body;
}

export async function clearSupervisorVpnCooldown(
  env: SupervisorVpnEnv | undefined,
  spaceId: string,
  id: string,
  domain?: string,
): Promise<{ ok: true; cleared: boolean }> {
  await assertVpnProfileVisible(env, spaceId, id);
  const creds = supervisorCredentials(env);
  if (!creds) {
    throw new ORPCError("BAD_REQUEST", {
      message: "Per-computer VPN requires the Docker supervisor",
    });
  }
  const res = await fetch(`${creds.url}/vpn/profiles/${encodeURIComponent(id)}/clear-cooldown`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${creds.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(domain ? { domain } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as { cleared?: boolean; error?: string };
  if (!res.ok) {
    throw new ORPCError(res.status === 400 ? "BAD_REQUEST" : "INTERNAL_SERVER_ERROR", {
      message: supervisorVpnMessage(
        res.status,
        body.error,
        "VPN cooldown clear failed",
        "cooldown",
      ),
    });
  }
  return { ok: true, cleared: Boolean(body.cleared) };
}

export async function rotateBotComputerVpn(
  prisma: PrismaClient,
  env: SupervisorVpnEnv | undefined,
  spaceId: string,
  bot: { id: string; computer: { id: string; homeKey: string } },
  input: { country?: string; reason?: string; domain?: string; cooldownSec?: number },
) {
  const rotated = await rotateSupervisorHomeVpn(env, bot.computer.homeKey, {
    country: input.country,
    reason: input.reason,
    domain: input.domain,
    cooldownSec: input.cooldownSec,
    owner: spaceId,
  });
  const updatedComputer = await prisma.computer.update({
    where: { id: bot.computer.id },
    data: { vpnProfile: rotated.profile },
    select: {
      id: true,
      scope: true,
      homeKey: true,
      state: true,
      vpnProfile: true,
      vpnLocked: true,
      vpnFallbackProfiles: true,
      vpnAutoFallback: true,
    },
  });
  await resolvePendingPromptsForComputer(prisma, bot.computer.id, "switched", {
    resolvedProfile: rotated.profile,
  });
  return {
    previousProfile: rotated.previousProfile,
    profile: rotated.profile,
    profileName: rotated.profileName,
    countryCode: rotated.countryCode,
    countryName: rotated.countryName,
    status: buildBotVpnStatus(bot.id, updatedComputer, rotated.bridge, null, null),
  };
}

export async function listSpaceBotsForVpn(prisma: PrismaClient, spaceId: string) {
  return prisma.bot.findMany({
    where: { spaceId, archivedAt: null },
    select: {
      id: true,
      computer: {
        select: {
          id: true,
          scope: true,
          homeKey: true,
          state: true,
          vpnProfile: true,
          vpnLocked: true,
          vpnFallbackProfiles: true,
          vpnAutoFallback: true,
        },
      },
    },
  });
}

/** After a restart the supervisor can come up later than the API, so this keeps trying for minutes. */
const RECONCILE_ATTEMPTS = 12;

/** Sends every saved VPN choice and Kill Switch to the host again, so none is lost to a restart. */
export async function reconcileAllComputerVpns(
  prisma: PrismaClient,
  env: SupervisorVpnEnv | undefined,
  delay?: (ms: number) => Promise<void>,
): Promise<void> {
  const creds = supervisorCredentials(env);
  if (!creds) return;
  try {
    await retry(
      async () => {
        const computers = await runAsSystem("vpn.reconcile", () =>
          prisma.computer.findMany({
            where: {
              OR: [{ vpnProfile: { not: null } }, { vpnLocked: true }],
            },
            select: {
              homeKey: true,
              vpnProfile: true,
              vpnLocked: true,
            },
          }),
        );
        const homes = computers.map((computer) => ({
          homeKey: computer.homeKey,
          profile: computer.vpnProfile,
          locked: computer.vpnLocked,
        }));
        const res = await fetch(`${creds.url}/vpn/reconcile`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${creds.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ homes }),
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) throw new Error(`The supervisor answered ${res.status}.`);
      },
      { attempts: RECONCILE_ATTEMPTS, retryable: () => true, ...(delay ? { delay } : {}) },
    );
  } catch (error) {
    getLogger().warn("initial computer VPN reconcile failed", { error: String(error) });
  }
}

export function buildBotVpnStatus(
  botId: string,
  computer: {
    id: string;
    scope: string;
    homeKey: string;
    state: string;
    vpnProfile: string | null;
    vpnLocked: boolean;
    vpnFallbackProfiles?: unknown;
    vpnAutoFallback?: boolean;
  },
  bridgeState: SupervisorVpnBridgeState | undefined,
  hostIp: string | null,
  hostCountry: string | null,
): BotVpnStatus {
  const computerMode: ComputerMode = computer.scope === "dedicated" ? "dedicated" : "team";
  let state: ComputerVpnRuntimeState = bridgeState?.state ?? "stopped";
  let exitIp = bridgeState?.exitIp ?? null;
  let exitCountry = bridgeState?.exitCountry ?? null;

  if (!bridgeState) {
    if (computer.state !== "running") {
      state = "stopped";
    } else if (computer.vpnProfile) {
      state = computer.vpnLocked ? "blocked" : "fallback";
      if (state === "fallback") {
        exitIp = hostIp;
        exitCountry = hostCountry;
      }
    } else {
      state = "direct";
      exitIp = hostIp;
      exitCountry = hostCountry;
    }
  } else if (
    !computer.vpnProfile &&
    !computer.vpnLocked &&
    (state === "blocked" || state === "fallback" || state === "starting")
  ) {
    // A computer with no VPN or Kill Switch cannot be blocked or in VPN fallback.
    state = "direct";
    exitIp = exitIp ?? hostIp;
    exitCountry = exitCountry ?? hostCountry;
  }

  return {
    botId,
    computerId: computer.id,
    computerMode,
    vpnProfile: computer.vpnProfile,
    vpnLocked: computer.vpnLocked,
    fallbackProfiles: readVpnFallbackProfiles(computer.id, computer.vpnFallbackProfiles),
    autoFallback: Boolean(computer.vpnAutoFallback),
    state,
    exitIp,
    exitCountry,
  };
}

export interface PendingVpnPromptRow {
  id: string;
  computerId: string;
  botId: string | null;
  failedProfile: string;
  suggestedProfile: string | null;
  failureReason: string | null;
  createdAt: Date;
}

export function assembleVpnOverview(
  bots: Array<{
    id: string;
    computer: {
      id: string;
      scope: string;
      homeKey: string;
      state: string;
      vpnProfile: string | null;
      vpnLocked: boolean;
      vpnFallbackProfiles?: unknown;
      vpnAutoFallback?: boolean;
    } | null;
  }>,
  supervisorStatus: SupervisorVpnStatusResponse,
  spaceId: string,
  canManageSetup?: boolean,
  pendingPromptRows: readonly PendingVpnPromptRow[] = [],
): ComputerVpnOverview {
  for (const bridge of Object.values(supervisorStatus.bridges)) {
    if (bridge.profile && bridge.state === "vpn" && bridge.exitIp) {
      lastProfileExit.set(bridge.profile, bridge.exitIp);
    }
  }
  const byBot: Record<string, BotVpnStatus> = {};
  const fallbacksByComputer = new Map<string, string[]>();
  const botByComputer = new Map<string, string>();
  for (const bot of bots) {
    if (!bot.computer) continue;
    const bridge = bridgeNameForHomeKey(bot.computer.homeKey);
    const status = buildBotVpnStatus(
      bot.id,
      bot.computer,
      supervisorStatus.bridges[bridge],
      supervisorStatus.hostIp,
      supervisorStatus.hostCountry,
    );
    byBot[bot.id] = status;
    fallbacksByComputer.set(bot.computer.id, status.fallbackProfiles ?? []);
    if (!botByComputer.has(bot.computer.id)) botByComputer.set(bot.computer.id, bot.id);
  }
  const visible = visibleVpnProfiles(supervisorStatus.profiles, spaceId);
  const visibleIds = new Set(visible.map((p) => p.id));
  const pendingPrompts: VpnSwitchPrompt[] = pendingPromptRows.map((row) => {
    const suggested =
      row.suggestedProfile && visibleIds.has(row.suggestedProfile) ? row.suggestedProfile : null;
    const configured = fallbacksByComputer.get(row.computerId) ?? [];
    return {
      id: row.id,
      computerId: row.computerId,
      botId: row.botId ?? botByComputer.get(row.computerId) ?? null,
      failedProfile: row.failedProfile,
      suggestedProfile: suggested,
      isConfiguredFallback: Boolean(suggested && configured.includes(suggested)),
      failureReason: row.failureReason,
      createdAt: row.createdAt.toISOString(),
    };
  });
  return {
    supported: supervisorStatus.supported,
    killSwitchAvailable: supervisorStatus.killSwitchAvailable ?? false,
    hostIp: supervisorStatus.hostIp,
    hostCountry: supervisorStatus.hostCountry,
    profiles: visible,
    bots: byBot,
    pendingPrompts,
    ...(supervisorStatus.setup
      ? {
          setup: {
            ...supervisorStatus.setup,
            ...(canManageSetup === undefined ? {} : { canManageSetup }),
          },
        }
      : {}),
  };
}

async function supervisorVpnCall<T>(
  env: SupervisorVpnEnv | undefined,
  method: "POST" | "DELETE",
  path: string,
  body: unknown,
): Promise<T> {
  const creds = supervisorCredentials(env);
  if (!creds) {
    throw new VpnProfileError("BAD_REQUEST", "VPNs need bot computers on this server.");
  }
  const res = await fetch(`${creds.url}${path}`, {
    method,
    headers: { authorization: `Bearer ${creds.token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(35_000),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (res.status === 400 || res.status === 409) {
    throw new VpnProfileError(
      res.status === 409 ? "CONFLICT" : "BAD_REQUEST",
      data.error ?? "The VPN could not be changed.",
    );
  }
  if (!res.ok) throw new Error(data.error ?? `Supervisor VPN request failed (${res.status})`);
  return data;
}

/** The profile as this Space sees it, or a refusal when it is someone else's or gone. */
async function visibleProfile(
  env: SupervisorVpnEnv | undefined,
  spaceId: string,
  id: string,
): Promise<{ profile: VpnProfileInfo; owned: boolean }> {
  const status = await fetchSupervisorVpnStatus(env);
  const found = status.profiles.find((profile) => profile.id === id);
  if (!found || (found.owner && found.owner !== spaceId)) {
    throw new VpnProfileError("NOT_FOUND", "That VPN is no longer available.");
  }
  return { profile: toProfileInfo(found), owned: found.owner === spaceId };
}

export async function assertVpnProfileVisible(
  env: SupervisorVpnEnv | undefined,
  spaceId: string,
  id: string,
): Promise<void> {
  await visibleProfile(env, spaceId, id);
}

export async function assertVpnProfilesVisible(
  env: SupervisorVpnEnv | undefined,
  spaceId: string,
  ids: readonly string[],
): Promise<Set<string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const status = await fetchSupervisorVpnStatus(env);
  const allowed = new Set(visibleVpnProfiles(status.profiles, spaceId).map((p) => p.id));
  for (const id of unique) {
    if (!allowed.has(id)) {
      throw new VpnProfileError("NOT_FOUND", "That VPN is no longer available.");
    }
  }
  return allowed;
}

export async function addVpnProfiles(
  env: SupervisorVpnEnv | undefined,
  spaceId: string,
  input: AddVpnProfilesInput,
): Promise<AddVpnProfilesResult> {
  if (!supervisorCredentials(env)) {
    throw new VpnProfileError("BAD_REQUEST", "VPNs need bot computers on this server.");
  }
  const result: AddVpnProfilesResult = { added: [], failed: [] };
  const status = await fetchSupervisorVpnStatus(env);
  let owned = status.profiles.filter((profile) => profile.owner === spaceId).length;
  // One at a time: each brings a tunnel up on the host.
  for (const file of input.files) {
    if (owned >= VPN_PROFILES_PER_SPACE) {
      result.failed.push({
        name: file.name,
        message: `This space already has ${VPN_PROFILES_PER_SPACE} VPNs. Remove one first.`,
      });
      continue;
    }
    try {
      const added = await supervisorVpnCall<HostVpnProfile>(env, "POST", "/vpn/profiles", {
        name: file.name,
        config: file.config,
        owner: spaceId,
      });
      result.added.push(toProfileInfo({ ...added, up: false, handshakeAgeSec: null }));
      owned += 1;
    } catch (error) {
      if (!(error instanceof VpnProfileError)) {
        getLogger().warn("vpn profile upload failed", { error: String(error) });
      }
      result.failed.push({
        name: file.name,
        message:
          error instanceof VpnProfileError
            ? error.message
            : "This file could not be added. Try again.",
      });
    }
  }
  return result;
}

export async function removeVpnProfile(
  prisma: PrismaClient,
  env: SupervisorVpnEnv | undefined,
  spaceId: string,
  id: string,
): Promise<void> {
  const { owned } = await visibleProfile(env, spaceId, id);
  if (!owned) {
    throw new VpnProfileError(
      "BAD_REQUEST",
      "This VPN was added on the server, so it can only be removed there.",
    );
  }
  const users = await prisma.bot.findMany({
    where: { spaceId, computer: { vpnProfile: id } },
    select: { name: true, archivedAt: true },
    orderBy: { name: "asc" },
  });
  if (users.length > 0) {
    const labels = users.map((bot) => (bot.archivedAt ? `${bot.name} (archived)` : bot.name));
    throw new VpnProfileError(
      "CONFLICT",
      `${labels.join(", ")} still ${users.length === 1 ? "uses" : "use"} this VPN. Pick another VPN for ${users.length === 1 ? "it" : "them"} first.`,
    );
  }
  await supervisorVpnCall(env, "DELETE", `/vpn/profiles/${encodeURIComponent(id)}`, {
    owner: spaceId,
  });
  await stripProfileFromFallbacks(prisma, spaceId, id);
  await prisma.vpnSwitchPrompt.updateMany({
    where: { spaceId, status: "pending", suggestedProfile: id },
    data: { suggestedProfile: null },
  });
}

export async function testVpnProfile(
  env: SupervisorVpnEnv | undefined,
  spaceId: string,
  id: string,
): Promise<VpnTestResult> {
  await visibleProfile(env, spaceId, id);
  const tested = await supervisorVpnCall<{
    profile: HostVpnProfile;
    result: VpnTestOutcome;
    exitIp: string | null;
    exitCountry: string | null;
    latencyMs?: number | null;
  }>(env, "POST", `/vpn/profiles/${encodeURIComponent(id)}/test`, {});
  if (tested.result === "connected" && tested.exitIp) lastProfileExit.set(id, tested.exitIp);
  return {
    profile: toProfileInfo(tested.profile),
    outcome: tested.result,
    exitIp: tested.exitIp,
    exitCountry: tested.exitCountry,
    latencyMs: tested.latencyMs ?? null,
  };
}

/** Clears a dedicated computer's VPN policy on the host and DB when a bot leaves it for Team computer. */
export async function clearOrphanDedicatedVpn(
  prisma: PrismaClient,
  env: SupervisorVpnEnv | undefined,
  computer:
    | { id: string; scope: string; homeKey: string; vpnProfile: string | null; vpnLocked: boolean }
    | null
    | undefined,
  botId: string,
): Promise<void> {
  if (computer?.scope !== "dedicated" || (!computer.vpnProfile && !computer.vpnLocked)) {
    return;
  }
  await setSupervisorHomeVpn(env, computer.homeKey, { profile: null, locked: false }).catch(
    (error) => {
      getLogger().warn("dedicated computer VPN cleanup failed", {
        botId,
        error: error instanceof Error ? error.message : String(error),
      });
    },
  );
  await prisma.computer.updateMany({
    where: { id: computer.id },
    data: { vpnProfile: null, vpnLocked: false },
  });
  await resolvePendingPromptsForComputer(prisma, computer.id, "recovered");
}

/**
 * Clears VPN bridge rules for all computers belonging to a deleted Space and removes any
 * Space-owned WireGuard profiles from the VPN manager via the supervisor.
 */
export async function cleanupSpaceVpns(
  env: SupervisorVpnEnv | undefined,
  spaceId: string,
  homeKeys: readonly string[],
): Promise<void> {
  if (!supervisorCredentials(env)) return;
  const uniqueHomeKeys = [...new Set(homeKeys.filter(Boolean))];
  await Promise.allSettled(
    uniqueHomeKeys.map((homeKey) =>
      setSupervisorHomeVpn(env, homeKey, { profile: null, locked: false }).catch((error) => {
        getLogger().warn("space deletion VPN bridge cleanup failed", {
          spaceId,
          homeKey,
          error: error instanceof Error ? error.message : String(error),
        });
      }),
    ),
  );
  try {
    const status = await fetchSupervisorVpnStatus(env);
    if (!status.supported) return;
    const ownedProfiles = status.profiles.filter((profile) => profile.owner === spaceId);
    for (const profile of ownedProfiles) {
      await supervisorVpnCall(env, "DELETE", `/vpn/profiles/${encodeURIComponent(profile.id)}`, {
        owner: spaceId,
      }).catch((error) => {
        getLogger().warn("space deletion VPN profile cleanup failed", {
          spaceId,
          profileId: profile.id,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }
  } catch (error) {
    getLogger().warn("space deletion VPN status lookup failed", {
      spaceId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
