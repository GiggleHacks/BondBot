import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import type { WriteStream } from "node:fs";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { bestEffort } from "@rakazo/logging";
import type { ElectronAutoUpdater } from "./auto-update.js";

export interface ServerWindowsManifest {
  available: boolean;
  version: string | null;
  sha256: string | null;
  size: number | null;
  updatedAt: string | null;
}

export class ServerUpdateAuthError extends Error {
  constructor() {
    super("Sign in to download the BondBot update.");
    this.name = "ServerUpdateAuthError";
  }
}

function parseSemverParts(version: string): number[] | null {
  const cleaned = version.trim().replace(/^v/i, "").split("-", 1)[0] ?? "";
  if (!/^\d+(?:\.\d+){1,3}$/.test(cleaned)) return null;
  return cleaned.split(".").map((part) => Number(part));
}

/** Positive when `a > b`, negative when `a < b`, 0 when equal. */
export function compareSemver(a: string, b: string): number {
  const left = parseSemverParts(a);
  const right = parseSemverParts(b);
  if (left && right) {
    const len = Math.max(left.length, right.length);
    for (let i = 0; i < len; i++) {
      const diff = (left[i] ?? 0) - (right[i] ?? 0);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    }
    return 0;
  }
  const leftText = a.trim();
  const rightText = b.trim();
  if (leftText === rightText) return 0;
  return leftText.localeCompare(rightText);
}

export function isNewerWindowsVersion(
  currentVersion: string,
  manifest: ServerWindowsManifest,
): manifest is ServerWindowsManifest & { version: string } {
  if (!manifest.available || !manifest.version) return false;
  return compareSemver(manifest.version, currentVersion) > 0;
}

const SHA256_HEX = /^[a-fA-F0-9]{64}$/;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function allowsUnverifiedUpdates(): boolean {
  return process.env.BONDBOT_ALLOW_UNVERIFIED_UPDATES === "1";
}

function allowsInsecureHttpUpdates(): boolean {
  return (
    process.env.BONDBOT_ALLOW_INSECURE_HTTP_UPDATES === "1" || allowsUnverifiedUpdates()
  );
}

/**
 * Enforces HTTPS for update endpoints except loopback (`127.0.0.1`/`localhost`/`::1`)
 * unless explicitly opted in, preventing MITM RCE on auto-updates.
 */
export function assertSafeUpdateOrigin(origin: string): string {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error("Update server address is invalid.");
  }
  const protocol = parsed.protocol.toLowerCase();
  if (protocol === "https:") {
    return parsed.origin;
  }
  if (protocol === "http:") {
    const hostname = parsed.hostname.toLowerCase();
    if (LOOPBACK_HOSTS.has(hostname) || allowsInsecureHttpUpdates()) {
      return parsed.origin;
    }
    throw new Error(
      "Refusing insecure HTTP update URL. Auto-updates require HTTPS except on localhost.",
    );
  }
  throw new Error(`Unsupported update protocol: ${parsed.protocol}`);
}

export async function fetchServerWindowsManifest(
  origin: string,
  fetchFn: (input: string, init?: RequestInit) => Promise<Response>,
  signal?: AbortSignal,
): Promise<ServerWindowsManifest> {
  const safeOrigin = assertSafeUpdateOrigin(origin);
  const response = await fetchFn(`${safeOrigin}/api/desktop/windows/version`, {
    method: "GET",
    cache: "no-store",
    credentials: "omit",
    signal,
  });
  if (!response.ok) {
    throw new Error(`Update check failed with HTTP ${response.status}.`);
  }
  const raw = (await response.json()) as Record<string, unknown>;
  return {
    available: raw.available === true,
    version:
      typeof raw.version === "string" && raw.version.trim() !== "" ? raw.version.trim() : null,
    sha256:
      typeof raw.sha256 === "string" && SHA256_HEX.test(raw.sha256.trim())
        ? raw.sha256.trim().toLowerCase()
        : null,
    size: typeof raw.size === "number" && Number.isFinite(raw.size) ? raw.size : null,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
  };
}

const INSTALLER_FILE = /^BondBot-Setup-(.+)\.exe(\.\d+\.part)?$/;

function safeInstallerName(version: string): string {
  const clean = version.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `BondBot-Setup-${clean}.exe`;
}

