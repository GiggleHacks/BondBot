import type { DesktopServerTransition } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging";
import type { BrowserWindow } from "electron";
import { appWindowTargets, desktop } from "../desktop-state.js";
import { t } from "../i18n.js";
import { handleIpc } from "../ipc/ipc.js";
import { parseServerFace, writeServerFaces } from "../setup/server-faces.js";
import { listConnectedServers, normalizeServerUrl } from "../setup/setup-config.js";
import { destroySetupWindow, showSetupWindow, switchToSavedServer } from "../setup/setup-window.js";
import { revealAppWindow, syncWindowBoundsFrom } from "./app-window.js";

const MAX_WARM_SERVER_WINDOWS = 3;
const SWITCH_CAPTURE_TIMEOUT_MS = 350;
/** Time for the incoming page to lay the outgoing picture over itself before it is shown. */
const TRANSITION_PREP_DELAY_MS = 80;

export function safeUrlOrigin(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

export async function captureWindowSnapshot(win: BrowserWindow | null): Promise<string | null> {
  if (win === null || win.isDestroyed() || !win.isVisible()) return null;
  const capture = async () => {
    const image = await Promise.race([
      win.webContents.capturePage(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), SWITCH_CAPTURE_TIMEOUT_MS)),
    ]);
    if (image === null || image.isEmpty()) return null;
    return `data:image/jpeg;base64,${image.toJPEG(86).toString("base64")}`;
  };
  return (await bestEffort("capture outgoing server snapshot", capture())) ?? null;
}

