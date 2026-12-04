import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { syncWindowsDesktopBinaryFromGithub } from "./desktop-downloads-sync.js";

describe("syncWindowsDesktopBinaryFromGithub", () => {
  let tempRoot: string | null = null;
  afterEach(async () => {
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it("downloads and verifies a newer Windows release into dataDir/downloads", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-dl-sync-"));
    const payload = Buffer.from("windows-installer-bytes");
    const sha256 = createHash("sha256").update(payload).digest("hex");

    const result = await syncWindowsDesktopBinaryFromGithub({
      dataDir: tempRoot,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith("/releases/latest")) {
          return Response.json({
            tag_name: "v0.19.3",
            assets: [
              {
                name: "BondBot.exe",
                browser_download_url: "https://github.example/BondBot.exe",
                digest: `sha256:${sha256}`,
              },
              {
                name: "BondBot.exe.json",
                browser_download_url: "https://github.example/BondBot.exe.json",
              },
            ],
          });
        }
        if (url.endsWith("/BondBot.exe.json")) {
          return Response.json({ version: "0.19.3", sha256 });
        }
        return new Response(payload, { status: 200 });
      },
    });

    expect(result).toEqual({ updated: true, version: "0.19.3" });
    expect(await readFile(path.join(tempRoot, "downloads", "BondBot.exe"))).toEqual(payload);
    const meta = JSON.parse(
      await readFile(path.join(tempRoot, "downloads", "BondBot.exe.json"), "utf8"),
    );
    expect(meta).toEqual({ version: "0.19.3", sha256 });
  });

  it("skips download when the server already caches the same or newer version", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-dl-sync-"));
    const downloads = path.join(tempRoot, "downloads");
    await syncWindowsDesktopBinaryFromGithub({
      dataDir: tempRoot,
      fetchImpl: async (input) => {
        if (String(input).endsWith("/releases/latest")) {
          return Response.json({
            tag_name: "v0.19.3",
            assets: [{ name: "BondBot.exe", browser_download_url: "https://x/BondBot.exe" }],
          });
        }
        return new Response(Buffer.from("v0193"), { status: 200 });
      },
    });
    await writeFile(path.join(downloads, "BondBot.exe.json"), '{"version":"0.19.3"}\n');

    let downloaded = false;
    const second = await syncWindowsDesktopBinaryFromGithub({
      dataDir: tempRoot,
      fetchImpl: async (input) => {
        if (String(input).endsWith("/releases/latest")) {
          return Response.json({
            tag_name: "v0.19.3",
            assets: [{ name: "BondBot.exe", browser_download_url: "https://x/BondBot.exe" }],
          });
        }
        downloaded = true;
        return new Response("unexpected", { status: 500 });
      },
    });

    expect(second).toEqual({ updated: false, version: "0.19.3", reason: "up-to-date" });
    expect(downloaded).toBe(false);
  });

  it("handles repositories with no GitHub releases yet cleanly", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-dl-sync-"));
    const result = await syncWindowsDesktopBinaryFromGithub({
      dataDir: tempRoot,
      fetchImpl: async () => new Response("Not Found", { status: 404 }),
    });
    expect(result).toEqual({ updated: false, version: null, reason: "no-release" });
  });
});
