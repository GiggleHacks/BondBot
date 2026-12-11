import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Actor } from "@rakazo/contracts";
import { BondbotUpdateJobSchema } from "@rakazo/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import {
  applyBondbotUpdate,
  BondbotUpdateUnavailableError,
  getBondbotUpdateAvailability,
  getBondbotUpdateProgress,
  resetBondbotUpdateStateForTests,
} from "./bondbot-update-service.js";

describe("bondbot-update-service", () => {
  const dirs: string[] = [];

  beforeEach(() => {
    resetBondbotUpdateStateForTests();
  });

  afterEach(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    dirs.length = 0;
  });

  function makeRepoCheckout() {
    const dir = mkdtempSync(path.join(tmpdir(), "bondbot-src-"));
    dirs.push(dir);
    mkdirSync(path.join(dir, ".git"), { recursive: true });
    mkdirSync(path.join(dir, "apps/web/src/lib"), { recursive: true });
    writeFileSync(
      path.join(dir, "apps/web/src/lib/bondbot-version.ts"),
      'export const BONDBOT_VERSION = "0.3.0";\n',
    );
    return dir;
  }

  /** `firstUserId` is the server's first account, which owns updates. */
  function makeDeps(
    overrides: Partial<RouterDeps["env"]> = {},
    firstUserId = "user-1",
  ): RouterDeps {
    return {
      env: {
        adminEmails: [],
        gitSha: "1111111",
        ...overrides,
      },
      prisma: {
        user: {
          findUnique: vi.fn().mockResolvedValue(null),
          findFirst: vi.fn().mockResolvedValue({ id: firstUserId }),
        },
      },
    } as unknown as RouterDeps;
  }

  const actor: Actor = {
    userId: "user-1",
    spaceId: "space-1",
    email: "owner@example.com",
    isDeploymentOwner: false,
  };

  it("detects newer GitHub versions for the server owner and caches checks", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes("apps/web/src/lib/bondbot-version.ts")) {
        return new Response('export const BONDBOT_VERSION = "99.0.0";\n', { status: 200 });
      }
      if (target.includes("packages/contracts/src/bondbot-version.ts")) {
        return new Response('export const BONDBOT_API_VERSION = "99.0.0";\n', { status: 200 });
      }
      if (target.includes("CHANGELOG-BONDBOT.md")) {
        return new Response("## [99.0.0] - 2026-11-27\n- Test note\n", { status: 200 });
      }
      if (target.includes("elie222/rakazo/compare/")) {
        return new Response(
          JSON.stringify({
            ahead_by: 1220,
            html_url: "https://github.com/elie222/rakazo/compare/abc...main",
          }),
          { status: 200 },
        );
      }
      if (target.includes("elie222/rakazo/commits")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (target.includes("elie222/rakazo/releases/latest")) {
        return new Response(JSON.stringify({ tag_name: "v0.20.0" }), { status: 200 });
      }
      return new Response(JSON.stringify({ sha: "deadbeef123456" }), { status: 200 });
    });

    const deps = makeDeps({
      bondbotUpdaterUrl: "http://updater:7092",
      bondbotUpdaterToken: "secret-token",
    });

    const first = await getBondbotUpdateAvailability(
      deps,
      actor,
      { uiVersion: "0.3.0" },
      { fetch: fetchMock as typeof fetch },
    );
    expect(first.canManage).toBe(true);
    expect(first.mode).toBe("sidecar");
    expect(first.canApply).toBe(true);
    expect(first.updateAvailable).toBe(true);
    expect(first.latestUiVersion).toBe("99.0.0");
    expect(first.changelogSummary).toBe("- Test note");
    expect(first.upstream).toMatchObject({
      aheadBy: 1220,
      latestVersion: "0.20.0",
      significant: true,
      compareUrl: "https://github.com/elie222/rakazo/compare/abc...main",
    });
    expect(fetchMock).toHaveBeenCalledTimes(7);

    // Second call uses cache unless force: true.
    await getBondbotUpdateAvailability(
      deps,
      actor,
      { uiVersion: "0.3.0" },
      { fetch: fetchMock as typeof fetch },
    );
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it("verifies upstream commit ancestry against BondBot so stale base constants stay quiet", async () => {
    const upstreamCommits = Array.from({ length: 100 }, (_, i) => ({
      sha: `upstreams${String(i).padStart(3, "0")}`,
    }));
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes("apps/web/src/lib/bondbot-version.ts")) {
        return new Response('export const BONDBOT_VERSION = "0.26.0";\n', { status: 200 });
      }
      if (target.includes("packages/contracts/src/bondbot-version.ts")) {
        return new Response('export const BONDBOT_API_VERSION = "1.28.0";\n', { status: 200 });
      }
      if (target.includes("elie222/rakazo/commits?per_page=100&page=1")) {
        return new Response(JSON.stringify(upstreamCommits), { status: 200 });
      }
      if (target.includes("elie222/rakazo/commits/v99.0.0")) {
        return new Response(JSON.stringify({ sha: "upstreams040" }), { status: 200 });
      }
      if (target.includes("elie222/rakazo/compare/upstreams037...main")) {
        return new Response(
          JSON.stringify({
            ahead_by: 37,
            html_url: "https://github.com/elie222/rakazo/compare/upstreams037...main",
          }),
          { status: 200 },
        );
      }
      if (target.includes("elie222/rakazo/compare/")) {
        return new Response(
          JSON.stringify({
            ahead_by: 1242,
            html_url: "https://github.com/elie222/rakazo/compare/stale...main",
          }),
          { status: 200 },
        );
      }
      if (target.includes("elie222/rakazo/releases/latest")) {
        return new Response(JSON.stringify({ tag_name: "v99.0.0" }), { status: 200 });
      }
      const match = /repos\/GiggleHacks\/BondBot\/compare\/(upstreams\d+)\.\.\./.exec(target);
      if (match) {
        const index = Number(match[1]!.replace("upstreams", ""));
        // Indexes >= 37 are already merged into BondBot.
        return new Response(JSON.stringify({ behind_by: index >= 37 ? 0 : 1 }), { status: 200 });
      }
      return new Response(JSON.stringify({ sha: "deadbeef123456" }), { status: 200 });
    });

    const result = await getBondbotUpdateAvailability(
      makeDeps({ gitSha: "abc1234-v0260" }),
      actor,
      { uiVersion: "0.26.0" },
      { fetch: fetchMock as typeof fetch },
    );
    expect(result.upstream).toMatchObject({
      baseCommit: "upstreams037",
      baseVersion: "99.0.0",
      latestVersion: "99.0.0",
      aheadBy: 37,
      significant: false,
      compareUrl: "https://github.com/elie222/rakazo/compare/upstreams037...main",
    });
  });

  it("keeps Rakazo upstream notice quiet below threshold and degrades cleanly on API failure", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes("apps/web/src/lib/bondbot-version.ts")) {
        return new Response('export const BONDBOT_VERSION = "0.3.0";\n', { status: 200 });
      }
      if (target.includes("packages/contracts/src/bondbot-version.ts")) {
        return new Response('export const BONDBOT_API_VERSION = "0.3.0";\n', { status: 200 });
      }
      if (target.includes("elie222/rakazo/compare/")) {
        return new Response(JSON.stringify({ ahead_by: 12 }), { status: 200 });
      }
      if (target.includes("elie222/rakazo/releases/latest")) {
        return new Response(JSON.stringify({ tag_name: "v0.20.0" }), { status: 200 });
      }
      return new Response(JSON.stringify({ sha: "deadbeef123456" }), { status: 200 });
    });

    const quiet = await getBondbotUpdateAvailability(
      makeDeps(),
      actor,
      { uiVersion: "0.3.0" },
      { fetch: fetchMock as typeof fetch },
    );
    expect(quiet.upstream).toMatchObject({
      aheadBy: 12,
      latestVersion: "0.20.0",
      significant: false,
    });

    // Upstream failure does not break BondBot's own update status check.
    resetBondbotUpdateStateForTests();
    const failUpstreamMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes("elie222/rakazo")) {
        return new Response("rate limited", { status: 403 });
      }
      if (target.includes("apps/web/src/lib/bondbot-version.ts")) {
        return new Response('export const BONDBOT_VERSION = "0.3.0";\n', { status: 200 });
      }
      if (target.includes("packages/contracts/src/bondbot-version.ts")) {
        return new Response('export const BONDBOT_API_VERSION = "0.3.0";\n', { status: 200 });
      }
      return new Response(JSON.stringify({ sha: "deadbeef123456" }), { status: 200 });
    });

    const degraded = await getBondbotUpdateAvailability(
      makeDeps(),
      actor,
      { uiVersion: "0.3.0" },
      { fetch: failUpstreamMock as typeof fetch },
    );
    expect(degraded.checkError).toBeNull();
    expect(degraded.upstream).toBeNull();
  });

  it("hides update availability from other accounts unless enabled by env", async () => {
    const fetchMock = vi.fn();
    const restrictedDeps = makeDeps({}, "someone-else");
    const hidden = await getBondbotUpdateAvailability(
      restrictedDeps,
      actor,
      { uiVersion: "0.3.0" },
      { fetch: fetchMock as typeof fetch },
    );
    expect(hidden.canManage).toBe(false);
    expect(hidden.updateAvailable).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    const openDeps = makeDeps({ bondbotAnyMemberUpdate: true }, "someone-else");
    fetchMock.mockResolvedValue(
      new Response('export const BONDBOT_VERSION = "0.3.0";', { status: 200 }),
    );
    const visible = await getBondbotUpdateAvailability(
      openDeps,
      actor,
      { uiVersion: "0.3.0" },
      { fetch: fetchMock as typeof fetch },
    );
    expect(visible.canManage).toBe(true);
  });

  it("runs source checkout updates cleanly when no updater sidecar is configured", async () => {
    const repoDir = makeRepoCheckout();
    const deps = makeDeps();
    const run = vi.fn(async (cmd: string, args: string[]) => {
      if (cmd === "git" && args[0] === "status") {
        return { ok: true, stdout: "", output: "" };
      }
      if (cmd === "git" && args[0] === "rev-parse") {
        return { ok: true, stdout: "fedcba9876\n", output: "" };
      }
      return { ok: true, stdout: "ok", output: "ok" };
    });

    const job = await applyBondbotUpdate(
      deps,
      actor,
      { expectedVersion: "0.4.0" },
      { run, startDir: repoDir },
    );
    expect(job.running).toBe(true);

    await vi.waitFor(async () => {
      const progress = await getBondbotUpdateProgress(deps, actor, { startDir: repoDir });
      expect(progress.running).toBe(false);
      expect(progress.phase).toBe("succeeded");
      expect(progress.progress).toBe(100);
      expect(progress.restartRequired).toBe(true);
    });
  });

  it("keeps a failed build's long output within the progress shape", async () => {
    const repoDir = makeRepoCheckout();
    const deps = makeDeps();
    const run = vi.fn(async (cmd: string, args: string[]) => {
      if (cmd === "pnpm" && args[0] === "build") {
        return { ok: false, stdout: "", output: "error TS2339\n".repeat(800) };
      }
      return { ok: true, stdout: "", output: "" };
    });

    await applyBondbotUpdate(deps, actor, { expectedVersion: "0.4.0" }, { run, startDir: repoDir });

    await vi.waitFor(async () => {
      const progress = await getBondbotUpdateProgress(deps, actor, { startDir: repoDir });
      expect(progress.phase).toBe("failed");
      expect(progress.error).toBe("Workspace build failed.");
      expect(BondbotUpdateJobSchema.safeParse(progress).success).toBe(true);
    });
  });

  it("reports a clear ClientError when the updater sidecar is unreachable or returns an error", async () => {
    const deps = makeDeps({
      bondbotUpdaterUrl: "http://updater:7092",
      bondbotUpdaterToken: "secret-token",
    });

    const unreachableFetch = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    await expect(
      applyBondbotUpdate(
        deps,
        actor,
        { expectedVersion: "0.24.4" },
        { fetch: unreachableFetch as typeof fetch },
      ),
    ).rejects.toThrowError(BondbotUpdateUnavailableError);

    const errorStatusFetch = vi
      .fn()
      .mockResolvedValue(new Response("sidecar overloaded", { status: 503 }));
    await expect(
      getBondbotUpdateProgress(deps, actor, { fetch: errorStatusFetch as typeof fetch }),
    ).rejects.toThrowError(new BondbotUpdateUnavailableError("sidecar overloaded"));
  });
});
