import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createHomeSnapshot,
  deleteHomeSnapshot,
  HomeSnapshotError,
  listHomeSnapshots,
  restoreHomeSnapshot,
  seedHomeFromGolden,
} from "./home-snapshots.js";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string) {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("home snapshots and golden seeding", () => {
  it("seeds an empty bot home from a golden directory without overwriting existing files", async () => {
    const golden = await makeTempDir("rakazo-golden-");
    const botHome = await makeTempDir("rakazo-home-");
    await writeFile(path.join(golden, "seed.txt"), "golden-v1", "utf8");

    expect(await seedHomeFromGolden(botHome, golden)).toBe(true);
    expect(await readFile(path.join(botHome, "seed.txt"), "utf8")).toBe("golden-v1");

    // Non-empty homes are never overwritten.
    await writeFile(path.join(botHome, "seed.txt"), "modified", "utf8");
    expect(await seedHomeFromGolden(botHome, golden)).toBe(false);
    expect(await readFile(path.join(botHome, "seed.txt"), "utf8")).toBe("modified");
  });

  it("creates, lists, restores (preserving browser logins), and deletes snapshots", async () => {
    const dataDir = await makeTempDir("rakazo-data-");
    const botHome = path.join(dataDir, "homes", "bot-1");
    await mkdir(path.join(botHome, ".browser-profiles", "chromium"), { recursive: true });
    await writeFile(path.join(botHome, "notes.txt"), "clean-state", "utf8");
    await writeFile(
      path.join(botHome, ".browser-profiles", "chromium", "Cookies"),
      "old-cookie",
      "utf8",
    );

    const created = await createHomeSnapshot(dataDir, "bot-1", botHome, "clean-1");
    expect(created.name).toBe("clean-1");
    expect((await listHomeSnapshots(dataDir, "bot-1")).map((s) => s.name)).toEqual(["clean-1"]);

    // Mutate workspace and refresh browser cookie after snapshot.
    await writeFile(path.join(botHome, "notes.txt"), "broken-state", "utf8");
    await writeFile(path.join(botHome, "junk.txt"), "remove-me", "utf8");
    await writeFile(
      path.join(botHome, ".browser-profiles", "chromium", "Cookies"),
      "fresh-cookie",
      "utf8",
    );

    // Restore while preserving live browser profile cookies.
    const restored = await restoreHomeSnapshot(dataDir, "bot-1", botHome, "clean-1", {
      preserveBrowserProfile: true,
    });
    expect(restored).toEqual({ restored: "clean-1", preservedBrowserProfile: true });
    expect(await readFile(path.join(botHome, "notes.txt"), "utf8")).toBe("clean-state");
    await expect(readFile(path.join(botHome, "junk.txt"), "utf8")).rejects.toThrow();
    expect(
      await readFile(path.join(botHome, ".browser-profiles", "chromium", "Cookies"), "utf8"),
    ).toBe("fresh-cookie");

    // Restore without preserving browser profile rolls cookies back too.
    await restoreHomeSnapshot(dataDir, "bot-1", botHome, "clean-1", {
      preserveBrowserProfile: false,
    });
    expect(
      await readFile(path.join(botHome, ".browser-profiles", "chromium", "Cookies"), "utf8"),
    ).toBe("old-cookie");

    await deleteHomeSnapshot(dataDir, "bot-1", "clean-1");
    expect(await listHomeSnapshots(dataDir, "bot-1")).toEqual([]);
  });

  it("rejects traversal and duplicate snapshot names", async () => {
    const dataDir = await makeTempDir("rakazo-data-");
    const botHome = path.join(dataDir, "homes", "bot-2");
    await mkdir(botHome, { recursive: true });
    await expect(createHomeSnapshot(dataDir, "bot-2", botHome, "../escape")).rejects.toThrow(
      HomeSnapshotError,
    );
    await createHomeSnapshot(dataDir, "bot-2", botHome, "v1");
    await expect(createHomeSnapshot(dataDir, "bot-2", botHome, "v1")).rejects.toThrow(
      /already exists/,
    );
  });
});
