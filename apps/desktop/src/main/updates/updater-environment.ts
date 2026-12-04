import { existsSync } from "node:fs";
import path from "node:path";
import { app } from "electron";
import { installedBundleVersion } from "./installed-version.js";

// A `--dir` build has no update feed to read.
const hasUpdateFeed =
  app.isPackaged && existsSync(path.join(process.resourcesPath, "app-update.yml"));

/** Packaged Windows builds without an external feed read updates from their BondBot server. */
export const usesServerWindowsUpdater =
  app.isPackaged && process.platform === "win32" && !hasUpdateFeed;

export const updaterEnvironment = {
  packaged: hasUpdateFeed || usesServerWindowsUpdater,
  version: app.getVersion(),
  disabled: process.env.RAKAZO_DISABLE_AUTO_UPDATE === "1",
  installedVersion: process.platform === "darwin" ? installedBundleVersion : undefined,
};
