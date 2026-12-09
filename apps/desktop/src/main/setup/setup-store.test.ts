import { mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearSetup,
  readSavedSetup,
  readSetup,
  readUiLocale,
  removeSavedServer,
  savedStartupTarget,
  setupFilePath,
  writeSetup,
  writeUiLocale,
} from "./setup-store.js";

let userData: string;

beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), "rakazo-setup-"));
});

afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

describe("setup store", () => {
  it("persists removal of only the selected URL without changing the active server", async () => {
    const current = { mode: "existing", serverUrl: "https://active.example" } as const;
    const keep = { mode: "existing", serverUrl: "https://saved.example:8443" } as const;
    const remove = { mode: "existing", serverUrl: "https://saved.example" } as const;
    await writeSetup(userData, current, [keep, remove]);
    await expect(
      removeSavedServer(userData, current, [keep, remove], remove.serverUrl),
    ).resolves.toEqual([keep]);
    await expect(readSavedSetup(userData)).resolves.toEqual({ setup: current, servers: [keep] });
  });

  it("refuses to remove the active URL", async () => {
    const current = { mode: "existing", serverUrl: "https://active.example" } as const;
    await writeSetup(userData, current, []);
    await expect(
      removeSavedServer(userData, current, [current], current.serverUrl),
    ).resolves.toBeNull();
    await expect(readSetup(userData)).resolves.toEqual(current);
  });

  it("reports no setup before the first run", async () => {
    await expect(readSetup(userData)).resolves.toBeNull();
  });

  it("keeps the chosen instance across launches", async () => {
    await writeSetup(userData, { mode: "existing", serverUrl: "https://rakazo.example.com" }, []);
    await expect(readSetup(userData)).resolves.toEqual({
      mode: "existing",
      serverUrl: "https://rakazo.example.com",
    });
  });

  it("saves only the earlier servers that still let the file be read back", async () => {
    // The largest headers a server accepts, with values that JSON escaping doubles.
    const headers = Object.fromEntries(
      Array.from({ length: 8 }, (_, index) => [`x-${"a".repeat(250)}${index}`, '"'.repeat(1024)]),
    );
    const servers = Array.from({ length: 5 }, (_, index) => ({
      mode: "existing" as const,
      serverUrl: `https://server-${index}.example.com`,
      headers,
    }));
    const current = { mode: "existing" as const, serverUrl: "https://rakazo.example.com" };

    const kept = await writeSetup(userData, current, servers);

    expect(kept.length).toBeLessThan(servers.length);
    await expect(readSavedSetup(userData)).resolves.toEqual({ setup: current, servers: kept });
  });

  it("clears saved setup so first-run runs again", async () => {
    await writeSetup(userData, { mode: "existing", serverUrl: "https://rakazo.example.com" }, []);
    await clearSetup(userData);
    await expect(readSetup(userData)).resolves.toBeNull();
  });

  it("creates the user data directory when it does not exist yet", async () => {
    const nested = path.join(userData, "nested", "profile");
    await writeSetup(nested, { mode: "new", serverUrl: "http://127.0.0.1:5173" }, []);
    await expect(readSetup(nested)).resolves.toEqual({
      mode: "new",
      serverUrl: "http://127.0.0.1:5173",
    });
  });

  it.runIf(process.platform !== "win32")("keeps the saved address private", async () => {
    await writeSetup(userData, { mode: "existing", serverUrl: "https://rakazo.example.com" }, []);
    const info = await stat(setupFilePath(userData));
    expect(info.mode & 0o777).toBe(0o600);
  });

  it.runIf(process.platform !== "win32")(
    "does not load setup through a final symlink",
    async () => {
      const target = path.join(userData, "linked-setup.json");
      await writeFile(
        target,
        JSON.stringify({ mode: "existing", serverUrl: "https://rakazo.example.com" }),
        "utf8",
      );
      await symlink(target, setupFilePath(userData));

      await expect(readSetup(userData)).resolves.toBeNull();
    },
  );

  it.runIf(process.platform !== "win32")(
    "replaces a final symlink instead of overwriting its target",
    async () => {
      const victim = path.join(userData, "victim.txt");
      await writeFile(victim, "untouched", "utf8");
      await symlink(victim, setupFilePath(userData));

      await writeSetup(userData, { mode: "existing", serverUrl: "https://rakazo.example.com" }, []);

      await expect(readSetup(userData)).resolves.toEqual({
        mode: "existing",
        serverUrl: "https://rakazo.example.com",
      });
      await expect(readFile(victim, "utf8")).resolves.toBe("untouched");
    },
  );

  it("falls back to setup when the saved file is corrupt", async () => {
    await writeFile(setupFilePath(userData), "{ not json", "utf8");
    await expect(readSetup(userData)).resolves.toBeNull();
  });

  it("opens setup for a saved file it cannot read, and Cloud only on a first launch", async () => {
    await expect(savedStartupTarget(userData, { saved: null })).resolves.toMatchObject({
      source: "cloud",
    });
    await writeFile(setupFilePath(userData), "{ not json", "utf8");
    await expect(
      savedStartupTarget(userData, { saved: await readSetup(userData) }),
    ).resolves.toEqual({ kind: "setup" });
  });

  it("does not buffer an oversized saved setup", async () => {
    await writeFile(setupFilePath(userData), " ".repeat(64 * 1024 + 1), "utf8");
    await expect(readSetup(userData)).resolves.toBeNull();
  });

  it("restores setup and locale from the persistent profile when userData is wiped", async () => {
    const persistent = await mkdtemp(path.join(tmpdir(), "rakazo-persist-"));
    try {
      const current = { mode: "existing", serverUrl: "https://bondbot.example.com" } as const;
      const prior = { mode: "existing", serverUrl: "https://old.example.com" } as const;
      await writeSetup(userData, current, [prior], persistent);
      await writeUiLocale(userData, "en-US", persistent);

      // Simulate an app update / reinstall / wiped userData folder.
      const freshUserData = await mkdtemp(path.join(tmpdir(), "rakazo-fresh-"));
      try {
        await expect(readSavedSetup(freshUserData, persistent)).resolves.toEqual({
          setup: current,
          servers: [prior],
        });
        await expect(readUiLocale(freshUserData, persistent)).resolves.toBe("en-US");
        // Restored back into the fresh userData folder so subsequent lookups hit it directly.
        await expect(readSavedSetup(freshUserData)).resolves.toEqual({
          setup: current,
          servers: [prior],
        });
      } finally {
        await rm(freshUserData, { recursive: true, force: true });
      }
    } finally {
      await rm(persistent, { recursive: true, force: true });
    }
  });
});
