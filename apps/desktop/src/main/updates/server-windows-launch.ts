import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { app, net } from "electron";
import { desktop } from "../desktop-state.js";
import { resolveStartupTarget, serverHeadersFor } from "../setup/setup-config.js";
import { reportDesktopError } from "../system/monitoring.js";
import { remoteServerOrigin, resolveSessionForTarget } from "../windows/app-window.js";
import type { ElectronAutoUpdater, UpdaterEnvironment } from "./auto-update.js";
import { DesktopUpdateController } from "./auto-update.js";
import { verifyDownloadedLinuxUpdate } from "./linux-update-signature.js";
import {
  createServerWindowsAutoUpdater,
  removeStaleWindowsInstallers,
} from "./server-windows-update.js";

/** The server whose builds update this app: the one on screen, else the saved one. */
function configuredRemoteOrigin(): string | null {
  const active = remoteServerOrigin();
  if (active) return active;
  if (desktop.currentSetup?.mode === "new") return null;
  try {
    const candidate = resolveStartupTarget({
      envUrl: process.env.RAKAZO_WEB_URL,
      saved: desktop.currentSetup,
    });
    return candidate.kind === "app" ? new URL(candidate.url).origin : null;
  } catch {
    return null;
  }
}

function launchWindowsInstaller(
  installerPath: string,
  options: { silent: boolean; relaunch: boolean },
) {
  // A temp cleaner or antivirus can take the file while a finished download waits to be installed.
  if (!existsSync(installerPath)) {
    throw new Error("The downloaded update is no longer on disk. Check for updates again.");
  }
  const args = ["--updated"];
  if (options.silent) args.push("/S");
  if (options.relaunch) args.push("--force-run");
  const child = spawn(installerPath, args, { detached: true, stdio: "ignore" });
  child.once("error", (error) => reportDesktopError(error, "desktop.update"));
  child.unref();
  desktop.quitting = true;
}

/** A server behind an access proxy answers only requests that carry the saved headers. */
function withServerHeaders(input: string, init?: RequestInit): RequestInit {
  const headers = new Headers(init?.headers);
  for (const [key, value] of Object.entries(serverHeadersFor(input, desktop.currentSetup))) {
    if (!headers.has(key)) headers.set(key, value);
  }
  return { ...init, headers };
}

const fetchPublic = (input: string, init?: RequestInit) =>
  net.fetch(input, withServerHeaders(input, init));

async function fetchWithSession(origin: string, input: string, init?: RequestInit) {
  const win = desktop.mainWindow;
  // The window showing this server is the one signed in to it.
  const signedIn =
    win && !win.isDestroyed() && remoteServerOrigin() === origin
      ? win.webContents.session
      : (await resolveSessionForTarget(origin)).value;
  return signedIn.fetch(input, withServerHeaders(input, init));
}

/** Reads updates from the BondBot server this app is connected to. */
export function serverWindowsAutoUpdater(): ElectronAutoUpdater {
  removeStaleWindowsInstallers(app.getPath("temp"), app.getVersion());
  return createServerWindowsAutoUpdater({
    currentVersion: app.getVersion(),
    tempDir: app.getPath("temp"),
    getServerOrigin: configuredRemoteOrigin,
    fetchPublic,
    fetchForOrigin: fetchWithSession,
    launchInstaller: launchWindowsInstaller,
    quitApp: () => app.quit(),
  });
}

/** Creates the main process desktop update controller wired for Windows server-hosted updates or native feeds. */
export function createDesktopUpdateController(
  environment: UpdaterEnvironment,
  useServerWindows: boolean,
): DesktopUpdateController {
  return new DesktopUpdateController(
    environment,
    async () => {
      if (useServerWindows) return serverWindowsAutoUpdater();
      const module = await import("electron-updater");
      return (module.default ?? module).autoUpdater as unknown as ElectronAutoUpdater;
    },
    undefined,
    () => {
      desktop.quitting = false;
    },
    process.platform === "linux"
      ? (update) => verifyDownloadedLinuxUpdate(update, (url, signal) => net.fetch(url, { signal }))
      : undefined,
    useServerWindows,
  );
}

/**
 * Kicks off a silent background update check & download on launch without interrupting the user;
 * once verified locally, the UI offers an instant restart toast and quit installs automatically.
 */
export async function promptServerWindowsUpdateOnLaunch(targetUrl: string) {
  try {
    new URL(targetUrl);
  } catch {
    return;
  }
  if (desktop.currentSetup?.mode === "new") return;
  await desktop.desktopUpdater.check(false);
}