export async function buildSwitchTransition(
  previous: BrowserWindow | null,
  targetUrl: string,
): Promise<DesktopServerTransition | null> {
  if (previous === null || previous.isDestroyed()) return null;
  const fromUrl = normalizeServerUrl(desktop.currentTargetUrl ?? "") ?? desktop.currentTargetUrl;
  const normalizedTarget = normalizeServerUrl(targetUrl) ?? targetUrl;
  if (fromUrl === normalizedTarget) return null;
  const servers = connectedServers();
  const fromIndex = servers.findIndex((entry) => entry.serverUrl === fromUrl);
  const toIndex = servers.findIndex((entry) => entry.serverUrl === normalizedTarget);
  const fromServer = fromIndex >= 0 ? servers[fromIndex] : null;
  const toServer = toIndex >= 0 ? servers[toIndex] : null;
  const snapshotDataUrl = await captureWindowSnapshot(previous);
  return {
    snapshotDataUrl,
    direction: toIndex >= 0 && fromIndex >= 0 && toIndex < fromIndex ? -1 : 1,
    fromLabel:
      fromServer?.shortLabel ?? safeUrlOrigin(fromUrl)?.replace(/^https?:\/\//i, "") ?? "BondBot",
    toLabel: toServer?.shortLabel ?? normalizedTarget,
    accentColor: toServer?.accentColor ?? "#3B82F6",
  };
}

function connectedServers() {
  return listConnectedServers(
    desktop.currentSetup,
    desktop.savedServers,
    (url) => desktop.warmServerWindows.has(url),
    desktop.serverFaces,
  );
}

export function takeWarmServerWindow(targetUrl: string): BrowserWindow | undefined {
  const normalizedTarget = normalizeServerUrl(targetUrl) ?? targetUrl;
  const warm = desktop.warmServerWindows.get(normalizedTarget);
  if (warm === undefined) return undefined;
  desktop.warmServerWindows.delete(normalizedTarget);
  const warmUsable =
    !warm.isDestroyed() &&
    !warm.webContents.isCrashed() &&
    safeUrlOrigin(warm.webContents.getURL()) === safeUrlOrigin(targetUrl);
  if (warmUsable) return warm;
  if (!warm.isDestroyed()) warm.destroy();
  return undefined;
}

export function activateWarmServerWindow(
  warm: BrowserWindow,
  previous: BrowserWindow | null,
): BrowserWindow {
  syncWindowBoundsFrom(previous, warm);
  warm.webContents.setAudioMuted(false);
  desktop.mainWindow = warm;
  desktop.replacedAppWindow =
    previous !== null && !previous.isDestroyed() && previous !== warm ? previous : null;
  return warm;
}

export function stashWarmServerWindow(previous: BrowserWindow | null) {
  if (previous === null || previous.isDestroyed() || previous === desktop.mainWindow) return;
  const previousUrl = appWindowTargets.get(previous);
  const normalizedPrevious = previousUrl ? (normalizeServerUrl(previousUrl) ?? previousUrl) : null;
  const keepWarm =
    normalizedPrevious !== null &&
    process.env.RAKAZO_DISABLE_WARM_WINDOW !== "1" &&
    (desktop.currentSetup?.mode === "new" || normalizedPrevious !== desktop.localStack.webUrl());
  if (!keepWarm) {
    previous.destroy();
    return;
  }
  previous.webContents.setAudioMuted(true);
  previous.hide();
  const existing = desktop.warmServerWindows.get(normalizedPrevious);
  if (existing && existing !== previous && !existing.isDestroyed()) existing.destroy();
  desktop.warmServerWindows.delete(normalizedPrevious);
  desktop.warmServerWindows.set(normalizedPrevious, previous);
  while (desktop.warmServerWindows.size > MAX_WARM_SERVER_WINDOWS) {
    const oldestKey = desktop.warmServerWindows.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = desktop.warmServerWindows.get(oldestKey);
    desktop.warmServerWindows.delete(oldestKey);
    if (oldest && !oldest.isDestroyed() && oldest !== desktop.mainWindow) {
      oldest.destroy();
    }
  }
}

export function emitServerListChanged() {
  const win = desktop.mainWindow;
  if (win !== null && !win.isDestroyed()) {
    win.webContents.send("desktop.server.listChanged");
  }
}

/**
 * The incoming page covers itself with the outgoing window's picture while still hidden, so
 * showing it changes nothing on screen until its own animation starts.
 */
export async function revealSwitchedWindow(
  win: BrowserWindow,
  transition: DesktopServerTransition | null,
) {
  if (transition && !win.isDestroyed()) {
    win.webContents.send("desktop.server.transition", transition);
    await new Promise((resolve) => setTimeout(resolve, TRANSITION_PREP_DELAY_MS));
  }
  if (!win.isDestroyed()) revealAppWindow(win);
  if (desktop.replacedAppWindow !== null && !desktop.replacedAppWindow.isDestroyed()) {
    desktop.replacedAppWindow.hide();
  }
}

export function commitServerSwitchWindow() {
  const previous = desktop.replacedAppWindow;
  desktop.replacedAppWindow = null;
  stashWarmServerWindow(previous);
  emitServerListChanged();
}

export function registerServerSwitcherIpc(userDataDir: string) {
  handleIpc("desktop.server.change", () => {
    showSetupWindow();
  });
  handleIpc("desktop.server.list", () => connectedServers());
  // Only the app window's own page may call, so the face belongs to the server it shows.
  handleIpc("desktop.server.setFace", async (_event, rawFace) => {
    const face = parseServerFace(rawFace);
    const setup = desktop.currentSetup;
    if (face === null || setup === null) return;
    const key = normalizeServerUrl(setup.serverUrl) ?? setup.serverUrl;
    const known = desktop.serverFaces.get(key);
    if (known && JSON.stringify(known) === JSON.stringify(face)) return;
    desktop.serverFaces.delete(key);
    desktop.serverFaces.set(key, face);
    await bestEffort("save the server's face", writeServerFaces(userDataDir, desktop.serverFaces));
  });
  handleIpc("desktop.server.switchTo", async (_event, rawUrl) => {
    if (typeof rawUrl !== "string") return { ok: false, error: t("Enter a server address.") };
    const target = normalizeServerUrl(rawUrl) ?? rawUrl;
    const activeUrl =
      desktop.currentSetup === null
        ? null
        : (normalizeServerUrl(desktop.currentSetup.serverUrl) ?? desktop.currentSetup.serverUrl);
    if (activeUrl === target) return { ok: true };
    const match = desktop.savedServers.find(
      (entry) => (normalizeServerUrl(entry.serverUrl) ?? entry.serverUrl) === target,
    );
    if (!match) return { ok: false, error: t("Could not reach that address.") };
    const hadSetupOpen = desktop.setupWindow !== null && !desktop.setupWindow.isDestroyed();
    const result = await switchToSavedServer(match);
    // Keep the active app window in front if an in-app switch fails (don't strand the user in Setup).
    if (!result.ok && !hadSetupOpen && desktop.mainWindow && !desktop.mainWindow.isDestroyed()) {
      destroySetupWindow();
      revealAppWindow(desktop.mainWindow);
    }
    return result;
  });
}
