import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { app, dialog, net } from "electron";
import { desktop } from "../desktop-state.js";
import { t } from "../i18n.js";
import { resolveStartupTarget, serverHeadersFor } from "../setup/setup-config.js";
import { reportDesktopError } from "../system/monitoring.js";
import { remoteServerOrigin, resolveSessionForTarget } from "../windows/app-window.js";
import type { ElectronAutoUpdater } from "./auto-update.js";
import {
  createServerWindowsAutoUpdater,
  downloadServerWindowsInstaller,
  fetchServerWindowsManifest,
  isNewerWindowsVersion,
  removeStaleWindowsInstallers,
  ServerUpdateAuthError,
} from "./server-windows-update.js";
import { openWindowsUpdateProgressWindow } from "./windows-update-progress-window.js";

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

function launchWindowsInstaller(installerPath: string) {
  // A temp cleaner or antivirus can take the file while a finished download waits to be installed.
  if (!existsSync(installerPath)) {
    throw new Error("The downloaded update is no longer on disk. Check for updates again.");
  }
  const child = spawn(installerPath, [], { detached: true, stdio: "ignore" });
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

/** Offers a newer build as soon as the server's window opens. */
export async function promptServerWindowsUpdateOnLaunch(targetUrl: string) {
  let origin: string;
  try {
    origin = new URL(targetUrl).origin;
  } catch {
    return;
  }
  if (desktop.currentSetup?.mode === "new") return;
  try {
    const manifest = await fetchServerWindowsManifest(
      origin,
      fetchPublic,
      AbortSignal.timeout(4_000),
    );
    if (!isNewerWindowsVersion(app.getVersion(), manifest)) return;
    const dialogParent = () =>
      desktop.mainWindow && !desktop.mainWindow.isDestroyed() ? desktop.mainWindow : null;
    const showBox = (options: Electron.MessageBoxOptions) => {
      const win = dialogParent();
      return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options);
    };
    const { response } = await showBox({
      type: "info",
      title: t("BondBot Update Available"),
      message: t("BondBot {version} is available.", { version: manifest.version }),
      detail: t("You are running version {current}. Update now to install the latest version.", {
        current: app.getVersion(),
      }),
      buttons: [t("Update Now"), t("Later")],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response !== 0) return;

    const win = dialogParent();
    const controller = new AbortController();
    const progressWin = openWindowsUpdateProgressWindow({
      parent: win,
      currentVersion: app.getVersion(),
      nextVersion: manifest.version,
      onCancel: () => controller.abort(),
    });
    if (win && !win.isDestroyed()) win.setProgressBar(2);
    try {
      const installerPath = await downloadServerWindowsInstaller({
        origin,
        version: manifest.version,
        expectedSha256: manifest.sha256,
        tempDir: app.getPath("temp"),
        signal: controller.signal,
        fetchWithSession: (input, init) => fetchWithSession(origin, input, init),
        onProgress: (percent, receivedBytes, totalBytes) => {
          if (win && !win.isDestroyed()) {
            win.setProgressBar(percent >= 0 ? percent / 100 : 2);
          }
          progressWin.update({
            percent: percent >= 0 ? percent : null,
            receivedBytes,
            totalBytes,
            status: percent >= 100 ? t("Starting installer…") : t("Downloading update…"),
          });
        },
      });
      progressWin.close();
      if (win && !win.isDestroyed()) win.setProgressBar(-1);
      launchWindowsInstaller(installerPath);
      app.quit();
    } catch (error) {
      progressWin.close();
      if (win && !win.isDestroyed()) win.setProgressBar(-1);
      if (controller.signal.aborted) return;
      await showBox({
        type: "warning",
        title: t("Update Failed"),
        message:
          error instanceof ServerUpdateAuthError
            ? t("Please sign in to BondBot first to download the update.")
            : t("Could not download the BondBot update."),
        detail:
          error instanceof ServerUpdateAuthError
            ? t("After signing in, open File → Check for Updates… or Settings → Desktop app.")
            : error instanceof Error
              ? error.message
              : String(error),
      });
    }
  } catch {
    // Offline or reachable later; never block startup if the version check fails.
  }
}
