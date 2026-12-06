import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { pollUntil, withAbort } from "@rakazo/core";
import { bestEffort, getLogger } from "@rakazo/logging";
import type Docker from "dockerode";
import { followProgress } from "./computer-image.js";
import {
  computerDns,
  computerEgressSetting,
  docker,
  inspectSupervisorContainer,
  repositoryRoot,
  screenNetworkMode,
  setEffectiveComputerDns,
} from "./context.js";
import { computerEgressMode, getEgressCheckState, recheckComputerEgress } from "./egress.js";
import { EgressNotEnforced } from "./egress-probe.js";
import { fetchHostVpnStatus, vpnSocketPath } from "./vpn-manager.js";

export function resolveDefaultVpnImage(env: NodeJS.ProcessEnv = process.env): string {
  const image = env.RAKAZO_VPN_IMAGE?.trim();
  if (!image) return "rakazo-vpn:local";
  // Preserve explicit tag or digest (e.g. ghcr.io/gigglehacks/bondbot/vpn:latest or @sha256:...).
  const lastSlash = image.lastIndexOf("/");
  if (image.includes("@") || image.indexOf(":", lastSlash + 1) !== -1) {
    return image;
  }
  return `${image}:${env.RAKAZO_VPN_IMAGE_TAG?.trim() || "local"}`;
}

export const DEFAULT_VPN_IMAGE = resolveDefaultVpnImage();

export const DEFAULT_VPN_DNS = ["1.1.1.1", "1.0.0.1"];

const VPN_IMAGE_CONTEXT_FILES = [
  "infra/vpn-manager/Dockerfile",
  "infra/vpn-manager/entrypoint.sh",
  "infra/vpn-manager/rakazo-vpn-manager.py",
  "infra/vpn-manager/rakazo_vpn_events.py",
  "infra/vpn-manager/rakazo_vpn_http.py",
  "infra/vpn-manager/rakazo_vpn_profiles.py",
  "infra/vpn-manager/rakazo_vpn_tunnels.py",
  "infra/vpn-manager/rakazo_vpn_health.py",
  "infra/vpn-manager/rakazo_vpn_rotation.py",
  "infra/compose/restrict-computer-egress.sh",
] as const;

const EGRESS_SCRIPT_REL = "infra/compose/restrict-computer-egress.sh";
const VPN_SOCKET_DIR = "/var/run/rakazo-vpn";
const VPN_SOCKET_READY_TIMEOUT_MS = 20_000;
const EGRESS_SETUP_TIMEOUT_MS = 45_000;
const SYNC_RETRY_COOLDOWN_MS = 60_000;

export interface VpnSetupDiagnostics {
  dockerComputers: boolean;
  supervisorReachable: boolean;
  restrictedEgress: boolean;
  dnsConfigured: boolean;
  vpnManagerRunning: boolean;
  canAutoInstall: boolean;
  reason: string | null;
}

interface DockerHostCompatibility {
  supported: boolean;
  reason: string | null;
}

let cachedHostCompat: DockerHostCompatibility | undefined;
let activeSetup: Promise<void> | undefined;
let startupVpnProbe: Promise<void> | undefined;
let lastSyncFailureAt = 0;
let lastSocketPresent = false;

async function checkDockerHostCompatibility(): Promise<DockerHostCompatibility> {
  if (cachedHostCompat) return cachedHostCompat;
  try {
    const info = (await docker.info()) as {
      OSType?: string;
      OperatingSystem?: string;
      SecurityOptions?: string[];
    };
    const osType = (info.OSType ?? "").toLowerCase();
    const osName = info.OperatingSystem ?? "";
    const security = info.SecurityOptions ?? [];
    if (osType && osType !== "linux") {
      cachedHostCompat = {
        supported: false,
        reason: "Per-bot VPNs require a Linux Docker host.",
      };
      return cachedHostCompat;
    }
    if (osName.includes("Docker Desktop")) {
      cachedHostCompat = {
        supported: false,
        reason:
          "Docker Desktop runs containers inside a VM and cannot enforce host WireGuard rules.",
      };
      return cachedHostCompat;
    }
    if (security.some((entry) => entry.toLowerCase().includes("rootless"))) {
      cachedHostCompat = {
        supported: false,
        reason: "Rootless Docker cannot manage host WireGuard interfaces or firewall chains.",
      };
      return cachedHostCompat;
    }
    cachedHostCompat = { supported: true, reason: null };
    return cachedHostCompat;
  } catch {
    return {
      supported: false,
      reason: "Could not inspect the Docker daemon to verify host VPN support.",
    };
  }
}

