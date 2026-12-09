import type { DesktopServerTransition, DesktopSetup } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging";
import type { BrowserWindow } from "electron";
import { dialog } from "electron";
import { appWindowTargets, desktop } from "../desktop-state.js";
import { t } from "../i18n.js";
import { handleIpc } from "../ipc/ipc.js";
import { parseServerFace, writeServerFaces } from "../setup/server-faces.js";
import { listConnectedServers, normalizeServerUrl } from "../setup/setup-config.js";
import { destroySetupWindow, showSetupWindow, switchToSavedServer } from "../setup/setup-window.js";
import { revealAppWindow, syncWindowBoundsFrom } from "./app-window.js";

const MAX_WARM_SERVER_WINDOWS = 3;
/** Hidden warm server windows are cleanly evicted after 5 minutes of inactivity to free RAM. */
export const WARM_WINDOW_IDLE_MS = 5 * 60 * 1_000;
const SWITCH_CAPTURE_TIMEOUT_MS = 350;
/** Time for the incoming page to lay the outgoing picture over itself before it is shown. */
const TRANSITION_PREP_DELAY_MS = 80;

type WarmWindowIdleEntry = {
  timer: ReturnType<typeof setTimeout>;
  dispose: () => void;
};

const warmWindowIdleTimers = new Map<string, WarmWindowIdleEntry>();
let faceWriteQueue: Promise<void> = Promise.resolve();

function warmWindowIdleMs(): number {
  const override = Number(process.env.RAKAZO_WARM_WINDOW_IDLE_MS);
  return Number.isFinite(override) && override > 0 ? override : WARM_WINDOW_IDLE_MS;
}

function notifyServerVisibility(win: BrowserWindow, visible: boolean) {
  if (win.isDestroyed()) return;
  const contents = win.webContents;
  if (!contents || (typeof contents.isDestroyed === "function" && contents.isDestroyed())) return;
  contents.send("desktop.server.visibility", { visible });
}

export function clearWarmWindowIdleTimer(key: string) {
  const entry = warmWindowIdleTimers.get(key);
  if (entry !== undefined) {
    clearTimeout(entry.timer);
    entry.dispose();
    warmWindowIdleTimers.delete(key);
  }
}

export function clearAllWarmWindowIdleTimers() {
  for (const entry of warmWindowIdleTimers.values()) {
    clearTimeout(entry.timer);
    entry.dispose();
  }
  warmWindowIdleTimers.clear();
}

