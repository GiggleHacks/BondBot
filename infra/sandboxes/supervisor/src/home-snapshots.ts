import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { bestEffort } from "@rakazo/logging";

const execFileAsync = promisify(execFile);

const SNAPSHOT_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const SNAPSHOTS_DIR_NAME = "computer-snapshots";
const METADATA_FILE = ".rakazo-snapshot.json";
const BROWSER_PROFILES_DIR = ".browser-profiles";
export const MAX_SNAPSHOTS_PER_BOT = 10;

export interface HomeSnapshotInfo {
  name: string;
  createdAt: string;
  excludeBrowserProfile: boolean;
}

export class HomeSnapshotError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function resolveComputerGoldenHome(
  value = process.env.SANDBOX_COMPUTER_GOLDEN_HOME,
): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return path.resolve(trimmed);
}

function safeBotSnapshotRoot(dataDir: string, botId: string): string {
  const sanitized = botId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  const suffix = createHash("sha256").update(botId).digest("hex").slice(0, 12);
  return path.resolve(dataDir, SNAPSHOTS_DIR_NAME, `${sanitized}-${suffix}`);
}

export function assertSnapshotName(name: string): string {
  const trimmed = name.trim();
  if (!SNAPSHOT_NAME_RE.test(trimmed) || trimmed === "." || trimmed === "..") {
    throw new HomeSnapshotError(400, "invalid snapshot name");
  }
  return trimmed;
}

function resolveSnapshotDir(dataDir: string, botId: string, name: string): string {
  const safeName = assertSnapshotName(name);
  const root = safeBotSnapshotRoot(dataDir, botId);
  const target = path.resolve(root, safeName);
  if (path.dirname(target) !== root) {
    throw new HomeSnapshotError(400, "invalid snapshot path");
  }
  return target;
}

/**
 * Copy directory contents using Copy-on-Write (`cp -a --reflink=auto`) on Linux filesystems
 * (Btrfs/XFS/ZFS) with an automatic portable fallback to `fs.cp`.
 */
export async function copyDirectoryContentsCow(
  sourceDir: string,
  destDir: string,
  options: { skipNames?: ReadonlySet<string> } = {},
): Promise<void> {
  await mkdir(destDir, { recursive: true });
  const entries = await readdir(sourceDir);
  const skip = options.skipNames ?? new Set<string>();
  const filtered = entries.filter((entry) => entry !== METADATA_FILE && !skip.has(entry));
  if (filtered.length === 0) return;

  if (process.platform === "linux") {
    try {
      await execFileAsync(
        "cp",
        [
          "-a",
          "--reflink=auto",
          "--",
          ...filtered.map((entry) => path.join(sourceDir, entry)),
          destDir,
        ],
        { timeout: 60_000 },
      );
      return;
    } catch {
      // Fall through to Node fs.cp if GNU cp --reflink=auto is unavailable (e.g. BusyBox).
    }
  }

  for (const entry of filtered) {
    await cp(path.join(sourceDir, entry), path.join(destDir, entry), {
      recursive: true,
      force: true,
      verbatimSymlinks: true,
    });
  }
}

/**
 * Seed a brand-new empty bot home from a golden base directory using Copy-on-Write clones.
 * Never overwrites a home that already has files.
 */
export async function seedHomeFromGolden(
  homePath: string,
  goldenHomePath: string | undefined,
): Promise<boolean> {
  if (!goldenHomePath) return false;
  let goldenStat: Awaited<ReturnType<typeof lstat>>;
  try {
    goldenStat = await lstat(goldenHomePath);
  } catch {
    return false;
  }
  if (!goldenStat.isDirectory() || goldenStat.isSymbolicLink()) return false;
  await mkdir(homePath, { recursive: true });
  const existing = await readdir(homePath);
  if (existing.length > 0) return false;
  await copyDirectoryContentsCow(goldenHomePath, homePath);
  return true;
}

export async function listHomeSnapshots(
  dataDir: string,
  botId: string,
): Promise<HomeSnapshotInfo[]> {
  const root = safeBotSnapshotRoot(dataDir, botId);
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return [];
  }
  const out: HomeSnapshotInfo[] = [];
  for (const name of names) {
    if (!SNAPSHOT_NAME_RE.test(name)) continue;
    const dir = path.join(root, name);
    try {
      const stat = await lstat(dir);
      if (!stat.isDirectory() || stat.isSymbolicLink()) continue;
      let createdAt = stat.mtime.toISOString();
      let excludeBrowserProfile = false;
      try {
        const meta = JSON.parse(await readFile(path.join(dir, METADATA_FILE), "utf8")) as {
          createdAt?: string;
          excludeBrowserProfile?: boolean;
        };
        if (typeof meta.createdAt === "string") createdAt = meta.createdAt;
        if (typeof meta.excludeBrowserProfile === "boolean") {
          excludeBrowserProfile = meta.excludeBrowserProfile;
        }
      } catch {
        // Missing metadata falls back to directory mtime.
      }
      out.push({ name, createdAt, excludeBrowserProfile });
    } catch {
      // Skip vanished entries during concurrent delete.
    }
  }
  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return out;
}

