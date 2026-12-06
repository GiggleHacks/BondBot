export type ComputerDisplayMode = "always" | "on-demand";
export interface ComputerDisplayOptions {
  /** Display lifecycle mode: always boot Xvfb/noVNC, or wake on demand. */
  displayMode?: ComputerDisplayMode;
  displayIdleSec?: number;
  /** Optional Vaultwarden base URL passed to bundled botvault as BOTVAULT_URL. */
  botvaultUrl?: string;
}
export const COMPUTER_DISPLAY_MODE_ENV = "RAKAZO_COMPUTER_DISPLAY_MODE";
export const COMPUTER_DISPLAY_IDLE_ENV = "RAKAZO_COMPUTER_DISPLAY_IDLE_SEC";
export const COMPUTER_BOTVAULT_URL_ENV = "BOTVAULT_URL";

export function resolveComputerDisplayMode(
  value = process.env.SANDBOX_COMPUTER_DISPLAY_MODE,
): ComputerDisplayMode {
  const mode = value?.trim().toLowerCase();
  if (!mode || mode === "always") return "always";
  if (mode === "on-demand") return "on-demand";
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
    throw new Error(`Unsupported SANDBOX_COMPUTER_BOTVAULT_URL "${value}": must be an http(s) URL`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Unsupported SANDBOX_COMPUTER_BOTVAULT_URL "${value}": must be an http(s) URL`);
  }
  return parsed.toString().replace(/\/$/, "");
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

export function computerDisplayEnv(input: {
  displayMode?: ComputerDisplayMode;
  displayIdleSec?: number;
  botvaultUrl?: string;
}): string[] {
  return [
    ...(input.displayMode === "on-demand"
      ? [
          `${COMPUTER_DISPLAY_MODE_ENV}=on-demand`,
          `${COMPUTER_DISPLAY_IDLE_ENV}=${input.displayIdleSec ?? 300}`,
        ]
      : []),
    ...(input.botvaultUrl ? [`${COMPUTER_BOTVAULT_URL_ENV}=${input.botvaultUrl}`] : []),
  ];
}
