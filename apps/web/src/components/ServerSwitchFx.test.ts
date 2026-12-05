// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playServerSwitchFx } from "./ServerSwitchFx";

let rootEl: HTMLDivElement;

beforeEach(() => {
  rootEl = document.createElement("div");
  rootEl.id = "root";
  rootEl.animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation);
  document.body.append(rootEl);
});

afterEach(() => {
  rootEl.remove();
  for (const el of document.querySelectorAll('[data-testid="server-switch-fx"]')) {
    el.remove();
  }
  vi.restoreAllMocks();
});

describe("ServerSwitchFx", () => {
  it("mounts kinetic overlay layers with outgoing snapshot and cleans up cleanly", () => {
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn(() => 1),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const cleanup = playServerSwitchFx({
      snapshotDataUrl: "data:image/jpeg;base64,AAA",
      direction: 1,
      fromLabel: "Alpha",
      toLabel: "Beta",
      accentColor: "#3B82F6",
    });

    expect(document.querySelector('[data-testid="server-switch-fx"]')).not.toBeNull();
    expect(document.querySelector("img")?.getAttribute("src")).toBe("data:image/jpeg;base64,AAA");
    expect(document.body.textContent).toContain("Beta");

    cleanup();
    expect(document.querySelector('[data-testid="server-switch-fx"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Beta");
  });

  it("cancels an active transition before launching a new one", () => {
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn(() => 2),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    playServerSwitchFx({
      snapshotDataUrl: null,
      direction: 1,
      fromLabel: "Alpha",
      toLabel: "Beta",
      accentColor: "#EF4444",
    });
    const cleanupSecond = playServerSwitchFx({
      snapshotDataUrl: null,
      direction: -1,
      fromLabel: "Beta",
      toLabel: "Alpha",
      accentColor: "#3B82F6",
    });

    expect(document.querySelectorAll('[data-testid="server-switch-fx"]')).toHaveLength(1);
    cleanupSecond();
    expect(document.querySelector('[data-testid="server-switch-fx"]')).toBeNull();
  });
});
