import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { resolveSupervisorToken } from "@rakazo/core/node/secrets-guard";
import { afterEach, describe, expect, it, vi } from "vitest";

const tempDirs: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.resetModules();
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("home snapshot HTTP routes", () => {
  it("lists, creates, restores, and deletes CoW snapshots via supervisor HTTP endpoints", async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), "rakazo-snap-routes-"));
    tempDirs.push(dataDir);
    const botHome = path.join(dataDir, "homes", "bot-snap");
    await mkdir(botHome, { recursive: true });
    await writeFile(path.join(botHome, "state.txt"), "v1", "utf8");

    vi.stubEnv("DATA_DIR", dataDir);
    vi.resetModules();
    const { supervisorApp } = await import("./routes.js");
    const headers = {
      authorization: `Bearer ${resolveSupervisorToken(process.env)}`,
      "content-type": "application/json",
      "x-rakazo-bot-id": "bot-snap",
      "x-rakazo-space-id": "space-1",
    };

    const createRes = await supervisorApp.request("/computers/bot-snap/snapshots", {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "base-v1" }),
    });
    expect(createRes.status).toBe(201);
    expect(await createRes.json()).toMatchObject({
      botId: "bot-snap",
      snapshot: { name: "base-v1" },
    });

    const listRes = await supervisorApp.request("/computers/bot-snap/snapshots", { headers });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { snapshots: Array<{ name: string }> };
    expect(listBody.snapshots.map((s) => s.name)).toEqual(["base-v1"]);

    await writeFile(path.join(botHome, "state.txt"), "mutated", "utf8");
    const restoreRes = await supervisorApp.request(
      "/computers/bot-snap/snapshots/base-v1/restore",
      { method: "POST", headers, body: JSON.stringify({ preserveBrowserProfile: true }) },
    );
    expect(restoreRes.status).toBe(200);
    expect(await readFile(path.join(botHome, "state.txt"), "utf8")).toBe("v1");

    const delRes = await supervisorApp.request("/computers/bot-snap/snapshots/base-v1", {
      method: "DELETE",
      headers,
    });
    expect(delRes.status).toBe(200);

    const listAfter = await supervisorApp.request("/computers/bot-snap/snapshots", { headers });
    const afterBody = (await listAfter.json()) as { snapshots: Array<{ name: string }> };
    expect(afterBody.snapshots).toEqual([]);
  });
});