function scheduleWarmWindowEviction(key: string, win: BrowserWindow) {
  clearWarmWindowIdleTimer(key);
  let entry: WarmWindowIdleEntry;
  const onClosed = () => {
    if (warmWindowIdleTimers.get(key) === entry) {
      clearWarmWindowIdleTimer(key);
    }
  };
  const dispose = () => {
    if (typeof win.off === "function") win.off("closed", onClosed);
    else if (typeof win.removeListener === "function") win.removeListener("closed", onClosed);
  };
  const timer = setTimeout(() => {
    if (warmWindowIdleTimers.get(key) === entry) {
      warmWindowIdleTimers.delete(key);
      dispose();
    }
    if (desktop.warmServerWindows.get(key) !== win) return;
    desktop.warmServerWindows.delete(key);
    if (!win.isDestroyed() && win !== desktop.mainWindow) {
      win.destroy();
    }
    emitServerListChanged();
  }, warmWindowIdleMs());
  if (typeof timer.unref === "function") timer.unref();
  entry = { timer, dispose };
  warmWindowIdleTimers.set(key, entry);
  if (typeof win.once === "function") {
    win.once("closed", onClosed);
  }
}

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
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const image = await Promise.race([
        win.webContents.capturePage(),
        new Promise<null>((resolve) => {
          timeoutId = setTimeout(() => resolve(null), SWITCH_CAPTURE_TIMEOUT_MS);
        }),
      ]);
      if (image === null || image.isEmpty()) return null;
      return `data:image/jpeg;base64,${image.toJPEG(86).toString("base64")}`;
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    }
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
  clearWarmWindowIdleTimer(normalizedTarget);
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
  const warmUrl = appWindowTargets.get(warm);
  if (warmUrl) clearWarmWindowIdleTimer(normalizeServerUrl(warmUrl) ?? warmUrl);
  syncWindowBoundsFrom(previous, warm);
  warm.webContents.setAudioMuted(false);
  notifyServerVisibility(warm, true);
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
  notifyServerVisibility(previous, false);
  previous.hide();
  const existing = desktop.warmServerWindows.get(normalizedPrevious);
  if (existing && existing !== previous && !existing.isDestroyed()) existing.destroy();
  clearWarmWindowIdleTimer(normalizedPrevious);
  desktop.warmServerWindows.delete(normalizedPrevious);
  desktop.warmServerWindows.set(normalizedPrevious, previous);
  scheduleWarmWindowEviction(normalizedPrevious, previous);
  while (desktop.warmServerWindows.size > MAX_WARM_SERVER_WINDOWS) {
    const oldestKey = desktop.warmServerWindows.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = desktop.warmServerWindows.get(oldestKey);
    clearWarmWindowIdleTimer(oldestKey);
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

export function registerServerSwitcherIpc(userDataDir: string, rebuildMenu?: () => void) {
  handleIpc("desktop.server.change", () => {
    showSetupWindow();
  });
  handleIpc("desktop.server.saved", () => desktop.savedServers.map((server) => server.serverUrl));
  handleIpc("desktop.server.switch", (_event, serverUrl) =>
    switchToListedServer(serverUrl, rebuildMenu ?? (() => undefined)),
  );
  handleIpc("desktop.server.list", () => connectedServers());
  // Only the app window's own page may call, so the face belongs to the server it shows.
  handleIpc("desktop.server.setFace", async (_event, rawFace) => {
    const face = parseServerFace(rawFace);
    const serverUrl =
      (desktop.mainWindow ? appWindowTargets.get(desktop.mainWindow) : undefined) ??
      desktop.currentSetup?.serverUrl;
    if (face === null || !serverUrl) return;
    const key = normalizeServerUrl(serverUrl) ?? serverUrl;
    const known = desktop.serverFaces.get(key);
    if (known && JSON.stringify(known) === JSON.stringify(face)) return;
    desktop.serverFaces.delete(key);
    desktop.serverFaces.set(key, face);
    const snapshot = new Map(desktop.serverFaces);
    const write = faceWriteQueue.then(() => writeServerFaces(userDataDir, snapshot));
    faceWriteQueue = write.catch(() => undefined);
    await bestEffort("save the server's face", write);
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

/** Switches to a saved server, then rebuilds the menu and reports a failure against that server. */
export async function switchServer(server: DesktopSetup, rebuildMenu: () => void) {
  const setupWasOpen = desktop.setupWindow !== null && !desktop.setupWindow.isDestroyed();
  const result = await switchToSavedServer(server);
  rebuildMenu();
  if (result.ok) return;
  // Setup would show the server still in use; the failure belongs to the one picked.
  if (!setupWasOpen) destroySetupWindow();
  let hostLabel = server.serverUrl;
  try {
    hostLabel = new URL(server.serverUrl).host || server.serverUrl;
  } catch {
    // Keep raw serverUrl if unparseable.
  }
  const parent =
    desktop.mainWindow && !desktop.mainWindow.isDestroyed() ? desktop.mainWindow : null;
  const options: Electron.MessageBoxOptions = {
    type: "warning",
    message: hostLabel,
    detail: result.error ?? "",
  };
  void (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options));
}

/**
 * The app page's switch: only a server already in the saved list, matched exactly, so a page
 * can never point the app at an address of its own.
 */
export function switchToListedServer(serverUrl: unknown, rebuildMenu: () => void): Promise<void> {
  const target =
    typeof serverUrl === "string" ? (normalizeServerUrl(serverUrl) ?? serverUrl) : undefined;
  const server =
    target !== undefined
      ? desktop.savedServers.find(
          (saved) => (normalizeServerUrl(saved.serverUrl) ?? saved.serverUrl) === target,
        )
      : undefined;
  if (server === undefined) return Promise.reject(new Error("That server is not saved."));
  return switchServer(server, rebuildMenu);
}