export async function getVpnSetupDiagnostics(): Promise<VpnSetupDiagnostics> {
  const host = await checkDockerHostCompatibility();
  let canAutoInstall = host.supported;
  let reason = host.reason;

  if (canAutoInstall && screenNetworkMode === "internal") {
    canAutoInstall = false;
    reason = "Bot computers use a shared internal network (`SANDBOX_SCREEN_NETWORK=internal`).";
  }

  return {
    dockerComputers: true,
    supervisorReachable: true,
    restrictedEgress: computerEgressMode === "restricted",
    dnsConfigured: Boolean(computerDns?.length),
    vpnManagerRunning: Boolean(vpnSocketPath()),
    canAutoInstall,
    reason,
  };
}

/**
 * If the VPN manager socket is already present after a supervisor restart while
 * `SANDBOX_COMPUTER_EGRESS=auto` or `SANDBOX_COMPUTER_DNS` was omitted from `.env`, verify the
 * host rules and default public DNS once so Kill Switch works without manual env edits.
 */
export async function syncActiveVpnRuntime(): Promise<void> {
  const socketPresent = Boolean(vpnSocketPath());
  if (!socketPresent) {
    lastSocketPresent = false;
    return;
  }
  // Reset cooldown when the VPN socket newly appears (e.g. VPN container just started).
  if (!lastSocketPresent) {
    lastSocketPresent = true;
    lastSyncFailureAt = 0;
  }
  if (screenNetworkMode === "internal" || computerEgressSetting === "open") return;
  const needsProbe = getEgressCheckState() === "pending" || !computerDns?.length;
  if (!needsProbe) return;
  if (lastSyncFailureAt > 0 && Date.now() - lastSyncFailureAt < SYNC_RETRY_COOLDOWN_MS) {
    return;
  }
  startupVpnProbe ??= (async () => {
    const dnsToTest = computerDns?.length ? computerDns : DEFAULT_VPN_DNS;
    try {
      const verdict = await recheckComputerEgress(dnsToTest);
      if (verdict === "verified") {
        lastSyncFailureAt = 0;
        if (!computerDns?.length) {
          setEffectiveComputerDns(DEFAULT_VPN_DNS);
        }
      } else {
        lastSyncFailureAt = Date.now();
      }
    } catch (error) {
      lastSyncFailureAt = Date.now();
      if (!(error instanceof EgressNotEnforced)) {
        getLogger().warn("active VPN egress check failed", { error: String(error) });
      }
    }
  })().finally(() => {
    startupVpnProbe = undefined;
  });
  await startupVpnProbe;
}

async function ensureVpnImage(image: string): Promise<void> {
  try {
    await docker.getImage(image).inspect();
    return;
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode !== 404) {
      throw new Error(`Could not inspect ${image}: ${String(error)}`);
    }
  }
  await Promise.all(
    VPN_IMAGE_CONTEXT_FILES.map((file) => access(path.join(repositoryRoot, file), constants.R_OK)),
  );
  await followProgress((abortSignal) =>
    docker.buildImage(
      { context: repositoryRoot, src: [...VPN_IMAGE_CONTEXT_FILES] },
      { t: image, dockerfile: "infra/vpn-manager/Dockerfile", version: "2", abortSignal },
    ),
  );
  await docker.getImage(image).inspect();
}

