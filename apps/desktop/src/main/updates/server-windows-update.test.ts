import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deferred } from "@rakazo/core/test-async";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertSafeUpdateOrigin,
  compareSemver,
  createServerWindowsAutoUpdater,
  downloadServerWindowsInstaller,
  fetchServerWindowsManifest,
  isNewerWindowsVersion,
  removeStaleWindowsInstallers,
  ServerUpdateAuthError,
} from "./server-windows-update.js";

describe("version comparison", () => {
  it("compares semantic version strings numerically", () => {
    expect(compareSemver("0.15.1", "0.1.22")).toBe(1);
    expect(compareSemver("0.15.1", "0.15.1")).toBe(0);
    expect(compareSemver("v0.15.1", "0.15.2")).toBe(-1);
    expect(
      isNewerWindowsVersion("0.1.22", {
        available: true,
        version: "0.15.1",
        sha256: null,
        size: 100,
        updatedAt: null,
      }),
    ).toBe(true);
    expect(
      isNewerWindowsVersion("0.15.1", {
        available: true,
        version: "0.15.1",
        sha256: null,
        size: 100,
        updatedAt: null,
      }),
    ).toBe(false);
  });
});

describe("server Windows update download & adapter", () => {
  let tempRoot: string | null = null;
  afterEach(async () => {
    delete process.env.BONDBOT_ALLOW_UNVERIFIED_UPDATES;
    delete process.env.BONDBOT_ALLOW_INSECURE_HTTP_UPDATES;
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it("downloads and verifies the Windows installer sha256", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-win-upd-"));
    const payload = Buffer.from("fake-nsis-installer-payload");
    const expectedHash = createHash("sha256").update(payload).digest("hex");
    const progress: number[] = [];

    const file = await downloadServerWindowsInstaller({
      origin: "https://example.ts.net:5173",
      version: "0.15.2",
      expectedSha256: expectedHash,
      tempDir: tempRoot,
      fetchWithSession: async () =>
        new Response(payload, {
          status: 200,
          headers: { "content-length": String(payload.byteLength) },
        }),
      onProgress: (pct) => progress.push(pct),
    });

    expect(path.basename(file)).toBe("BondBot-Setup-0.15.2.exe");
    expect(await readFile(file)).toEqual(payload);
    expect(progress).toEqual([100]);
  });

  it("fetches the installer once for two callers and reuses the verified file afterwards", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-win-upd-"));
    const payload = Buffer.from("fake-nsis-installer-payload");
    const fetchWithSession = vi.fn(async () => new Response(payload, { status: 200 }));
    const options = {
      origin: "https://example.ts.net:5173",
      version: "0.15.2",
      expectedSha256: createHash("sha256").update(payload).digest("hex"),
      tempDir: tempRoot,
      fetchWithSession,
    };

    const [first, second] = await Promise.all([
      downloadServerWindowsInstaller(options),
      downloadServerWindowsInstaller(options),
    ]);
    expect(second).toBe(first);
    expect(await downloadServerWindowsInstaller(options)).toBe(first);
    expect(fetchWithSession).toHaveBeenCalledTimes(1);
  });

  it("throws ServerUpdateAuthError on HTTP 401 and removes corrupted downloads", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-win-upd-"));
    await expect(
      downloadServerWindowsInstaller({
        origin: "https://example.ts.net:5173",
        version: "0.15.2",
        expectedSha256: "f".repeat(64),
        tempDir: tempRoot,
        fetchWithSession: async () => new Response("Unauthorized", { status: 401 }),
      }),
    ).rejects.toBeInstanceOf(ServerUpdateAuthError);

    await expect(
      downloadServerWindowsInstaller({
        origin: "https://example.ts.net:5173",
        version: "0.15.2",
        expectedSha256: "0".repeat(64),
        tempDir: tempRoot,
        fetchWithSession: async () => new Response("corrupt", { status: 200 }),
      }),
    ).rejects.toThrow("could not be verified");
  });

  it("refuses installers without expectedSha256 unless BONDBOT_ALLOW_UNVERIFIED_UPDATES=1", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-win-upd-"));
    const payload = Buffer.from("unsigned-installer");
    const fetchWithSession = vi.fn(async () => new Response(payload, { status: 200 }));

    await expect(
      downloadServerWindowsInstaller({
        origin: "https://example.ts.net:5173",
        version: "0.15.2",
        expectedSha256: null,
        tempDir: tempRoot,
        fetchWithSession,
      }),
    ).rejects.toThrow("missing a SHA-256 checksum");
    expect(fetchWithSession).not.toHaveBeenCalled();

    process.env.BONDBOT_ALLOW_UNVERIFIED_UPDATES = "1";
    const file = await downloadServerWindowsInstaller({
      origin: "https://example.ts.net:5173",
      version: "0.15.2",
      expectedSha256: null,
      tempDir: tempRoot,
      fetchWithSession,
    });
    expect(await readFile(file)).toEqual(payload);
  });

  it("enforces HTTPS on update URLs while allowing loopback http://", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-win-upd-"));
    expect(assertSafeUpdateOrigin("https://updates.bondbot.app/")).toBe(
      "https://updates.bondbot.app",
    );
    expect(assertSafeUpdateOrigin("http://127.0.0.1:5173")).toBe("http://127.0.0.1:5173");
    expect(assertSafeUpdateOrigin("http://localhost:5173")).toBe("http://localhost:5173");
    expect(() => assertSafeUpdateOrigin("http://192.168.1.10:5173")).toThrow(
      "insecure HTTP update URL",
    );

    const fetchFn = vi.fn(async () => Response.json({ available: false }));
    await expect(
      fetchServerWindowsManifest("http://evil.example.com", fetchFn),
    ).rejects.toThrow("insecure HTTP update URL");
    expect(fetchFn).not.toHaveBeenCalled();

    const payload = Buffer.from("loopback-installer");
    const file = await downloadServerWindowsInstaller({
      origin: "http://127.0.0.1:5173",
      version: "0.15.3",
      expectedSha256: createHash("sha256").update(payload).digest("hex"),
      tempDir: tempRoot,
      fetchWithSession: async () => new Response(payload, { status: 200 }),
    });
    expect(await readFile(file)).toEqual(payload);
  });

  it("drives check, download, and quitAndInstall through ElectronAutoUpdater events", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-win-upd-"));
    const payload = Buffer.from("installer-binary");
    const sha256 = createHash("sha256").update(payload).digest("hex");
    const launchInstaller = vi.fn();
    const quitApp = vi.fn();
    const events: string[] = [];

    const updater = createServerWindowsAutoUpdater({
      currentVersion: "0.15.1",
      tempDir: tempRoot,
      getServerOrigin: () => "https://example.ts.net:5173",
      fetchPublic: async () =>
        Response.json({
          available: true,
          version: "0.15.2",
          sha256,
          size: payload.byteLength,
          updatedAt: "2026-12-03T12:00:00.000Z",
        }),
      fetchForOrigin: async () => new Response(payload, { status: 200 }),
      launchInstaller,
      quitApp,
    });

    updater.on("checking-for-update", () => events.push("checking"));
    updater.on("update-available", () => events.push("available"));
    updater.on("update-downloaded", () => events.push("downloaded"));

    await updater.checkForUpdates();
    await updater.downloadUpdate();
    // Silent quit-time install launches the installer silently without forcing quitApp again.
    updater.quitAndInstall(true, false);
    expect(launchInstaller).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("BondBot-Setup-0.15.2.exe"),
      { silent: true, relaunch: false },
    );
    expect(quitApp).not.toHaveBeenCalled();

    updater.quitAndInstall();
    expect(events).toEqual(["checking", "available", "downloaded"]);
    expect(launchInstaller).toHaveBeenCalledTimes(2);
    expect(launchInstaller).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("BondBot-Setup-0.15.2.exe"),
      { silent: false, relaunch: true },
    );
    expect(quitApp).toHaveBeenCalledTimes(1);

    // An install while the user is away runs silently and reopens the app.
    updater.quitAndInstall(true, true);
    expect(launchInstaller).toHaveBeenLastCalledWith(
      expect.stringContaining("BondBot-Setup-0.15.2.exe"),
      { silent: true, relaunch: true },
    );
  });

  it("does not delete an in-flight .part file when stale cleanup runs mid-download", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-win-upd-"));
    const stalePart = path.join(tempRoot, "BondBot-Setup-0.19.0.exe.12345.part");
    await writeFile(stalePart, "abandoned-part");

    const firstHalf = Buffer.from("first-chunk-");
    const secondHalf = Buffer.from("second-chunk");
    const fullPayload = Buffer.concat([firstHalf, secondHalf]);
    const expectedHash = createHash("sha256").update(fullPayload).digest("hex");

    let sendSecondChunk!: () => void;
    let closeStream!: () => void;
    const firstChunkReady = deferred<void>();

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(firstHalf);
        firstChunkReady.resolve();
        sendSecondChunk = () => controller.enqueue(secondHalf);
        closeStream = () => controller.close();
      },
    });

    const downloadPromise = downloadServerWindowsInstaller({
      origin: "https://example.ts.net:5173",
      version: "0.19.2",
      expectedSha256: expectedHash,
      tempDir: tempRoot,
      fetchWithSession: async () => new Response(stream, { status: 200 }),
    });

    await firstChunkReady.promise;
    const activeDir = tempRoot;
    await vi.waitFor(async () => {
      const entries = await readdir(activeDir);
      expect(
        entries.some(
          (name) => name.startsWith("BondBot-Setup-0.19.2.exe.") && name.endsWith(".part"),
        ),
      ).toBe(true);
    });
    await removeStaleWindowsInstallers(tempRoot, "0.19.0");

    sendSecondChunk();
    closeStream();

    const file = await downloadPromise;
    expect(await readFile(file)).toEqual(fullPayload);
    await expect(readFile(stalePart)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("parses manifest responses from /api/desktop/windows/version", async () => {
    const manifest = await fetchServerWindowsManifest(
      "https://example.ts.net:5173/",
      async (url) => {
        expect(url).toBe("https://example.ts.net:5173/api/desktop/windows/version");
        return Response.json({
          available: true,
          version: " 0.15.1 ",
          sha256: "A".repeat(64),
          size: 123,
          updatedAt: "2026-12-03T00:00:00.000Z",
        });
      },
    );
    expect(manifest).toEqual({
      available: true,
      version: "0.15.1",
      sha256: "a".repeat(64),
      size: 123,
      updatedAt: "2026-12-03T00:00:00.000Z",
    });
  });
});