async function sha256OfFile(filePath: string): Promise<string | null> {
  const hash = createHash("sha256");
  try {
    for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  return hash.digest("hex");
}

/** Active `.part` files currently being written so stale cleanup never unlinks them mid-download. */
const activePartPaths = new Set<string>();

/** Removes installers this version no longer needs, and downloads a closed app left unfinished. */
export function removeStaleWindowsInstallers(tempDir: string, currentVersion: string) {
  return bestEffort(
    "remove old update downloads",
    (async () => {
      for (const name of await readdir(tempDir)) {
        const match = INSTALLER_FILE.exec(name);
        if (!match?.[1]) continue;
        const fullPath = path.join(tempDir, name);
        if (activePartPaths.has(fullPath)) continue;
        if (match[2] || compareSemver(match[1], currentVersion) <= 0) {
          await rm(fullPath, { force: true });
        }
      }
    })(),
  );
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

interface InstallerDownloadOptions {
  origin: string;
  version: string;
  expectedSha256: string | null;
  tempDir: string;
  fetchWithSession: (input: string, init?: RequestInit) => Promise<Response>;
  onProgress?: (percent: number, receivedBytes: number, totalBytes: number) => void;
  signal?: AbortSignal;
}

/** The launch prompt and the background updater ask for the same file; one download serves both. */
const downloads = new Map<
  string,
  {
    file: Promise<string>;
    watchers: Set<(percent: number, receivedBytes: number, totalBytes: number) => void>;
  }
>();

export function downloadServerWindowsInstaller(options: InstallerDownloadOptions): Promise<string> {
  const finalPath = path.join(options.tempDir, safeInstallerName(options.version));
  const key = `${options.origin} ${finalPath}`;
  const running = downloads.get(key);
  if (running) {
    if (options.onProgress) running.watchers.add(options.onProgress);
    return running.file;
  }
  const watchers = new Set(options.onProgress ? [options.onProgress] : []);
  const file = fetchInstaller(options, finalPath, (percent, receivedBytes, totalBytes) => {
    for (const watcher of watchers) watcher(percent, receivedBytes, totalBytes);
  }).finally(() => downloads.delete(key));
  downloads.set(key, { file, watchers });
  return file;
}

async function fetchInstaller(
  options: InstallerDownloadOptions,
  finalPath: string,
  onProgress: (percent: number, receivedBytes: number, totalBytes: number) => void,
): Promise<string> {
  const safeOrigin = assertSafeUpdateOrigin(options.origin);
  const rawExpected = options.expectedSha256?.trim() ?? "";
  const expected = SHA256_HEX.test(rawExpected) ? rawExpected.toLowerCase() : null;
  if (!expected && !allowsUnverifiedUpdates()) {
    throw new Error(
      "This update is missing a SHA-256 checksum and cannot be verified. Refusing to download.",
    );
  }
  // A verified download from an earlier launch is the same file; do not fetch it again.
  if (expected && (await sha256OfFile(finalPath)) === expected) {
    onProgress(100, 0, 0);
    return finalPath;
  }
  const url = `${safeOrigin}/api/desktop/windows`;
  const response = await options.fetchWithSession(url, {
    method: "GET",
    cache: "no-store",
    signal: options.signal,
  });
  if (response.status === 401) throw new ServerUpdateAuthError();
  if (!response.ok || response.body === null) {
    throw new Error(`Download failed with HTTP ${response.status}.`);
  }

  await mkdir(options.tempDir, { recursive: true });
  const partPath = `${finalPath}.${Date.now()}.part`;
  activePartPaths.add(partPath);
  const totalBytes = Number(response.headers.get("content-length") ?? 0);
  const hash = createHash("sha256");
  const writer = createWriteStream(partPath);
  // A failed write rejects through its callback below; without a listener the stream's own
  // error event would also end the main process.
  writer.on("error", () => {});
  const reader = response.body.getReader();
  let receivedBytes = 0;
  let lastPercent = -1;
  let lastReportedBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        hash.update(value);
        await new Promise<void>((resolve, reject) => {
          writer.write(value, (error) => (error ? reject(error) : resolve()));
        });
        receivedBytes += value.byteLength;
        if (totalBytes > 0) {
          const percent = Math.min(100, Math.round((receivedBytes / totalBytes) * 100));
          if (percent !== lastPercent) {
            lastPercent = percent;
            onProgress(percent, receivedBytes, totalBytes);
          }
        } else if (receivedBytes - lastReportedBytes >= 262_144) {
          lastReportedBytes = receivedBytes;
          onProgress(0, receivedBytes, 0);
        }
      }
    }
    await closeWriteStream(writer);

    if (lastPercent !== 100) onProgress(100, receivedBytes, totalBytes);

    const actualSha256 = hash.digest("hex");
    if (!expected) {
      if (!allowsUnverifiedUpdates()) {
        throw new Error(
          "This update is missing a SHA-256 checksum and cannot be verified. Reinstall BondBot from a trusted download.",
        );
      }
    } else if (actualSha256 !== expected) {
      throw new Error(
        "This update could not be verified. Reinstall BondBot from a trusted download.",
      );
    }

    await renameWithRetry(partPath, finalPath);
    return finalPath;
  } catch (error) {
    writer.destroy();
    await bestEffort("remove a partial update download", rm(partPath, { force: true }));
    throw error;
  } finally {
    activePartPaths.delete(partPath);
  }
}