async function applyHostEgressRulesWithImage(image: string): Promise<void> {
  const scriptPath = path.join(repositoryRoot, EGRESS_SCRIPT_REL);
  const scriptB64 = await readFile(scriptPath)
    .then((buf) => buf.toString("base64"))
    .catch(() => "");
  // Match entrypoint.sh backend selection so iptables writes to whichever backend owns DOCKER-USER.
  const command = [
    "set -eu",
    'has_docker_user() { "$1" -L DOCKER-USER -n >/dev/null 2>&1; }',
    "count() { \"$1\" 2>/dev/null | grep -c '^-' || true; }",
    "if has_docker_user iptables-nft && ! has_docker_user iptables-legacy; then",
    "  mode=nft",
    "elif has_docker_user iptables-legacy && ! has_docker_user iptables-nft; then",
    "  mode=legacy",
    "else",
    "  legacy=$(count iptables-legacy-save)",
    "  nft=$(count iptables-nft-save)",
    "  mode=nft",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: POSIX shell parameter expansion inside sh -c
    '  [ "${legacy:-0}" -gt "${nft:-0}" ] && mode=legacy',
    "fi",
    "mkdir -p /usr/local/rakazo-bin",
    "for tool in iptables iptables-save iptables-restore ip6tables ip6tables-save ip6tables-restore; do",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: POSIX shell parameter expansion inside sh -c
    '  ln -sf "$(command -v "${tool%%-*}-$mode${tool#"${tool%%-*}"}")" "/usr/local/rakazo-bin/$tool"',
    "done",
    'export PATH="/usr/local/rakazo-bin:$PATH"',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: POSIX shell parameter expansion inside sh -c
    'if [ -n "${RAKAZO_EGRESS_SCRIPT_B64:-}" ]; then',
    "  printf '%s' \"$RAKAZO_EGRESS_SCRIPT_B64\" | base64 -d > /tmp/egress.sh",
    "  bash /tmp/egress.sh --apply",
    "elif [ -f /usr/local/lib/rakazo/restrict-computer-egress.sh ]; then",
    "  bash /usr/local/lib/rakazo/restrict-computer-egress.sh --apply",
    "else",
    '  echo "restrict-computer-egress.sh is missing from both host and VPN image" >&2',
    "  exit 1",
    "fi",
  ].join("\n");

  const container = await docker.createContainer({
    Image: image,
    Entrypoint: ["/bin/sh", "-c"],
    Cmd: [command],
    Env: scriptB64 ? [`RAKAZO_EGRESS_SCRIPT_B64=${scriptB64}`] : [],
    HostConfig: {
      NetworkMode: "host",
      Privileged: true,
    },
  });
  try {
    await container.start();
    const waitResult = (await withAbort(
      container.wait(),
      AbortSignal.timeout(EGRESS_SETUP_TIMEOUT_MS),
    )) as { StatusCode?: number };
    if (waitResult.StatusCode !== 0) {
      const logBuffer = await bestEffort(
        "read egress setup container logs",
        container.logs({ stdout: true, stderr: true }),
      );
      const detail = logBuffer ? String(logBuffer).trim().slice(-400) : "";
      throw new Error(
        detail
          ? `Could not install host firewall rules: ${detail}`
          : `Host firewall setup exited with status ${waitResult.StatusCode ?? "unknown"}.`,
      );
    }
  } finally {
    await bestEffort("remove temporary egress setup container", container.remove({ force: true }));
  }
}

