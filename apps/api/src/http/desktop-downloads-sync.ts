import { createHash } from "node:crypto";
import type { WriteStream } from "node:fs";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  abortableDelay,
  BONDBOT_GITHUB_OWNER,
  BONDBOT_GITHUB_REPO,
  compareBondbotSemver,
} from "@rakazo/core";
import { bestEffort, getLogger } from "@rakazo/logging";

const SYNC_INTERVAL_MS = 15 * 60 * 1000;
const MANIFEST_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;
const VALID_SHA256 = /^[a-fA-F0-9]{64}$/;
const VALID_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export interface DesktopSyncResult {
  updated: boolean;
  version: string | null;
  reason?: string;
}

interface GithubReleaseAsset {
  name?: unknown;
  browser_download_url?: unknown;
  digest?: unknown;
}

interface GithubReleasePayload {
  tag_name?: unknown;
  draft?: unknown;
  assets?: unknown;
}

function normalizeVersion(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/^v/i, "");
  return VALID_VERSION.test(trimmed) ? trimmed : null;
}

function normalizeSha256(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/^sha256:/i, "");
  return VALID_SHA256.test(trimmed) ? trimmed.toLowerCase() : null;
}

async function readLocalWindowsMetadata(
  downloadsDir: string,
): Promise<{ hasExe: boolean; version: string | null; sha256: string | null }> {
  const exePath = path.join(downloadsDir, "BondBot.exe");
  const jsonPath = `${exePath}.json`;
  const hasExe = await stat(exePath)
    .then((info) => info.isFile())
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false;
      throw error;
    });

  try {
    const raw = await readFile(jsonPath, "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown; sha256?: unknown };
    return {
      hasExe,
      version: normalizeVersion(parsed.version),
      sha256: normalizeSha256(parsed.sha256),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { hasExe, version: null, sha256: null };
    }
    return { hasExe, version: null, sha256: null };
  }
}

function closeWriteStream(writer: WriteStream): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const settle = (error?: Error | null) => {
      if (settled) return;
      settled = true;
      writer.off("error", onError);
      writer.off("close", onClose);
      if (error) reject(error);
      else resolve();
    };
    const onError = (error: Error) => settle(error);
    const onClose = () => settle();
    writer.once("error", onError);
    writer.once("close", onClose);
    writer.end();
  });
}

function combinedSignal(parent: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}

/**
 * Checks GitHub Releases for a newer Windows `BondBot.exe` build and caches it atomically inside
 * `<dataDir>/downloads` so desktop clients can fetch updates fast from their BondBot server.
 */
