// @vitest-environment jsdom

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { RAKAZO_SIGNIFICANT_AHEAD_COMMITS } from "@rakazo/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isUpstreamNoticeDismissed } from "../lib/preferences/bondbot-update-pref";
import { BondBotMark } from "./BondBotMark";
import type { BondbotUpdateContextValue } from "./bondbot-update/BondbotUpdateProvider";
import { BondbotUpdateContext } from "./bondbot-update/BondbotUpdateProvider";

const baseAvailability = {
  canManage: true,
  mode: "sidecar" as const,
  canApply: true,
  currentUiVersion: "0.3.0",
  currentApiVersion: "1.8.0",
  currentCommit: "1111111",
  latestUiVersion: "0.4.0",
  latestApiVersion: "1.9.0",
  latestCommit: "2222222",
  updateAvailable: true,
  changelogSummary: "- Added one-click BondBot updater",
  repoUrl: "https://github.com/GiggleHacks/BondBot",
  branch: "main",
  checkedAt: "2026-11-27T00:00:00.000Z",
  checkError: null,
  manualCommands: [],
};

describe("BondBotMark update indicator", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  function renderMark(value: BondbotUpdateContextValue | null, mini = false) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <BondbotUpdateContext.Provider value={value}>
          <BondBotMark mini={mini} />
        </BondbotUpdateContext.Provider>,
      );
    });
    return () => act(() => root.unmount());
  }

  it("opens the update popover with the running steps", async () => {
    const startUpdate = vi.fn();
    const skipCurrentUpdate = vi.fn();
    const cleanup = renderMark({
      availability: baseAvailability,
      job: {
        jobId: "job-1",
        running: true,
        phase: "building",
        progress: 42,
        message: "Building BondBot v0.4.0...",
        targetUiVersion: "0.4.0",
        targetApiVersion: "1.9.0",
        targetCommit: "2222222",
        startedAt: "2026-11-27T00:00:00.000Z",
        finishedAt: null,
        error: null,
        restartRequired: false,
        logTail: null,
      },
      showUpdate: true,
      showUpstreamNotice: false,
      canOpenPopover: true,
      isUpdating: true,
      reconnecting: false,
      reloading: false,
      applyPending: false,
      applyError: null,
      checking: false,
      skippedVersion: null,
      checkNow: vi.fn(),
      startUpdate,
      skipCurrentUpdate,
      dismissUpstreamNotice: vi.fn(),
      reloadApp: vi.fn(),
    });

    const trigger = document.querySelector<HTMLButtonElement>(
      '[data-testid="bondbot-mark-trigger"]',
    );
    expect(trigger).toBeTruthy();

    await act(async () => {
      trigger?.click();
    });

    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="bondbot-update-popover"]')).toBeTruthy();
    });
    await vi.waitFor(() => expect(document.querySelector('[role="progressbar"]')).toBeTruthy());
    const bar = document.querySelector('[role="progressbar"]');
    expect(bar?.getAttribute("aria-valuenow")).toBe("42");
    const states = [...document.querySelectorAll("li")].map((step) => step.dataset.state);
    expect(states).toEqual(["done", "active", "pending", "pending"]);
    expect(document.body.textContent).toContain("Safe to refresh or close this page.");
    cleanup();
  });

  it("hides the trigger when no update context or non-admin user", () => {
    const cleanup = renderMark(null);
    expect(document.querySelector('[data-testid="bondbot-mark-trigger"]')).toBeNull();
    cleanup();
  });

  it("shows a quiet dot and upstream section when Rakazo base is significantly ahead", async () => {
    const dismissUpstreamNotice = vi.fn();
    const upstream = {
      repoUrl: "https://github.com/elie222/rakazo",
      baseCommit: "e6bfe3af38f292175725de64452c579ad0ea860f",
      baseVersion: "0.20.0",
      latestVersion: "0.20.0",
      aheadBy: 195,
      significant: true,
      compareUrl:
        "https://github.com/elie222/rakazo/compare/e6bfe3af38f292175725de64452c579ad0ea860f...main",
      checkedAt: "2026-12-06T03:00:00.000Z",
    };

    const cleanup = renderMark({
      availability: { ...baseAvailability, updateAvailable: false, upstream },
      job: null,
      showUpdate: false,
      showUpstreamNotice: true,
      canOpenPopover: true,
      isUpdating: false,
      reconnecting: false,
      reloading: false,
      applyPending: false,
      applyError: null,
      checking: false,
      skippedVersion: null,
      checkNow: vi.fn(),
      startUpdate: vi.fn(),
      skipCurrentUpdate: vi.fn(),
      dismissUpstreamNotice,
      reloadApp: vi.fn(),
    });

    expect(document.querySelector('[data-testid="rakazo-upstream-dot"]')).toBeTruthy();

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="bondbot-mark-trigger"]')?.click();
    });

    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="rakazo-upstream-notice"]')).toBeTruthy();
    });

    const notice = document.querySelector('[data-testid="rakazo-upstream-notice"]')!;
    expect(notice.textContent).toContain("195 commits ahead");
    expect(
      notice.querySelector<HTMLAnchorElement>('[data-testid="rakazo-upstream-compare"]')?.href,
    ).toBe(upstream.compareUrl);

    await act(async () => {
      notice.querySelector<HTMLButtonElement>('[data-testid="rakazo-upstream-dismiss"]')?.click();
    });
    expect(dismissUpstreamNotice).toHaveBeenCalledOnce();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="bondbot-update-popover"]')).toBeNull();
    });
    cleanup();
  });

  it("hides the upstream section in the popover when the notice has already been dismissed", async () => {
    const upstream = {
      repoUrl: "https://github.com/elie222/rakazo",
      baseCommit: "e8a71010c396d78b17800c92a72e3da616d08487",
      baseVersion: "0.20.0",
      latestVersion: "0.20.0",
      aheadBy: RAKAZO_SIGNIFICANT_AHEAD_COMMITS + 10,
      significant: true,
      compareUrl:
        "https://github.com/elie222/rakazo/compare/e8a71010c396d78b17800c92a72e3da616d08487...main",
      checkedAt: "2026-12-06T03:00:00.000Z",
    };

    const cleanup = renderMark({
      availability: { ...baseAvailability, updateAvailable: false, upstream },
      job: null,
      showUpdate: false,
      showUpstreamNotice: false,
      canOpenPopover: true,
      isUpdating: false,
      reconnecting: false,
      reloading: false,
      applyPending: false,
      applyError: null,
      checking: false,
      skippedVersion: null,
      checkNow: vi.fn(),
      startUpdate: vi.fn(),
      skipCurrentUpdate: vi.fn(),
      dismissUpstreamNotice: vi.fn(),
      reloadApp: vi.fn(),
    });

    expect(document.querySelector('[data-testid="rakazo-upstream-dot"]')).toBeNull();

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="bondbot-mark-trigger"]')?.click();
    });

    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="bondbot-update-popover"]')).toBeTruthy();
    });
    expect(document.querySelector('[data-testid="rakazo-upstream-notice"]')).toBeNull();
    cleanup();
  });

  it("resurfaces dismissed upstream notice only after another significant wave or release", () => {
    const base = {
      repoUrl: "https://github.com/elie222/rakazo",
      baseCommit: "e8a71010c396d78b17800c92a72e3da616d08487",
      baseVersion: "0.20.0",
      latestVersion: "0.20.0",
      aheadBy: RAKAZO_SIGNIFICANT_AHEAD_COMMITS,
      significant: true,
      compareUrl:
        "https://github.com/elie222/rakazo/compare/e8a71010c396d78b17800c92a72e3da616d08487...main",
      checkedAt: null,
    };
    const dismissed = {
      baseCommit: base.baseCommit,
      aheadBy: RAKAZO_SIGNIFICANT_AHEAD_COMMITS,
      latestVersion: "0.20.0",
    };

    expect(isUpstreamNoticeDismissed(base, dismissed)).toBe(true);
    expect(
      isUpstreamNoticeDismissed(
        { ...base, aheadBy: RAKAZO_SIGNIFICANT_AHEAD_COMMITS * 2 - 1 },
        dismissed,
      ),
    ).toBe(true);
    expect(
      isUpstreamNoticeDismissed(
        { ...base, aheadBy: RAKAZO_SIGNIFICANT_AHEAD_COMMITS * 2 },
        dismissed,
      ),
    ).toBe(false);
    expect(isUpstreamNoticeDismissed({ ...base, latestVersion: "0.21.0" }, dismissed)).toBe(false);
    expect(isUpstreamNoticeDismissed({ ...base, baseCommit: "newbase123" }, dismissed)).toBe(false);
  });
});
