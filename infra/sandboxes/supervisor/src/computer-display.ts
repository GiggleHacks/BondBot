import { createHash } from "node:crypto";

export type ComputerDisplayMode = "always" | "on-demand";

export interface ComputerDisplayOptions {
  /** Display lifecycle mode: wake on demand (default), or always boot Xvnc/Xvfb+noVNC. */
  displayMode?: ComputerDisplayMode;
  displayIdleSec?: number;
  /** Optional Vaultwarden base URL passed to bundled botvault as BOTVAULT_URL. */
  botvaultUrl?: string;
  /** Screen geometry WxH passed to Xvnc/Xvfb/browser (e.g. deterministic per-bot jitter). */
  screenGeometry?: string;
}

export const COMPUTER_DISPLAY_MODE_ENV = "RAKAZO_COMPUTER_DISPLAY_MODE";
export const COMPUTER_DISPLAY_IDLE_ENV = "RAKAZO_COMPUTER_DISPLAY_IDLE_SEC";
export const COMPUTER_BOTVAULT_URL_ENV = "BOTVAULT_URL";
export const COMPUTER_SCREEN_GEOMETRY_ENV = "RAKAZO_SCREEN_GEOMETRY";

export const SCREEN_GEOMETRY_PROFILES = [
  "1366x768",
  "1440x900",
  "1536x864",
  "1280x800",
  "1920x1080",
] as const;

export const IPV6_DISABLE_SYSCTLS: Readonly<Record<string, string>> = {
  "net.ipv6.conf.all.disable_ipv6": "1",
  "net.ipv6.conf.default.disable_ipv6": "1",
};

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const SCREEN_GEOMETRY_RE = /^([1-9]\d{2,3})x([1-9]\d{2,3})$/;

export function resolveComputerDisplayMode(
  value = process.env.SANDBOX_COMPUTER_DISPLAY_MODE,
): ComputerDisplayMode {
  const mode = value?.trim().toLowerCase();
  if (!mode || mode === "on-demand") return "on-demand";
  if (mode === "always") return "always";
  throw new Error(
    `Unsupported SANDBOX_COMPUTER_DISPLAY_MODE "${value}" (expected "always" or "on-demand")`,
  );
}

export function resolveComputerDisplayIdleSec(
  value = process.env.SANDBOX_COMPUTER_DISPLAY_IDLE_SEC,
): number {
  if (!value?.trim()) return 300;
  const parsed = Number(value.trim());
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 86_400) {
    throw new Error(
      `Unsupported SANDBOX_COMPUTER_DISPLAY_IDLE_SEC "${value}" (expected integer 0..86400)`,
    );
  }
  return parsed;
}

export function resolveComputerBotvaultUrl(
  value = process.env.SANDBOX_COMPUTER_BOTVAULT_URL,
): string | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(
      `Unsupported SANDBOX_COMPUTER_BOTVAULT_URL "${value}": must be an https:// URL (or http:// on loopback)`,
    );
  }
  if (parsed.protocol === "https:") {
    return parsed.toString().replace(/\/$/, "");
  }
  if (parsed.protocol === "http:" && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return parsed.toString().replace(/\/$/, "");
  }
  throw new Error(
    `Unsupported SANDBOX_COMPUTER_BOTVAULT_URL "${value}": must use https:// (http:// is allowed only for loopback 127.0.0.1/localhost)`,
  );
}

/** Deterministic per-bot realistic screen resolution jitter to avoid uniform 1280x800 fingerprints. */
export function screenGeometryForBot(
  botId: string,
  override = process.env.SANDBOX_COMPUTER_SCREEN_GEOMETRY,
): string {
  const trimmed = override?.trim();
  if (trimmed) {
    if (!SCREEN_GEOMETRY_RE.test(trimmed)) {
      throw new Error(
        `Unsupported SANDBOX_COMPUTER_SCREEN_GEOMETRY "${override}" (expected WxH like 1440x900)`,
      );
    }
    return trimmed;
  }
  const digest = createHash("sha256").update(botId).digest();
  const idx = digest.readUInt32BE(0) % SCREEN_GEOMETRY_PROFILES.length;
  return SCREEN_GEOMETRY_PROFILES[idx] ?? "1280x800";
}

function readEnvValue(env: string[] | null | undefined, name: string): string | undefined {
  const prefix = `${name}=`;
  const hit = (env ?? []).find((entry) => entry.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

export function computerDisplayModeMatches(
  env: string[] | null | undefined,
  desiredMode: ComputerDisplayMode,
  desiredIdleSec: number,
): boolean {
  const currentMode = (readEnvValue(env, COMPUTER_DISPLAY_MODE_ENV) ??
    "always") as ComputerDisplayMode;
  if (currentMode !== desiredMode) return false;
  if (desiredMode === "on-demand") {
    const currentIdle = readEnvValue(env, COMPUTER_DISPLAY_IDLE_ENV);
    return currentIdle === String(desiredIdleSec);
  }
  return true;
}

export function computerBotvaultUrlMatches(
  env: string[] | null | undefined,
  desiredUrl: string | undefined,
): boolean {
  const current = readEnvValue(env, COMPUTER_BOTVAULT_URL_ENV);
  return (current ?? undefined) === (desiredUrl ?? undefined);
}

export function computerScreenGeometryMatches(
  env: string[] | null | undefined,
  desiredGeometry: string | undefined,
): boolean {
  if (!desiredGeometry) return true;
  const current = readEnvValue(env, COMPUTER_SCREEN_GEOMETRY_ENV);
  return current === desiredGeometry;
}

export function computerIpv6SysctlsMatch(
  sysctls: Record<string, string> | null | undefined,
  disableIpv6: boolean,
): boolean {
  const current = sysctls ?? {};
  if (!disableIpv6) {
    return (
      current["net.ipv6.conf.all.disable_ipv6"] !== "1" &&
      current["net.ipv6.conf.default.disable_ipv6"] !== "1"
    );
  }
  return (
    current["net.ipv6.conf.all.disable_ipv6"] === "1" &&
    current["net.ipv6.conf.default.disable_ipv6"] === "1"
  );
}

export function computerDisplayEnv(input: {
  displayMode?: ComputerDisplayMode;
  displayIdleSec?: number;
  botvaultUrl?: string;
  screenGeometry?: string;
}): string[] {
  return [
    ...(input.displayMode === "on-demand"
      ? [
          `${COMPUTER_DISPLAY_MODE_ENV}=on-demand`,
          `${COMPUTER_DISPLAY_IDLE_ENV}=${input.displayIdleSec ?? 300}`,
        ]
      : []),
    ...(input.botvaultUrl ? [`${COMPUTER_BOTVAULT_URL_ENV}=${input.botvaultUrl}`] : []),
    ...(input.screenGeometry ? [`${COMPUTER_SCREEN_GEOMETRY_ENV}=${input.screenGeometry}`] : []),
  ];
}
