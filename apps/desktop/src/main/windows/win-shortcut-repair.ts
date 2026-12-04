import { existsSync } from "node:fs";
import os from "node:os";
import { app, shell } from "electron";
import { defaultWindowsShortcutPaths, repairWindowsShortcuts } from "./win-shortcuts.js";

/** Points BondBot's shortcuts at the installed app when they still name a build that is gone. */
export function repairInstalledWindowsShortcuts() {
  if (process.platform !== "win32" || !app.isPackaged) return;
  repairWindowsShortcuts({
    execPath: process.execPath,
    shortcutPaths: defaultWindowsShortcutPaths({
      appDataDir: app.getPath("appData"),
      desktopDir: app.getPath("desktop"),
    }),
    tempDirs: [app.getPath("temp"), os.tmpdir()],
    exists: existsSync,
    readLink: (shortcutPath) => shell.readShortcutLink(shortcutPath),
    writeLink: (shortcutPath, details) => shell.writeShortcutLink(shortcutPath, "replace", details),
  });
}