export async function syncWindowsDesktopBinaryFromGithub(options: {
  dataDir: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<DesktopSyncResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const releaseUrl = `https://api.github.com/repos/${BONDBOT_GITHUB_OWNER}/${BONDBOT_GITHUB_REPO}/releases/latest`;
  const releaseRes = await fetchImpl(releaseUrl, {
    headers: { Accept: "application/vnd.github+json" },
    cache: "no-store",
    signal: combinedSignal(options.signal, MANIFEST_TIMEOUT_MS),
  });

  if (releaseRes.status === 404) {
    return { updated: false, version: null, reason: "no-release" };
  }
  if (!releaseRes.ok) {
    throw new Error(`GitHub releases check failed with HTTP ${releaseRes.status}.`);
  }

  const release = (await releaseRes.json()) as GithubReleasePayload;
  if (release.draft === true || !Array.isArray(release.assets)) {
    return { updated: false, version: null, reason: "no-assets" };
  }

  const assets = release.assets as GithubReleaseAsset[];
  const exeAsset = assets.find(
    (asset) => asset.name === "BondBot.exe" && typeof asset.browser_download_url === "string",
  );
  if (!exeAsset || typeof exeAsset.browser_download_url !== "string") {
    return { updated: false, version: null, reason: "no-windows-asset" };
  }

  let remoteVersion = normalizeVersion(release.tag_name);
  let expectedSha = normalizeSha256(exeAsset.digest);

  const sidecarAsset = assets.find(
    (asset) => asset.name === "BondBot.exe.json" && typeof asset.browser_download_url === "string",
  );
  if (sidecarAsset && typeof sidecarAsset.browser_download_url === "string") {
    const sidecarRes = await bestEffort(
      "fetch BondBot.exe.json release asset",
      fetchImpl(sidecarAsset.browser_download_url, {
        cache: "no-store",
        signal: combinedSignal(options.signal, MANIFEST_TIMEOUT_MS),
      }),
    );
    if (sidecarRes?.ok) {
      const parsed =
        (await bestEffort(
          "parse BondBot.exe.json release asset",
          sidecarRes.json() as Promise<{ version?: unknown; sha256?: unknown }>,
        )) ?? {};
      remoteVersion = normalizeVersion(parsed.version) ?? remoteVersion;
      expectedSha = normalizeSha256(parsed.sha256) ?? expectedSha;
    }
  }

  if (!remoteVersion) {
    return { updated: false, version: null, reason: "unparseable-version" };
  }

  const downloadsDir = path.join(options.dataDir, "downloads");
  const local = await readLocalWindowsMetadata(downloadsDir);
  if (
    local.hasExe &&
    local.version !== null &&
    compareBondbotSemver(remoteVersion, local.version) <= 0
  ) {
    return { updated: false, version: local.version, reason: "up-to-date" };
  }

  await mkdir(downloadsDir, { recursive: true });
  const exePath = path.join(downloadsDir, "BondBot.exe");
  const exeTmpPath = path.join(downloadsDir, `BondBot.exe.${Date.now()}.tmp`);
  const jsonPath = `${exePath}.json`;
  const jsonTmpPath = `${jsonPath}.${Date.now()}.tmp`;

  const downloadRes = await fetchImpl(exeAsset.browser_download_url, {
    cache: "no-store",
    signal: combinedSignal(options.signal, DOWNLOAD_TIMEOUT_MS),
  });
  if (!downloadRes.ok || downloadRes.body === null) {
    throw new Error(`Windows installer download failed with HTTP ${downloadRes.status}.`);
  }

  const hash = createHash("sha256");
  const writer = createWriteStream(exeTmpPath);
  writer.on("error", () => {});
  const reader = downloadRes.body.getReader();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        hash.update(value);
        await new Promise<void>((resolve, reject) => {
          writer.write(value, (error) => (error ? reject(error) : resolve()));
        });
      }
    }
    await closeWriteStream(writer);

    const actualSha = hash.digest("hex");
    if (expectedSha && actualSha !== expectedSha) {
      throw new Error(
        `Downloaded BondBot.exe checksum mismatch (expected ${expectedSha}, got ${actualSha}).`,
      );
    }

    await writeFile(
      jsonTmpPath,
      `${JSON.stringify({ version: remoteVersion, sha256: actualSha }, null, 2)}\n`,
      "utf8",
    );
    await rename(exeTmpPath, exePath);
    await rename(jsonTmpPath, jsonPath);
    return { updated: true, version: remoteVersion };
  } catch (error) {
    writer.destroy();
    await bestEffort("remove partial BondBot.exe sync", rm(exeTmpPath, { force: true }));
    await bestEffort("remove partial BondBot.exe.json sync", rm(jsonTmpPath, { force: true }));
    throw error;
  }
}

/**
 * Starts a periodic background sync that keeps `<dataDir>/downloads/BondBot.exe` updated from
 * GitHub Releases whenever a newer release is published.
 */
export function startDesktopDownloadSync(options: {
  dataDir: string;
  intervalMs?: number;
  initialDelayMs?: number;
  fetchImpl?: typeof fetch;
}): () => Promise<void> {
  const intervalMs = options.intervalMs ?? SYNC_INTERVAL_MS;
  const initialDelayMs = options.initialDelayMs ?? 15_000;
  const stopping = new AbortController();

  const loop = (async () => {
    if (initialDelayMs > 0) {
      await abortableDelay(initialDelayMs, stopping.signal);
    }
    while (!stopping.signal.aborted) {
      try {
        const result = await syncWindowsDesktopBinaryFromGithub({
          dataDir: options.dataDir,
          fetchImpl: options.fetchImpl,
          signal: stopping.signal,
        });
        if (result.updated) {
          getLogger().info("synced BondBot.exe from GitHub release", {
            "bondbot.version": result.version,
          });
        }
      } catch (error) {
        if (!stopping.signal.aborted) {
          getLogger().warn("desktop installer sync failed", { error });
        }
      }
      await abortableDelay(intervalMs, stopping.signal);
    }
  })();

  return async () => {
    stopping.abort();
    await loop;
  };
}
