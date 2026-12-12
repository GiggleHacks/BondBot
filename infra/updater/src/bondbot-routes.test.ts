import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { BondbotUpdateJob } from "@rakazo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveBondbotAutoUpdateIntervalMs } from "./bondbot-routes.js";
import { createUpdaterApp } from "./index.js";
import { resolveUpdaterConfig } from "./updater-logic.js";

describe("updater BondBot routes", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    dirs.length = 0;
  });

  function makeDeployDir() {
    const dir = mkdtempSync(path.join(tmpdir(), "bondbot-updater-test-"));
    dirs.push(dir);
    writeFileSync(path.join(dir, ".env"), "RAKAZO_IMAGE=rakazo-voice\nRAKAZO_IMAGE_TAG=local\n");
    mkdirSync(path.join(dir, ".bondbot-source/.git"), { recursive: true });
    mkdirSync(path.join(dir, ".bondbot-source/apps/web/src/lib"), { recursive: true });
    mkdirSync(path.join(dir, ".bondbot-source/packages/contracts/src"), { recursive: true });
    writeFileSync(
      path.join(dir, ".bondbot-source/apps/web/src/lib/bondbot-version.ts"),
      'export const BONDBOT_VERSION = "0.4.0";\n',
    );
    writeFileSync(
      path.join(dir, ".bondbot-source/packages/contracts/src/bondbot-version.ts"),
      'export const BONDBOT_API_VERSION = "1.9.0";\n',
    );
    return dir;
  }

  it("clones/fetches, builds, migrates, and recreates non-updater services", async () => {
    const deployDir = makeDeployDir();
    const token = "secret-updater-token-00000000000000";
    const calls: Array<{ command: string; args: string[] }> = [];
    const run = vi.fn(async (command: string, args: string[]) => {
      calls.push({ command, args });
      if (command === "git" && args[0] === "rev-parse") {
        return { ok: true, exitCode: 0, stdout: "abcdef1234\n", output: "" };
      }
      return { ok: true, exitCode: 0, stdout: "", output: "done" };
    });

    const config = resolveUpdaterConfig({
      RAKAZO_DEPLOY_DIR: deployDir,
      RAKAZO_UPDATER_TOKEN: token,
      RAKAZO_UPDATE_SERVICES: "supervisor,computer",
    });
    const app = createUpdaterApp(config, { run });

    const startRes = await app.request("/bondbot/apply", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ expectedVersion: "0.4.0" }),
    });
    expect(startRes.status).toBe(202);

    await vi.waitFor(async () => {
      const statusRes = await app.request("/bondbot/status", {
        headers: { authorization: `Bearer ${token}` },
      });
      const job = (await statusRes.json()) as BondbotUpdateJob;
      expect(job.running).toBe(false);
      expect(job.phase).toBe("succeeded");
      expect(job.progress).toBe(100);
      expect(job.targetUiVersion).toBe("0.4.0");
      expect(job.targetApiVersion).toBe("1.9.0");
      expect(job.targetCommit).toBe("abcdef1234");
    });

    const buildCall = calls.find((c) => c.command === "docker" && c.args[0] === "build");
    expect(buildCall?.args).toContain("rakazo-voice:local");
    expect(buildCall?.args).toContain("GIT_SHA=abcdef1234-v040");

    const migrateCall = calls.find((c) => c.command === "docker" && c.args.at(-1) === "migrate");
    expect(migrateCall?.args.slice(-6)).toEqual([
      "run",
      "--rm",
      "--no-deps",
      "--pull",
      "never",
      "migrate",
    ]);

    const upCall = calls.find((c) => c.command === "docker" && c.args.includes("up"));
    expect(upCall?.args).toContain("api");
    expect(upCall?.args).toContain("worker");
    expect(upCall?.args).toContain("web");
    expect(upCall?.args).toContain("supervisor");
    expect(upCall?.args).not.toContain("computer");
    expect(upCall?.args).not.toContain("updater");
  });

  it("puts the running image's tag back when the migration fails", async () => {
    const deployDir = makeDeployDir();
    const token = "secret-updater-token-00000000000000";
    const tags: string[][] = [];
    const run = vi.fn(async (command: string, args: string[]) => {
      if (command === "docker" && args[0] === "tag") tags.push(args.slice(1));
      const migrating = command === "docker" && args.includes("migrate");
      return { ok: !migrating, exitCode: migrating ? 1 : 0, stdout: "", output: "" };
    });
    const app = createUpdaterApp(
      resolveUpdaterConfig({ RAKAZO_DEPLOY_DIR: deployDir, RAKAZO_UPDATER_TOKEN: token }),
      { run },
    );

    await app.request("/bondbot/apply", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    await vi.waitFor(async () => {
      const statusRes = await app.request("/bondbot/status", {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(((await statusRes.json()) as BondbotUpdateJob).phase).toBe("failed");
    });

    expect(tags).toEqual([
      ["rakazo-voice:local", "rakazo-voice:pre-bondbot-update"],
      ["rakazo-voice:pre-bondbot-update", "rakazo-voice:local"],
    ]);
    expect(run.mock.calls.some(([, args]) => args.includes("up"))).toBe(false);
  });

  it("starts one update when two requests arrive together", async () => {
    const deployDir = makeDeployDir();
    const token = "secret-updater-token-00000000000000";
    const run = vi.fn(async (_command: string, _args: string[]) => ({
      ok: true,
      exitCode: 0,
      stdout: "",
      output: "",
    }));
    const app = createUpdaterApp(
      resolveUpdaterConfig({ RAKAZO_DEPLOY_DIR: deployDir, RAKAZO_UPDATER_TOKEN: token }),
      { run },
    );
    const apply = () =>
      app.request("/bondbot/apply", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: "0.4.0" }),
      });

    const answers = await Promise.all([apply(), apply()]);
    const jobs = (await Promise.all(answers.map((res) => res.json()))) as BondbotUpdateJob[];
    expect(jobs[1]?.jobId).toBe(jobs[0]?.jobId);
    await vi.waitFor(async () => {
      const statusRes = await app.request("/bondbot/status", {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(((await statusRes.json()) as BondbotUpdateJob).running).toBe(false);
    });
    expect(run.mock.calls.filter(([, args]) => args[0] === "build")).toHaveLength(1);
  });

  it("parses BondBot auto-update interval env settings cleanly", () => {
    expect(resolveBondbotAutoUpdateIntervalMs({})).toBe(15 * 60_000);
    expect(resolveBondbotAutoUpdateIntervalMs({ BONDBOT_AUTO_UPDATE_INTERVAL_MINUTES: "0" })).toBe(
      0,
    );
    expect(resolveBondbotAutoUpdateIntervalMs({ BONDBOT_AUTO_UPDATE_INTERVAL_MINUTES: "30" })).toBe(
      30 * 60_000,
    );
  });

  it("automatically applies background updates only when GitHub has a newer version", async () => {
    const deployDir = makeDeployDir();
    const token = "secret-updater-token-00000000000000";
    const run = vi.fn(async (command: string, args: string[]) => {
      if (command === "git" && args[0] === "rev-parse") {
        return { ok: true, exitCode: 0, stdout: "fedcba9876\n", output: "" };
      }
      return { ok: true, exitCode: 0, stdout: "", output: "ok" };
    });
    const app = createUpdaterApp(
      resolveUpdaterConfig({ RAKAZO_DEPLOY_DIR: deployDir, RAKAZO_UPDATER_TOKEN: token }),
      { run },
    );

    const sameVersionFetch: typeof fetch = async (input) => {
      if (String(input).includes("bondbot-version.ts")) {
        return new Response(
          String(input).includes("contracts")
            ? 'export const BONDBOT_API_VERSION = "1.9.0";\n'
            : 'export const BONDBOT_VERSION = "0.4.0";\n',
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const upToDate = await app.checkAndApplyBondbotUpdate({ fetchImpl: sameVersionFetch });
    expect(upToDate).toEqual({ started: false, targetVersion: null, reason: "up-to-date" });
    expect(run).not.toHaveBeenCalled();

    const newerVersionFetch: typeof fetch = async (input) => {
      if (String(input).includes("contracts")) {
        return new Response('export const BONDBOT_API_VERSION = "1.10.0";\n', { status: 200 });
      }
      return new Response('export const BONDBOT_VERSION = "0.5.0";\n', { status: 200 });
    };

    const started = await app.checkAndApplyBondbotUpdate({ fetchImpl: newerVersionFetch });
    expect(started).toEqual({
      started: true,
      targetVersion: "0.5.0",
      reason: "update-available",
    });

    await vi.waitFor(async () => {
      const statusRes = await app.request("/bondbot/status", {
        headers: { authorization: `Bearer ${token}` },
      });
      const job = (await statusRes.json()) as BondbotUpdateJob;
      expect(job.running).toBe(false);
      expect(job.phase).toBe("succeeded");
    });
    expect(run.mock.calls.filter(([, args]) => args[0] === "build")).toHaveLength(1);
  });

  it("refuses to build or deploy a downgrade below the running checkout version", async () => {
    const deployDir = makeDeployDir();
    const token = "secret-updater-token-00000000000000";
    const calls: Array<{ command: string; args: string[] }> = [];
    const run = vi.fn(async (command: string, args: string[]) => {
      calls.push({ command, args });
      if (command === "git" && args[0] === "rev-parse") {
        return { ok: true, exitCode: 0, stdout: "abcdef1234\n", output: "" };
      }
      if (command === "git" && args[0] === "reset" && args[2] === "FETCH_HEAD") {
        // Simulate fetching an older release branch commit (e.g. 0.15.0 < 0.27.0 / 0.4.0).
        writeFileSync(
          path.join(deployDir, ".bondbot-source/apps/web/src/lib/bondbot-version.ts"),
          'export const BONDBOT_VERSION = "0.1.0";\n',
        );
      }
      return { ok: true, exitCode: 0, stdout: "", output: "done" };
    });

    const app = createUpdaterApp(
      resolveUpdaterConfig({ RAKAZO_DEPLOY_DIR: deployDir, RAKAZO_UPDATER_TOKEN: token }),
      { run },
    );

    const res = await app.request("/bondbot/apply", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(202);

    await vi.waitFor(async () => {
      const statusRes = await app.request("/bondbot/status", {
        headers: { authorization: `Bearer ${token}` },
      });
      const job = (await statusRes.json()) as BondbotUpdateJob;
      expect(job.running).toBe(false);
      expect(job.phase).toBe("failed");
      expect(job.error).toContain("Refusing to downgrade BondBot UI from v0.4.0 to v0.1.0");
    });

    expect(calls.some((call) => call.command === "docker")).toBe(false);
    expect(
      calls.some(
        (call) =>
          call.command === "git" && call.args[0] === "reset" && call.args[2] === "abcdef1234",
      ),
    ).toBe(true);
  });
});