async function renameWithRetry(from: string, to: string): Promise<void> {
  // Windows Defender frequently holds a brief scan lock on freshly written `.exe` / `.part` files.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      await rm(to, { force: true });
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if ((code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") || attempt === 5) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
    }
  }
}

export interface ServerWindowsUpdaterDeps {
  currentVersion: string;
  tempDir: string;
  getServerOrigin: () => string | null;
  fetchPublic: (input: string, init?: RequestInit) => Promise<Response>;
  fetchForOrigin: (origin: string, input: string, init?: RequestInit) => Promise<Response>;
  launchInstaller: (installerPath: string, options: { silent: boolean; relaunch: boolean }) => void;
  quitApp: () => void;
}

/**
 * ElectronAutoUpdater implementation that reads updates hosted by the user's
 * configured BondBot server (`/api/desktop/windows/version` and `/api/desktop/windows`).
 */
export function createServerWindowsAutoUpdater(
  deps: ServerWindowsUpdaterDeps,
): ElectronAutoUpdater {
  const emitter = new EventEmitter();
  let pending: { origin: string; manifest: ServerWindowsManifest & { version: string } } | null =
    null;
  let downloadedFile: string | null = null;
  let downloadedVerified = false;

  const updater: ElectronAutoUpdater = {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    autoRunAppAfterInstall: true,
    allowDowngrade: false,
    allowPrerelease: false,
    disableWebInstaller: true,
    on: (event, listener) => emitter.on(event, listener),
    async checkForUpdates() {
      emitter.emit("checking-for-update");
      const origin = deps.getServerOrigin();
      if (!origin) {
        pending = null;
        emitter.emit("update-not-available");
        return null;
      }
      try {
        const manifest = await fetchServerWindowsManifest(
          origin,
          deps.fetchPublic,
          AbortSignal.timeout(5_000),
        );
        if (isNewerWindowsVersion(deps.currentVersion, manifest)) {
          pending = { origin, manifest };
          downloadedFile = null;
          downloadedVerified = false;
          emitter.emit("update-available", { version: manifest.version });
          return { updateInfo: { version: manifest.version } };
        }
        pending = null;
        downloadedVerified = false;
        emitter.emit("update-not-available");
        return null;
      } catch (error) {
        emitter.emit("error", error);
        throw error;
      }
    },
    async downloadUpdate() {
      if (!pending) {
        throw new Error("No update is available to download.");
      }
      const { origin, manifest } = pending;
      try {
        const file = await downloadServerWindowsInstaller({
          origin,
          version: manifest.version,
          expectedSha256: manifest.sha256,
          tempDir: deps.tempDir,
          fetchWithSession: (input, init) => deps.fetchForOrigin(origin, input, init),
          onProgress: (percent) => emitter.emit("download-progress", { percent }),
        });
        downloadedFile = file;
        downloadedVerified = manifest.sha256 !== null;
        emitter.emit("update-downloaded", { version: manifest.version, downloadedFile: file });
        return [file];
      } catch (error) {
        emitter.emit("error", error);
        throw error;
      }
    },
    quitAndInstall(isSilent?: boolean, isForceRunAfter = true) {
      if (!downloadedFile) return;
      if (!downloadedVerified && !allowsUnverifiedUpdates()) {
        throw new Error(
          "Refusing to launch an unverified update installer without a SHA-256 checksum.",
        );
      }
      deps.launchInstaller(downloadedFile, {
        silent: isSilent === true,
        relaunch: isForceRunAfter !== false,
      });
      if (isForceRunAfter !== false) {
        deps.quitApp();
      }
    },
  };

  return updater;
}
