export const SUDO_CAPABILITIES = [
  "CHOWN",
  "DAC_OVERRIDE",
  "FOWNER",
  "FSETID",
  "SETUID",
  "SETGID",
  "SETPCAP",
  "KILL",
  "SYS_CHROOT",
  "AUDIT_WRITE",
] as const;

const SUDO_CAPABILITY_SET = new Set<string>(SUDO_CAPABILITIES);

/** Parses `RAKAZO_COMPUTER_SUDO`; defaults off when unset so existing sandboxes stay unprivileged. */
export function resolveComputerSudo(value = process.env.RAKAZO_COMPUTER_SUDO): boolean {
  const raw = (value ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

/** HostConfig capability and no-new-privileges flags for a bot computer container. */
export function computerSudoHostConfig(sudoEnabled = resolveComputerSudo()) {
  return sudoEnabled
    ? { CapAdd: [...SUDO_CAPABILITIES], SecurityOpt: [] as string[] }
    : { SecurityOpt: ["no-new-privileges:true"] };
}

function normalizeCapabilities(caps: string[] | null | undefined): Set<string> {
  return new Set((caps ?? []).map((cap) => cap.replace(/^CAP_/i, "").toUpperCase()));
}

/** Returns true when an existing container matches the current `RAKAZO_COMPUTER_SUDO` setting. */
export function computerSudoMatches(
  hostConfig: { CapAdd?: string[] | null; SecurityOpt?: string[] | null },
  sudoEnabled = resolveComputerSudo(),
): boolean {
  const hasNoNewPrivs = (hostConfig.SecurityOpt ?? []).includes("no-new-privileges:true");
  const caps = normalizeCapabilities(hostConfig.CapAdd);
  if (!sudoEnabled) {
    if (hostConfig.SecurityOpt === undefined && caps.size === 0) return true;
    return hasNoNewPrivs && caps.size === 0;
  }
  if (hasNoNewPrivs || caps.size !== SUDO_CAPABILITY_SET.size) return false;
  for (const required of SUDO_CAPABILITY_SET) {
    if (!caps.has(required)) return false;
  }
  return true;
}
