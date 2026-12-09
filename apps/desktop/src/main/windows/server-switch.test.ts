import type { BrowserWindow } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appWindowTargets, desktop } from "../desktop-state.js";

vi.mock("./app-window.js", () => ({
  revealAppWindow: vi.fn(),
  syncWindowBoundsFrom: vi.fn(),
}));

vi.mock("../setup/setup-window.js", () => ({
  destroySetupWindow: vi.fn(),
  showSetupWindow: vi.fn(),
  switchToSavedServer: vi.fn(),
}));

import {
  activateWarmServerWindow,
  clearAllWarmWindowIdleTimers,
  stashWarmServerWindow,
  takeWarmServerWindow,
  WARM_WINDOW_IDLE_MS,
} from "./server-switch.js";

function fakeWindow(url: string) {
  let destroyed = false;
  const sent: Array<[string, unknown]> = [];
  const win = {
    isDestroyed: vi.fn(() => destroyed),
    hide: vi.fn(),
    destroy: vi.fn(() => {
      destroyed = true;
    }),
    once: vi.fn(),
    webContents: {
      getURL: vi.fn(() => url),
      isCrashed: vi.fn(() => false),
      isDestroyed: vi.fn(() => destroyed),
      setAudioMuted: vi.fn(),
      send: vi.fn((channel: string, payload?: unknown) => {
        sent.push([channel, payload]);
      }),
    },
  };
  appWindowTargets.set(win as unknown as BrowserWindow, url);
  return { win: win as unknown as BrowserWindow, spy: win, sent };
}

describe("warm server window visibility & idle eviction", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    desktop.warmServerWindows.clear();
    desktop.mainWindow = null;
    desktop.replacedAppWindow = null;
    desktop.currentSetup = { mode: "existing", serverUrl: "https://two.example.test" };
    desktop.localStack = {
      webUrl: () => "http://127.0.0.1:5173",
    } as typeof desktop.localStack;
  });

  afterEach(() => {
    clearAllWarmWindowIdleTimers();
    desktop.warmServerWindows.clear();
    desktop.mainWindow = null;
    desktop.replacedAppWindow = null;
    vi.useRealTimers();
  });

  it("notifies renderer visibility false on stash and true on restore", () => {
    const first = fakeWindow("https://one.example.test");
    const second = fakeWindow("https://two.example.test");
    desktop.mainWindow = second.win;

    stashWarmServerWindow(first.win);
    expect(first.spy.webContents.setAudioMuted).toHaveBeenCalledWith(true);
    expect(first.spy.hide).toHaveBeenCalledTimes(1);
    expect(first.sent).toContainEqual(["desktop.server.visibility", { visible: false }]);
    expect(desktop.warmServerWindows.get("https://one.example.test")).toBe(first.win);

    const restored = takeWarmServerWindow("https://one.example.test");
    expect(restored).toBe(first.win);
    activateWarmServerWindow(first.win, second.win);
    expect(first.spy.webContents.setAudioMuted).toHaveBeenCalledWith(false);
    expect(first.sent).toContainEqual(["desktop.server.visibility", { visible: true }]);
  });

  it("evicts and destroys hidden warm windows after WARM_WINDOW_IDLE_MS", () => {
    const first = fakeWindow("https://one.example.test");
    const second = fakeWindow("https://two.example.test");
    desktop.mainWindow = second.win;

    stashWarmServerWindow(first.win);
    expect(desktop.warmServerWindows.has("https://one.example.test")).toBe(true);

    vi.advanceTimersByTime(WARM_WINDOW_IDLE_MS - 1_000);
    expect(first.spy.destroy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1_000);
    expect(first.spy.destroy).toHaveBeenCalledTimes(1);
    expect(desktop.warmServerWindows.has("https://one.example.test")).toBe(false);
  });

  it("cancels idle eviction when the warm window is restored before timeout", () => {
    const first = fakeWindow("https://one.example.test");
    const second = fakeWindow("https://two.example.test");
    desktop.mainWindow = second.win;

    stashWarmServerWindow(first.win);
    vi.advanceTimersByTime(WARM_WINDOW_IDLE_MS / 2);

    const restored = takeWarmServerWindow("https://one.example.test");
    expect(restored).toBe(first.win);
    activateWarmServerWindow(first.win, second.win);

    vi.advanceTimersByTime(WARM_WINDOW_IDLE_MS * 2);
    expect(first.spy.destroy).not.toHaveBeenCalled();
  });
});