export async function createHomeSnapshot(
  dataDir: string,
  botId: string,
  homePath: string,
  requestedName?: string,
  options: { excludeBrowserProfile?: boolean } = {},
): Promise<HomeSnapshotInfo> {
  const existing = await listHomeSnapshots(dataDir, botId);
  const name = assertSnapshotName(
    requestedName ?? `snap-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  );
  if (existing.some((snap) => snap.name === name)) {
    throw new HomeSnapshotError(409, `snapshot "${name}" already exists`);
  }
  if (existing.length >= MAX_SNAPSHOTS_PER_BOT) {
    throw new HomeSnapshotError(
      409,
      `snapshot limit reached (max ${MAX_SNAPSHOTS_PER_BOT}); delete an older snapshot first`,
    );
  }
  const root = safeBotSnapshotRoot(dataDir, botId);
  const target = resolveSnapshotDir(dataDir, botId, name);
  const staging = path.join(root, `.staging-${name}-${Date.now()}`);
  await mkdir(staging, { recursive: true });
  const excludeBrowserProfile = Boolean(options.excludeBrowserProfile);
  const info: HomeSnapshotInfo = {
    name,
    createdAt: new Date().toISOString(),
    excludeBrowserProfile,
  };
  try {
    await copyDirectoryContentsCow(homePath, staging, {
      skipNames: excludeBrowserProfile ? new Set([BROWSER_PROFILES_DIR]) : undefined,
    });
    await writeFile(path.join(staging, METADATA_FILE), JSON.stringify(info, null, 2), "utf8");
    await rename(staging, target);
    return info;
  } catch (error) {
    await bestEffort(
      "clean up failed snapshot staging",
      rm(staging, { recursive: true, force: true }),
    );
    throw error;
  }
}

export async function restoreHomeSnapshot(
  dataDir: string,
  botId: string,
  homePath: string,
  name: string,
  options: { preserveBrowserProfile?: boolean } = {},
): Promise<{ restored: string; preservedBrowserProfile: boolean }> {
  const target = resolveSnapshotDir(dataDir, botId, name);
  let stat: Awaited<ReturnType<typeof lstat>>;
  try {
    stat = await lstat(target);
  } catch {
    throw new HomeSnapshotError(404, `snapshot "${name}" not found`);
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new HomeSnapshotError(404, `snapshot "${name}" not found`);
  }

  const preserveBrowserProfile = options.preserveBrowserProfile !== false;
  const browserProfilePath = path.join(homePath, BROWSER_PROFILES_DIR);
  const stashPath = path.join(
    safeBotSnapshotRoot(dataDir, botId),
    `.browser-stash-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
  );
  let stashed = false;

  if (preserveBrowserProfile) {
    let bpStat: Awaited<ReturnType<typeof lstat>> | null = null;
    try {
      bpStat = await lstat(browserProfilePath);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") {
        throw new HomeSnapshotError(
          409,
          `could not inspect browser profile before restore: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (bpStat?.isDirectory() && !bpStat.isSymbolicLink()) {
      await mkdir(path.dirname(stashPath), { recursive: true });
      await rename(browserProfilePath, stashPath);
      stashed = true;
    }
  }

  try {
    const currentEntries = await readdir(homePath).catch(() => [] as string[]);
    for (const entry of currentEntries) {
      await rm(path.join(homePath, entry), { recursive: true, force: true });
    }
    await copyDirectoryContentsCow(target, homePath, {
      skipNames: stashed ? new Set([BROWSER_PROFILES_DIR]) : undefined,
    });
    if (stashed) {
      await rename(stashPath, browserProfilePath);
      stashed = false;
    }
    return { restored: assertSnapshotName(name), preservedBrowserProfile: preserveBrowserProfile };
  } catch (error) {
    if (stashed) {
      await bestEffort(
        "restore stashed browser profile after failure",
        rename(stashPath, browserProfilePath),
      );
    }
    throw error;
  }
}

export async function deleteHomeSnapshot(
  dataDir: string,
  botId: string,
  name: string,
): Promise<void> {
  const target = resolveSnapshotDir(dataDir, botId, name);
  try {
    const stat = await lstat(target);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new HomeSnapshotError(404, `snapshot "${name}" not found`);
    }
  } catch (error) {
    if (error instanceof HomeSnapshotError) throw error;
    throw new HomeSnapshotError(404, `snapshot "${name}" not found`);
  }
  await rm(target, { recursive: true, force: true });
}
