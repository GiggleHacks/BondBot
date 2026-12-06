import os from "node:os";
import path from "node:path";

/**
 * Returns a durable per-user BondBot profile directory outside Electron's install directory
 * and independent of Electron's `userData` folder so server setup and saved logins survive
 * Windows app updates, reinstalls, and build-channel switches.
 */
export function persistentProfileDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  homeDir: string = os.homedir(),
): string {
  const override = env.BONDBOT_PERSISTENT_DIR?.trim();
  if (override) return path.resolve(override);

  const perfUserData = env.RAKAZO_PERFORMANCE_USER_DATA?.trim();
  if (perfUserData) return path.join(path.resolve(perfUserData), "persistent");

  if (platform === "win32") {
    const localAppData = env.LOCALAPPDATA?.trim() || path.join(homeDir, "AppData", "Local");
    return path.join(localAppData, "BondBot", "Persistent");
  }

  return path.join(homeDir, ".bondbot");
}
