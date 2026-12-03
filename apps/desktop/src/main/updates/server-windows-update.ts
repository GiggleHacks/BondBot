import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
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

export async function fetchServerWindowsManifest(
  origin: string,
  fetchFn: (input: string, init?: RequestInit) => Promise<Response>,
  signal?: AbortSignal,
): Promise<ServerWindowsManifest> {
  const response = await fetchFn(`${origin.replace(/\/+$/, "")}/api/desktop/windows/version`, {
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
      typeof raw.sha256 === "string" && /^[a-fA-F0-9]{64}$/.test(raw.sha256.trim())
        ? raw.sha256.trim().toLowerCase()
        : null,
    size: typeof raw.size === "number" && Number.isFinite(raw.size) ? raw.size : null,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
  };
}

function safeInstallerName(version: string): string {
  const clean = version.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `BondBot-Setup-${clean}.exe`;
}

export async function downloadServerWindowsInstaller(options: {
  origin: string;
  version: string;
  expectedSha256: string | null;
  tempDir: string;
  fetchWithSession: (input: string, init?: RequestInit) => Promise<Response>;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const url = `${options.origin.replace(/\/+$/, "")}/api/desktop/windows`;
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
  const finalPath = path.join(options.tempDir, safeInstallerName(options.version));
  const partPath = `${finalPath}.${Date.now()}.part`;
  const totalBytes = Number(response.headers.get("content-length") ?? 0);
  const hash = createHash("sha256");
  const writer = createWriteStream(partPath);
  const reader = response.body.getReader();
  let receivedBytes = 0;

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
        if (totalBytes > 0 && options.onProgress) {
          options.onProgress(Math.min(100, Math.round((receivedBytes / totalBytes) * 100)));
        }
      }
    }
    await new Promise<void>((resolve, reject) => {
      writer.end((error?: Error | null) => (error ? reject(error) : resolve()));
    });

    const digest = hash.digest("hex").toLowerCase();
    if (options.expectedSha256 && digest !== options.expectedSha256.toLowerCase()) {
      throw new Error("This update could not be verified. Reinstall BondBot from a trusted download.");
    }

    await rm(finalPath, { force: true });
    await rename(partPath, finalPath);
    return finalPath;
  } catch (error) {
    writer.destroy();
    await rm(partPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export interface ServerWindowsUpdaterDeps {
  currentVersion: string;
  tempDir: string;
  getServerOrigin: () => string | null;
  fetchPublic: (input: string, init?: RequestInit) => Promise<Response>;
  fetchForOrigin: (origin: string, input: string, init?: RequestInit) => Promise<Response>;
  launchInstaller: (installerPath: string) => void;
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
          emitter.emit("update-available", { version: manifest.version });
          return { updateInfo: { version: manifest.version } };
        }
        pending = null;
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
        emitter.emit("update-downloaded", { version: manifest.version, downloadedFile: file });
        return [file];
      } catch (error) {
        emitter.emit("error", error);
        throw error;
      }
    },
    quitAndInstall(_isSilent?: boolean, isForceRunAfter = true) {
      if (!downloadedFile || isForceRunAfter === false) return;
      deps.launchInstaller(downloadedFile);
      deps.quitApp();
    },
  };

  return updater;
}
