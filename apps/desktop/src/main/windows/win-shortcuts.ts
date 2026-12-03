import path from "node:path";

export interface WindowsShortcutDetails {
  target?: string;
  args?: string;
  cwd?: string;
  icon?: string;
  iconIndex?: number;
  description?: string;
  appUserModelId?: string;
}

export interface RepairWindowsShortcutsOptions {
  execPath: string;
  shortcutPaths: readonly string[];
  tempDirs?: readonly string[];
  exists: (filePath: string) => boolean;
  readLink: (shortcutPath: string) => WindowsShortcutDetails | null;
  writeLink: (
    shortcutPath: string,
    details: {
      target: string;
      workingDirectory: string;
      icon: string;
      iconIndex: number;
      description?: string;
      appUserModelId?: string;
    },
  ) => boolean;
}

function normalizeWindowsPath(filePath: string): string {
  return filePath.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
}

/**
 * True when an executable path points inside a Windows temporary directory such
 * as an electron-builder portable extraction folder (`%LOCALAPPDATA%\Temp\...`).
 */
export function isTemporaryWindowsExePath(
  filePath: string,
  tempDirs: readonly string[] = [],
): boolean {
  const normalized = normalizeWindowsPath(filePath.trim());
  if (normalized === "") return false;
  if (normalized.includes("\\appdata\\local\\temp\\")) return true;
  return tempDirs.some((dir) => {
    const base = normalizeWindowsPath(dir.trim());
    return base !== "" && (normalized === base || normalized.startsWith(`${base}\\`));
  });
}

/** Standard Start Menu, Desktop, and pinned Taskbar shortcut locations for BondBot on Windows. */
export function defaultWindowsShortcutPaths(dirs: {
  appDataDir: string;
  desktopDir: string;
}): string[] {
  return [
    path.join(
      dirs.appDataDir,
      "Microsoft",
      "Windows",
      "Start Menu",
      "Programs",
      "BondBot.lnk",
    ),
    path.join(dirs.desktopDir, "BondBot.lnk"),
    path.join(
      dirs.appDataDir,
      "Microsoft",
      "Internet Explorer",
      "Quick Launch",
      "User Pinned",
      "TaskBar",
      "BondBot.lnk",
    ),
  ];
}

/**
 * Rewrites any existing BondBot shortcut that still points to a missing binary
 * or a temporary portable extraction folder so future double-clicks always hit
 * the permanent installed executable.
 */
export function repairWindowsShortcuts(options: RepairWindowsShortcutsOptions): number {
  const execPath = options.execPath.trim();
  if (execPath === "" || isTemporaryWindowsExePath(execPath, options.tempDirs)) return 0;
  if (!options.exists(execPath)) return 0;

  const normalizedExec = normalizeWindowsPath(execPath);
  const workingDirectory = path.dirname(execPath);
  let repaired = 0;

  for (const shortcutPath of options.shortcutPaths) {
    if (!options.exists(shortcutPath)) continue;
    let existing: WindowsShortcutDetails | null;
    try {
      existing = options.readLink(shortcutPath);
    } catch {
      continue;
    }
    if (!existing) continue;

    const target = existing.target?.trim() ?? "";
    const targetIsTemp = target !== "" && isTemporaryWindowsExePath(target, options.tempDirs);
    const targetMissing = target === "" || !options.exists(target);
    if ((!targetIsTemp && !targetMissing) || normalizeWindowsPath(target) === normalizedExec) {
      continue;
    }

    try {
      const ok = options.writeLink(shortcutPath, {
        target: execPath,
        workingDirectory,
        icon: execPath,
        iconIndex: 0,
        description: existing.description || "BondBot",
        appUserModelId: "dev.bondbot.desktop",
      });
      if (ok) repaired++;
    } catch {
      // Shortcut repair is best-effort and must never fail startup.
    }
  }

  return repaired;
}