async function resolveHostMounts(): Promise<{
  projectName: string;
  dockerSockSource: string;
  vpnSockSource: string;
  vpnDataVolume: string;
}> {
  const info = await inspectSupervisorContainer();
  const projectName = info?.Config?.Labels?.["com.docker.compose.project"]?.trim() || "rakazo";
  const mounts = info?.Mounts ?? [];
  const dockerMount = mounts.find((m) => m.Destination === "/var/run/docker.sock");
  const vpnMount = mounts.find((m) => m.Destination === VPN_SOCKET_DIR);
  return {
    projectName,
    dockerSockSource: dockerMount?.Source || "/var/run/docker.sock",
    vpnSockSource: vpnMount?.Source || VPN_SOCKET_DIR,
    vpnDataVolume: `${projectName}_vpn-data`,
  };
}

function matchesVpnContainer(container: Docker.ContainerInfo, projectName: string): boolean {
  const labels = container.Labels ?? {};
  if (
    labels["com.docker.compose.service"] === "vpn" &&
    (!labels["com.docker.compose.project"] || labels["com.docker.compose.project"] === projectName)
  ) {
    return true;
  }
  const names = container.Names ?? [];
  return names.some((name) => name === "/rakazo-vpn" || name === `/${projectName}-vpn-1`);
}

async function ensureVpnManagerContainer(image: string): Promise<void> {
  const { projectName, dockerSockSource, vpnSockSource, vpnDataVolume } = await resolveHostMounts();
  const containers = await docker.listContainers({ all: true });
  const existing = containers.find((entry) => matchesVpnContainer(entry, projectName));
  if (existing) {
    if (existing.State !== "running") {
      await docker.getContainer(existing.Id).start();
    }
    return;
  }
  const container = await docker.createContainer({
    name: `${projectName}-vpn-1`,
    Image: image,
    Labels: {
      "com.docker.compose.project": projectName,
      "com.docker.compose.service": "vpn",
      "com.docker.compose.oneoff": "False",
    },
    HostConfig: {
      NetworkMode: "host",
      Privileged: true,
      RestartPolicy: { Name: "unless-stopped" },
      Binds: [
        `${dockerSockSource}:/var/run/docker.sock`,
        `${vpnSockSource}:${VPN_SOCKET_DIR}`,
        `${vpnDataVolume}:/data`,
      ],
    },
  });
  await container.start();
}

export async function setupHostVpn(): Promise<void> {
  activeSetup ??= (async () => {
    const diagnostics = await getVpnSetupDiagnostics();
    if (!diagnostics.canAutoInstall) {
      throw new Error(diagnostics.reason ?? "Automatic VPN setup is not supported on this host.");
    }

    const image = DEFAULT_VPN_IMAGE;
    await ensureVpnImage(image);

    const dnsToTest = computerDns?.length ? computerDns : DEFAULT_VPN_DNS;
    const egressOpts = { allowOpenOverride: true };
    let verdict = await recheckComputerEgress(dnsToTest, egressOpts).catch((error) => {
      if (error instanceof EgressNotEnforced) return "missing" as const;
      throw error;
    });

    if (verdict !== "verified") {
      await applyHostEgressRulesWithImage(image);
      verdict = await recheckComputerEgress(dnsToTest, egressOpts).catch((error) => {
        if (error instanceof EgressNotEnforced) {
          throw new Error(error.message);
        }
        throw error;
      });
    }

    if (computerEgressMode !== "restricted") {
      throw new Error(
        "Host firewall rules could not be verified. Run `sudo bash infra/compose/restrict-computer-egress.sh` on the host.",
      );
    }
    lastSyncFailureAt = 0;
    if (!computerDns?.length && verdict === "verified") {
      setEffectiveComputerDns(DEFAULT_VPN_DNS);
    }

    await ensureVpnManagerContainer(image);

    await pollUntil(
      async () => {
        if (!vpnSocketPath()) return false;
        try {
          const status = await fetchHostVpnStatus();
          return Boolean(status.supported);
        } catch {
          return false;
        }
      },
      {
        intervalMs: 400,
        timeoutMs: VPN_SOCKET_READY_TIMEOUT_MS,
        waitingFor: "VPN manager socket to become ready",
      },
    );
  })().finally(() => {
    activeSetup = undefined;
  });
  await activeSetup;
}
