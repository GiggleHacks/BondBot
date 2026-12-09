import { createHash, randomUUID } from "node:crypto";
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

const SYNC_INTERVAL_MS = 5 * 60 * 1000;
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

async function readLocalBuildMetadata(
  downloadsDir: string,
  fileName: string,
): Promise<{ hasBinary: boolean; version: string | null; sha256: string | null }> {
  const binPath = path.join(downloadsDir, fileName);
  const jsonPath = `${binPath}.json`;
  const hasBinary = await stat(binPath)
    .then((info) => info.isFile())
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false;
      throw error;
    });

  try {
    const raw = await readFile(jsonPath, "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown; sha256?: unknown };
    return {
      hasBinary,
      version: normalizeVersion(parsed.version),
      sha256: normalizeSha256(parsed.sha256),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { hasBinary, version: null, sha256: null };
    }
    return { hasBinary, version: null, sha256: null };
  }
}

function closeWriteStream(writer: WriteStream): Promise<void> {
  if (writer.errored) return Promise.reject(writer.errored);
  if (writer.closed) return Promise.resolve();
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

function githubHeaders(): Record<string, string> {
  const token = process.env.GITHUB_TOKEN?.trim();
  return token
    ? { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}` }
    : { Accept: "application/vnd.github+json" };
}

async function fetchLatestGithubRelease(
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<GithubReleasePayload | null> {
  const releaseUrl = `https://api.github.com/repos/${BONDBOT_GITHUB_OWNER}/${BONDBOT_GITHUB_REPO}/releases/latest`;
  const releaseRes = await fetchImpl(releaseUrl, {
    headers: githubHeaders(),
    cache: "no-store",
    signal: combinedSignal(signal, MANIFEST_TIMEOUT_MS),
  });

  if (releaseRes.status === 404) {
    return null;
  }
  if (!releaseRes.ok) {
    throw new Error(`GitHub releases check failed with HTTP ${releaseRes.status}.`);
  }
  return (await releaseRes.json()) as GithubReleasePayload;
}

/**
 * Checks GitHub Releases for a newer desktop installer asset (such as `BondBot.exe` or
 * `BondBot.AppImage`) and caches it atomically inside `<dataDir>/downloads`.
 */
export async function syncDesktopBinaryFromGithub(options: {
  dataDir: string;
  fileName: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  release?: GithubReleasePayload | null;
}): Promise<DesktopSyncResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const release =
    options.release !== undefined
      ? options.release
      : await fetchLatestGithubRelease(fetchImpl, options.signal);

  if (release === null) {
    return { updated: false, version: null, reason: "no-release" };
  }
  if (release.draft === true || !Array.isArray(release.assets)) {
    return { updated: false, version: null, reason: "no-assets" };
  }

  const assets = release.assets as GithubReleaseAsset[];
  const binaryAsset = assets.find(
    (asset) => asset.name === options.fileName && typeof asset.browser_download_url === "string",
  );
  if (!binaryAsset || typeof binaryAsset.browser_download_url !== "string") {
    return { updated: false, version: null, reason: "no-matching-asset" };
  }

  let remoteVersion = normalizeVersion(release.tag_name);
  let expectedSha = normalizeSha256(binaryAsset.digest);

  const sidecarName = `${options.fileName}.json`;
  const sidecarAsset = assets.find(
    (asset) => asset.name === sidecarName && typeof asset.browser_download_url === "string",
  );
  if (sidecarAsset && typeof sidecarAsset.browser_download_url === "string") {
    const sidecarRes = await fetchImpl(sidecarAsset.browser_download_url, {
      cache: "no-store",
      signal: combinedSignal(options.signal, MANIFEST_TIMEOUT_MS),
    });
    if (!sidecarRes.ok) {
      throw new Error(`${sidecarName} fetch failed with HTTP ${sidecarRes.status}.`);
    }
    const parsed = (await sidecarRes.json()) as { version?: unknown; sha256?: unknown };
    remoteVersion = normalizeVersion(parsed.version) ?? remoteVersion;
    const sidecarSha = normalizeSha256(parsed.sha256);
    if (!sidecarSha && !expectedSha) {
      throw new Error(`${sidecarName} did not provide a valid sha256 checksum.`);
    }
    expectedSha = sidecarSha ?? expectedSha;
  }

  if (!remoteVersion) {
    return { updated: false, version: null, reason: "unparseable-version" };
  }

  const downloadsDir = path.join(options.dataDir, "downloads");
  const local = await readLocalBuildMetadata(downloadsDir, options.fileName);
  if (
    local.hasBinary &&
    local.version !== null &&
    compareBondbotSemver(remoteVersion, local.version) <= 0 &&
    (!expectedSha || local.sha256 === expectedSha)
  ) {
    return { updated: false, version: local.version, reason: "up-to-date" };
  }

  await mkdir(downloadsDir, { recursive: true });
  const suffix = randomUUID();
  const binPath = path.join(downloadsDir, options.fileName);
  const binTmpPath = path.join(downloadsDir, `${options.fileName}.${suffix}.tmp`);
  const jsonPath = `${binPath}.json`;
  const jsonTmpPath = `${jsonPath}.${suffix}.tmp`;

  const downloadRes = await fetchImpl(binaryAsset.browser_download_url, {
    cache: "no-store",
    signal: combinedSignal(options.signal, DOWNLOAD_TIMEOUT_MS),
  });
  if (!downloadRes.ok || downloadRes.body === null) {
    throw new Error(`${options.fileName} download failed with HTTP ${downloadRes.status}.`);
  }

  const hash = createHash("sha256");
  const writer = createWriteStream(binTmpPath);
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
        `Downloaded ${options.fileName} checksum mismatch (expected ${expectedSha}, got ${actualSha}).`,
      );
    }

    await writeFile(
      jsonTmpPath,
      `${JSON.stringify({ version: remoteVersion, sha256: actualSha }, null, 2)}\n`,
      "utf8",
    );
    await rename(binTmpPath, binPath);
    await rename(jsonTmpPath, jsonPath);
    return { updated: true, version: remoteVersion };
  } catch (error) {
    await bestEffort(`cancel ${options.fileName} download stream`, reader.cancel());
    await new Promise<void>((resolve) => {
      if (writer.closed || writer.destroyed) {
        resolve();
        return;
      }
      writer.once("close", resolve);
      writer.destroy();
    });
    await bestEffort(`remove partial ${options.fileName} sync`, rm(binTmpPath, { force: true }));
    await bestEffort(`remove partial ${sidecarName} sync`, rm(jsonTmpPath, { force: true }));
    throw error;
  } finally {
    reader.releaseLock();
  }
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
  const result = await syncDesktopBinaryFromGithub({ ...options, fileName: "BondBot.exe" });
  return result.reason === "no-matching-asset" ? { ...result, reason: "no-windows-asset" } : result;
}

