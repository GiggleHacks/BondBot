import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveWarmPoolSize, WarmContainerPool } from "./warm-pool.js";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string) {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("warm container pool", () => {
  it("validates SANDBOX_COMPUTER_WARM_POOL_SIZE with default 0", () => {
    expect(resolveWarmPoolSize(undefined)).toBe(0);
    expect(resolveWarmPoolSize("")).toBe(0);
    expect(resolveWarmPoolSize("0")).toBe(0);
    expect(resolveWarmPoolSize("4")).toBe(4);
    expect(resolveWarmPoolSize("20")).toBe(20);
    for (const bad of ["-1", "21", "1.5", "many"]) {
      expect(() => resolveWarmPoolSize(bad)).toThrow(/SANDBOX_COMPUTER_WARM_POOL_SIZE/);
    }
  });

  it("replenishes seeded standby containers, claims them, and cleans up on stop", async () => {
    const dataDir = await makeTempDir("rakazo-warm-data-");
    const golden = await makeTempDir("rakazo-warm-golden-");
    await writeFile(path.join(golden, "hello.txt"), "seeded-warm", "utf8");

    let seq = 0;
    const removed: string[] = [];
    const pool = new WarmContainerPool({
      size: 2,
      dataDir,
      goldenHome: golden,
      createStandby: vi.fn(async (_slotId, _name, homePath) => {
        expect(await readFile(path.join(homePath, "hello.txt"), "utf8")).toBe("seeded-warm");
        return { id: `warm-cid-${++seq}` };
      }),
      removeStandby: vi.fn(async (id) => {
        removed.push(id);
      }),
    });

    expect(await pool.replenish()).toBe(2);
    expect(pool.status().readyCount).toBe(2);

    const claimed = pool.claim();
    expect(claimed?.containerId).toBe("warm-cid-1");

    await pool.stop();
    expect(pool.status().readyCount).toBe(0);
    expect(removed).toContain("warm-cid-2");
  });
});
