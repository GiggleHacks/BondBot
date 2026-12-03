import { describe, expect, it, vi } from "vitest";
import { isTemporaryWindowsExePath, repairWindowsShortcuts } from "./win-shortcuts.js";

describe("isTemporaryWindowsExePath", () => {
  it("recognizes Windows Temp extraction directories", () => {
    expect(
      isTemporaryWindowsExePath(
        "C:\\Users\\alice\\AppData\\Local\\Temp\\3MYTzwbxsk0UYygzDnADXwGHWgg\\BondBot.exe",
      ),
    ).toBe(true);
    expect(
      isTemporaryWindowsExePath("D:\\CustomTemp\\extract\\BondBot.exe", ["D:\\CustomTemp"]),
    ).toBe(true);
    expect(
      isTemporaryWindowsExePath("C:\\Users\\alice\\AppData\\Local\\Programs\\BondBot\\BondBot.exe"),
    ).toBe(false);
  });
});

describe("repairWindowsShortcuts", () => {
  const permanentExe = "C:\\Users\\alice\\AppData\\Local\\Programs\\BondBot\\BondBot.exe";
  const startMenuLink =
    "C:\\Users\\alice\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\BondBot.lnk";
  const desktopLink = "C:\\Users\\alice\\Desktop\\BondBot.lnk";

  it("repairs shortcuts pointing into Temp or missing binaries", () => {
    const tempExe = "C:\\Users\\alice\\AppData\\Local\\Temp\\abc123\\BondBot.exe";
    const missingExe = "C:\\OldInstall\\BondBot.exe";
    const writeLink = vi.fn(() => true);

    const repaired = repairWindowsShortcuts({
      execPath: permanentExe,
      shortcutPaths: [startMenuLink, desktopLink],
      exists: (file) => file === permanentExe || file === startMenuLink || file === desktopLink || file === tempExe,
      readLink: (shortcut) =>
        shortcut === startMenuLink
          ? { target: tempExe, icon: tempExe, iconIndex: 0 }
          : { target: missingExe, description: "BondBot" },
      writeLink,
    });

    expect(repaired).toBe(2);
    expect(writeLink).toHaveBeenCalledTimes(2);
    expect(writeLink).toHaveBeenNthCalledWith(1, startMenuLink, {
      target: permanentExe,
      workingDirectory: "C:\\Users\\alice\\AppData\\Local\\Programs\\BondBot",
      icon: permanentExe,
      iconIndex: 0,
      description: "BondBot",
      appUserModelId: "dev.bondbot.desktop",
    });
  });

  it("skips shortcuts that already target an existing non-temp executable", () => {
    const writeLink = vi.fn(() => true);

    const repaired = repairWindowsShortcuts({
      execPath: permanentExe,
      shortcutPaths: [startMenuLink],
      exists: () => true,
      readLink: () => ({ target: permanentExe }),
      writeLink,
    });

    expect(repaired).toBe(0);
    expect(writeLink).not.toHaveBeenCalled();
  });

  it("does not rewrite shortcuts to point inside a temporary folder", () => {
    const writeLink = vi.fn(() => true);
    const repaired = repairWindowsShortcuts({
      execPath: "C:\\Users\\alice\\AppData\\Local\\Temp\\run1\\BondBot.exe",
      shortcutPaths: [startMenuLink],
      exists: () => true,
      readLink: () => ({ target: "C:\\Users\\alice\\AppData\\Local\\Temp\\run0\\BondBot.exe" }),
      writeLink,
    });

    expect(repaired).toBe(0);
    expect(writeLink).not.toHaveBeenCalled();
  });
});