const SYNCED_DESKTOP_BINARIES = ["BondBot.exe", "BondBot.AppImage"] as const;

/**
 * Starts a periodic background sync that keeps `<dataDir>/downloads/BondBot.exe` and
 * `BondBot.AppImage` updated from GitHub Releases whenever a newer release is published.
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
      const fetchImpl = options.fetchImpl ?? fetch;
      let release: GithubReleasePayload | null | undefined;
      try {
        release = await fetchLatestGithubRelease(fetchImpl, stopping.signal);
      } catch (error) {
        if (!stopping.signal.aborted) {
          getLogger().warn("desktop installer release check failed", { error });
        }
      }
      if (release !== undefined && release !== null) {
        for (const fileName of SYNCED_DESKTOP_BINARIES) {
          if (stopping.signal.aborted) break;
          try {
            const result = await syncDesktopBinaryFromGithub({
              dataDir: options.dataDir,
              fileName,
              fetchImpl,
              signal: stopping.signal,
              release,
            });
            if (result.updated) {
              getLogger().info("synced desktop installer from GitHub release", {
                "bondbot.file": fileName,
                "bondbot.version": result.version,
              });
            }
          } catch (error) {
            if (!stopping.signal.aborted) {
              getLogger().warn("desktop installer sync failed", {
                "bondbot.file": fileName,
                error,
              });
            }
          }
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
