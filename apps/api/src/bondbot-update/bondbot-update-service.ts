import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import type {
  Actor,
  BondbotUpdateAvailability,
  BondbotUpdateJob,
  BondbotUpdateMode,
  BondbotUpstreamUpdate,
} from "@rakazo/contracts";
import { BONDBOT_VERSION as BONDBOT_API_VERSION } from "@rakazo/contracts";
import {
  BONDBOT_GITHUB_BRANCH,
  BONDBOT_GITHUB_OWNER,
  BONDBOT_GITHUB_REPO,
  BONDBOT_REPO_URL,
  ClientError,
  compareBondbotSemver,
  extractLatestChangelogNotes,
  isBondbotVersionNewer,
  isRakazoUpdateSignificant,
  normalizeSemverTag,
  parseBondbotVersionFile,
  RAKAZO_BASE_COMMIT,
  RAKAZO_BASE_VERSION,
  RAKAZO_GITHUB_BRANCH,
  RAKAZO_GITHUB_OWNER,
  RAKAZO_GITHUB_REPO,
  RAKAZO_REPO_URL,
  RAKAZO_SIGNIFICANT_AHEAD_COMMITS,
  rakazoCompareUrl,
} from "@rakazo/core";

export class BondbotUpdateBusyError extends ClientError {
  constructor(message = "Another update is already in progress.") {
    super("CONFLICT", message, "BONDBOT_UPDATE_BUSY");
    this.name = "BondbotUpdateBusyError";
  }
}

export class BondbotUpdateUnavailableError extends ClientError {
  constructor(
    message = "Updater sidecar is unreachable. Make sure the updater service is running.",
    options?: ErrorOptions,
  ) {
    super("SERVICE_UNAVAILABLE", message, "BONDBOT_UPDATE_UNAVAILABLE", options);
    this.name = "BondbotUpdateUnavailableError";
  }
}

/** A failed step: a short message to show, and the end of its output for the log. */
class SourceUpdateFailure extends Error {
  readonly logTail: string | null;
  constructor(message: string, output: string) {
    super(message);
    this.name = "SourceUpdateFailure";
    this.logTail = outputTail(output);
  }
}

/** The end of a command's output, short enough for the job's logTail. */
export function outputTail(output: string): string | null {
  const trimmed = output.trim();
  return trimmed.length > 3500 ? trimmed.slice(-3500) : trimmed || null;
}

export class BondbotUpdateForbiddenError extends ClientError {
  constructor(message = "Only this server's owner can update BondBot.") {
    super("FORBIDDEN", message, "BONDBOT_UPDATE_FORBIDDEN");
    this.name = "BondbotUpdateForbiddenError";
  }
}

import { bestEffort, getLogger } from "@rakazo/logging";
import { isAdmin } from "../auth/admins.js";
import type { RouterDeps } from "../router.js";

const CHECK_CACHE_TTL_MS = 5 * 60 * 1000;
const UPSTREAM_CACHE_TTL_MS = 60 * 60 * 1000;
const UPSTREAM_FAILURE_RETRY_MS = 15 * 60 * 1000;
const GITHUB_FETCH_TIMEOUT_MS = 10_000;
const SIDECAR_FETCH_TIMEOUT_MS = 10_000;

interface CachedUpstreamStatus {
  fetchedAtMs: number;
  retryAfterMs: number;
  value: BondbotUpstreamUpdate | null;
}

interface CachedRemoteRelease {
  fetchedAtMs: number;
  checkedAt: string;
  latestUiVersion: string | null;
  latestApiVersion: string | null;
  latestCommit: string | null;
  changelogSummary: string | null;
  checkError: string | null;
}

export interface BondbotCommandResult {
  ok: boolean;
  stdout: string;
  output: string;
}

export type BondbotCommandRunner = (
  command: string,
  args: string[],
  options: {
    cwd: string;
    timeoutMs: number;
    onOutput?: (stream: "stdout" | "stderr", chunk: Buffer | string) => void;
  },
) => Promise<BondbotCommandResult>;

const defaultRunner: BondbotCommandRunner = (command, args, options) =>
  new Promise((resolve) => {
    const child = execFile(
      command,
      args,
      {
        cwd: options.cwd,
        timeout: options.timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        // pnpm is a .cmd script on Windows, which only a shell can start. The arguments are fixed.
        shell: process.platform === "win32",
      },
      (error, stdout, stderr) => {
        const combined = `${stdout}${stderr}`.trim();
        const output = combined.length > 3500 ? combined.slice(-3500) : combined;
        resolve({
          ok: !error,
          stdout: String(stdout),
          output: error && !output ? error.message : output,
        });
      },
    );
    child.stdout?.on("data", (chunk: Buffer | string) => options.onOutput?.("stdout", chunk));
    child.stderr?.on("data", (chunk: Buffer | string) => options.onOutput?.("stderr", chunk));
  });

let cachedRelease: CachedRemoteRelease | null = null;
let inFlightReleaseCheck: Promise<CachedRemoteRelease> | null = null;
let cachedUpstream: CachedUpstreamStatus | null = null;
let inFlightUpstreamCheck: Promise<BondbotUpstreamUpdate | null> | null = null;

let sourceJob: BondbotUpdateJob = {
  jobId: null,
  running: false,
  phase: "idle",
  progress: 0,
  message: "Ready",
  targetUiVersion: null,
  targetApiVersion: null,
  targetCommit: null,
  startedAt: null,
  finishedAt: null,
  error: null,
  restartRequired: false,
  logTail: null,
};

/** Reset in-memory caches for tests. */
export function resetBondbotUpdateStateForTests() {
  cachedRelease = null;
  inFlightReleaseCheck = null;
  cachedUpstream = null;
  inFlightUpstreamCheck = null;
  sourceJob = {
    jobId: null,
    running: false,
    phase: "idle",
    progress: 0,
    message: "Ready",
    targetUiVersion: null,
    targetApiVersion: null,
    targetCommit: null,
    startedAt: null,
    finishedAt: null,
    error: null,
    restartRequired: false,
    logTail: null,
  };
}

/**
 * Updating rebuilds and restarts the server for everyone, so it is the server's: an admin
 * (RAKAZO_ADMIN_EMAILS), or the first account made on it. Owning a Space is not enough, since
 * every member owns the Spaces they create.
 */
export async function canManageBondbotUpdate(deps: RouterDeps, actor: Actor): Promise<boolean> {
  if (deps.env?.bondbotAnyMemberUpdate === true) return true;
  if (actor.isDeploymentOwner === true) return true;
  if (await isAdmin(deps, actor.userId)) return true;
  // Named admins decide alone; the first account stands in only on a server that names none.
  if ((deps.env?.adminEmails ?? []).length > 0) return false;
  const first = await deps.prisma.user.findFirst({
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  return first?.id === actor.userId;
}

export async function findSourceRepoRoot(startDir = process.cwd()): Promise<string | null> {
  let dir = path.resolve(startDir);
  for (let depth = 0; depth < 6; depth += 1) {
    try {
      await access(path.join(dir, ".git"));
      await access(path.join(dir, "apps/web/src/lib/bondbot-version.ts"));
      return dir;
    } catch {
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

async function resolveUpdateMode(
  deps: RouterDeps,
  repoRoot: string | null,
): Promise<BondbotUpdateMode> {
  if (deps.env?.bondbotUpdaterUrl?.trim() && deps.env?.bondbotUpdaterToken?.trim()) {
    return "sidecar";
  }
  if (repoRoot) return "source";
  return "manual";
}

function buildManualCommands(mode: BondbotUpdateMode): string[] {
  if (mode === "source") {
    return [
      `git pull --ff-only origin ${BONDBOT_GITHUB_BRANCH}`,
      "pnpm install --frozen-lockfile",
      "pnpm build",
    ];
  }
  return [
    "docker compose pull api worker web supervisor computer",
    "docker compose run --rm migrate",
    "docker compose up -d api worker web supervisor",
  ];
}

async function fetchRemoteRelease(
  fetchImpl: typeof fetch,
  force: boolean,
): Promise<CachedRemoteRelease> {
  if (!force && cachedRelease && Date.now() - cachedRelease.fetchedAtMs < CHECK_CACHE_TTL_MS) {
    return cachedRelease;
  }
  if (!force && inFlightReleaseCheck) return inFlightReleaseCheck;

  const work = (async (): Promise<CachedRemoteRelease> => {
    const rawBase = `https://raw.githubusercontent.com/${BONDBOT_GITHUB_OWNER}/${BONDBOT_GITHUB_REPO}/${BONDBOT_GITHUB_BRANCH}`;
    const apiUrl = `https://api.github.com/repos/${BONDBOT_GITHUB_OWNER}/${BONDBOT_GITHUB_REPO}/commits/${BONDBOT_GITHUB_BRANCH}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GITHUB_FETCH_TIMEOUT_MS);
    try {
      const [webRes, contractsRes, changelogRes, commitRes] = await Promise.all([
        fetchImpl(`${rawBase}/apps/web/src/lib/bondbot-version.ts`, {
          cache: "no-store",
          signal: controller.signal,
        }),
        fetchImpl(`${rawBase}/packages/contracts/src/bondbot-version.ts`, {
          cache: "no-store",
          signal: controller.signal,
        }),
        bestEffort(
          "fetch GitHub changelog",
          fetchImpl(`${rawBase}/docs/bondbot/CHANGELOG-BONDBOT.md`, {
            cache: "no-store",
            signal: controller.signal,
          }),
        ),
        bestEffort(
          "fetch GitHub commit metadata",
          fetchImpl(apiUrl, {
            cache: "no-store",
            headers: { Accept: "application/vnd.github+json" },
            signal: controller.signal,
          }),
        ),
      ]);

      if (!webRes.ok && !contractsRes.ok) {
        const result: CachedRemoteRelease = {
          fetchedAtMs: Date.now(),
          checkedAt: new Date().toISOString(),
          latestUiVersion: null,
          latestApiVersion: null,
          latestCommit: null,
          changelogSummary: null,
          checkError: `GitHub returned ${webRes.status} while checking BondBot updates.`,
        };
        cachedRelease = result;
        return result;
      }

      const [webText, contractsText, changelogText, commitJson] = await Promise.all([
        webRes.ok ? webRes.text() : Promise.resolve(""),
        contractsRes.ok ? contractsRes.text() : Promise.resolve(""),
        changelogRes?.ok ? changelogRes.text() : Promise.resolve(""),
        commitRes?.ok
          ? bestEffort(
              "parse GitHub commit metadata",
              commitRes.json() as Promise<{ sha?: string }>,
            )
          : Promise.resolve(null),
      ]);

      const latestUiVersion = webText ? parseBondbotVersionFile(webText) : null;
      const latestApiVersion = contractsText ? parseBondbotVersionFile(contractsText) : null;
      const latestCommit =
        typeof commitJson?.sha === "string" && commitJson.sha.length >= 7
          ? commitJson.sha.slice(0, 12)
          : null;
      const changelogSummary = changelogText
        ? extractLatestChangelogNotes(changelogText, latestUiVersion)
        : null;

      const result: CachedRemoteRelease = {
        fetchedAtMs: Date.now(),
        checkedAt: new Date().toISOString(),
        latestUiVersion,
        latestApiVersion,
        latestCommit,
        changelogSummary,
        checkError: null,
      };
      cachedRelease = result;
      return result;
    } catch (error) {
      return {
        fetchedAtMs: Date.now(),
        checkedAt: new Date().toISOString(),
        latestUiVersion: cachedRelease?.latestUiVersion ?? null,
        latestApiVersion: cachedRelease?.latestApiVersion ?? null,
        latestCommit: cachedRelease?.latestCommit ?? null,
        changelogSummary: cachedRelease?.changelogSummary ?? null,
        checkError:
          error instanceof Error ? error.message : "Could not reach GitHub to check updates.",
      };
    } finally {
      clearTimeout(timer);
      inFlightReleaseCheck = null;
    }
  })();

  inFlightReleaseCheck = work;
  return work;
}

function extractBondbotGitRef(currentCommit: string | null | undefined): string {
  const match = currentCommit?.trim().match(/^([0-9a-f]{7,40})(?:[^0-9a-f].*)?$/i);
  return match?.[1] ?? BONDBOT_GITHUB_BRANCH;
}

type AncestorCheck = "ancestor" | "not_ancestor" | "unknown";

async function checkCommitInBondbot(
  fetchImpl: typeof fetch,
  headers: Record<string, string>,
  signal: AbortSignal,
  candidateSha: string,
  bondbotRef: string,
): Promise<AncestorCheck> {
  const probe = async (ref: string) =>
    bestEffort(
      "check upstream commit ancestry in BondBot",
      fetchImpl(
        `https://api.github.com/repos/${BONDBOT_GITHUB_OWNER}/${BONDBOT_GITHUB_REPO}/compare/${candidateSha}...${ref}?per_page=1`,
        { cache: "no-store", headers, signal },
      ),
    );

  let res = await probe(bondbotRef);
  if (res?.status === 404 && bondbotRef !== BONDBOT_GITHUB_BRANCH) {
    res = await probe(BONDBOT_GITHUB_BRANCH);
  }
  if (!res) return "unknown";
  if (res.status === 404) return "not_ancestor";
  if (!res.ok) return "unknown";

  const json = await bestEffort(
    "parse BondBot ancestry compare response",
    res.json() as Promise<{ behind_by?: unknown }>,
  );
  if (typeof json?.behind_by !== "number" || !Number.isFinite(json.behind_by)) {
    return "unknown";
  }
  return json.behind_by === 0 ? "ancestor" : "not_ancestor";
}

async function fetchUpstreamCommitPage(
  fetchImpl: typeof fetch,
  headers: Record<string, string>,
  signal: AbortSignal,
  page: number,
): Promise<string[] | null> {
  const url = `https://api.github.com/repos/${RAKAZO_GITHUB_OWNER}/${RAKAZO_GITHUB_REPO}/commits?per_page=100&page=${page}`;
  const res = await bestEffort(
    "fetch upstream Rakazo commit page",
    fetchImpl(url, { cache: "no-store", headers, signal }),
  );
  if (!res?.ok) return null;
  const rows = await bestEffort(
    "parse upstream Rakazo commit page",
    res.json() as Promise<unknown>,
  );
  if (!Array.isArray(rows)) return null;
  const shas = rows
    .map((entry) =>
      entry && typeof entry === "object" && "sha" in entry && typeof entry.sha === "string"
        ? entry.sha
        : null,
    )
    .filter((sha): sha is string => Boolean(sha));
  return shas.length > 0 ? shas : null;
}

async function findFirstAncestorInPage(
  fetchImpl: typeof fetch,
  headers: Record<string, string>,
  signal: AbortSignal,
  shas: string[],
  bondbotRef: string,
): Promise<{ found: string } | "not_ancestor" | "unknown"> {
  if (shas.length === 0) return "not_ancestor";
  const tailStatus = await checkCommitInBondbot(
    fetchImpl,
    headers,
    signal,
    shas[shas.length - 1]!,
    bondbotRef,
  );
  if (tailStatus !== "ancestor") return tailStatus;

  let lo = 0;
  let hi = shas.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const midStatus = await checkCommitInBondbot(
      fetchImpl,
      headers,
      signal,
      shas[mid]!,
      bondbotRef,
    );
    if (midStatus === "unknown") return "unknown";
    if (midStatus === "ancestor") hi = mid;
    else lo = mid + 1;
  }
  return { found: shas[lo]! };
}

/**
 * When the hardcoded base commit looks significantly behind, verify against GitHub whether
 * BondBot already merged newer upstream commits so stale constants cannot nag the admin.
 */
async function resolveVerifiedUpstreamBaseCommit(
  fetchImpl: typeof fetch,
  headers: Record<string, string>,
  signal: AbortSignal,
  bondbotRef: string,
): Promise<{ baseCommit: string; aheadBy: number; compareUrl: string } | null> {
  const maxPages = Math.max(1, Math.ceil(RAKAZO_SIGNIFICANT_AHEAD_COMMITS / 100));
  let matchedCommit: string | null = null;
  for (let page = 1; page <= maxPages; page += 1) {
    const shas = await fetchUpstreamCommitPage(fetchImpl, headers, signal, page);
    if (!shas) return null;
    const probe = await findFirstAncestorInPage(fetchImpl, headers, signal, shas, bondbotRef);
    if (probe === "unknown") return null;
    if (probe !== "not_ancestor") {
      matchedCommit = probe.found;
      break;
    }
    if (shas.length < 100) break;
  }
  if (!matchedCommit) return null;

  const compareUrl = `https://api.github.com/repos/${RAKAZO_GITHUB_OWNER}/${RAKAZO_GITHUB_REPO}/compare/${matchedCommit}...${RAKAZO_GITHUB_BRANCH}?per_page=1`;
  const compareRes = await bestEffort(
    "compare verified upstream Rakazo base",
    fetchImpl(compareUrl, { cache: "no-store", headers, signal }),
  );
  if (!compareRes?.ok) return null;
  const compareJson = await bestEffort(
    "parse verified upstream Rakazo compare",
    compareRes.json() as Promise<{ ahead_by?: unknown; html_url?: unknown }>,
  );
  if (typeof compareJson?.ahead_by !== "number" || !Number.isFinite(compareJson.ahead_by)) {
    return null;
  }
  return {
    baseCommit: matchedCommit,
    aheadBy: Math.max(0, Math.floor(compareJson.ahead_by)),
    compareUrl:
      typeof compareJson.html_url === "string" &&
      compareJson.html_url.startsWith(`${RAKAZO_REPO_URL}/`)
        ? compareJson.html_url
        : rakazoCompareUrl(matchedCommit),
  };
}

async function isUpstreamTagAlreadyMerged(
  fetchImpl: typeof fetch,
  headers: Record<string, string>,
  signal: AbortSignal,
  tagName: string,
  bondbotRef: string,
): Promise<boolean> {
  const res = await bestEffort(
    "fetch upstream Rakazo release tag commit",
    fetchImpl(
      `https://api.github.com/repos/${RAKAZO_GITHUB_OWNER}/${RAKAZO_GITHUB_REPO}/commits/${encodeURIComponent(tagName)}`,
      { cache: "no-store", headers, signal },
    ),
  );
  if (!res?.ok) return false;
  const json = await bestEffort(
    "parse upstream Rakazo release tag commit",
    res.json() as Promise<{ sha?: unknown }>,
  );
  if (typeof json?.sha !== "string" || json.sha.length < 7) return false;
  const status = await checkCommitInBondbot(fetchImpl, headers, signal, json.sha, bondbotRef);
  return status === "ancestor";
}

async function fetchUpstreamRakazoStatus(
  fetchImpl: typeof fetch,
  force: boolean,
  currentCommit: string | null,
): Promise<BondbotUpstreamUpdate | null> {
  if (
    !force &&
    cachedUpstream &&
    Date.now() - cachedUpstream.fetchedAtMs < cachedUpstream.retryAfterMs
  ) {
    return cachedUpstream.value;
  }
  if (!force && inFlightUpstreamCheck) return inFlightUpstreamCheck;

  const work = (async (): Promise<BondbotUpstreamUpdate | null> => {
    const compareApiUrl = `https://api.github.com/repos/${RAKAZO_GITHUB_OWNER}/${RAKAZO_GITHUB_REPO}/compare/${RAKAZO_BASE_COMMIT}...${RAKAZO_GITHUB_BRANCH}?per_page=1`;
    const latestReleaseUrl = `https://api.github.com/repos/${RAKAZO_GITHUB_OWNER}/${RAKAZO_GITHUB_REPO}/releases/latest`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GITHUB_FETCH_TIMEOUT_MS);
    try {
      const headers = { Accept: "application/vnd.github+json" };
      const [compareRes, releaseRes] = await Promise.all([
        bestEffort(
          "fetch upstream Rakazo compare metadata",
          fetchImpl(compareApiUrl, {
            cache: "no-store",
            headers,
            signal: controller.signal,
          }),
        ),
        bestEffort(
          "fetch upstream Rakazo latest release",
          fetchImpl(latestReleaseUrl, {
            cache: "no-store",
            headers,
            signal: controller.signal,
          }),
        ),
      ]);

      const compareJson = compareRes?.ok
        ? await bestEffort(
            "parse upstream Rakazo compare metadata",
            compareRes.json() as Promise<{ ahead_by?: unknown; html_url?: unknown }>,
          )
        : null;
      const releaseJson = releaseRes?.ok
        ? await bestEffort(
            "parse upstream Rakazo latest release",
            releaseRes.json() as Promise<{ tag_name?: unknown }>,
          )
        : null;

      const aheadBy =
        typeof compareJson?.ahead_by === "number" && Number.isFinite(compareJson.ahead_by)
          ? Math.max(0, Math.floor(compareJson.ahead_by))
          : null;
      const resolvedAheadBy = aheadBy ?? 0;
      const latestTagName =
        typeof releaseJson?.tag_name === "string" ? releaseJson.tag_name.trim() : null;
      const latestVersion = latestTagName ? normalizeSemverTag(latestTagName) : null;

      if (aheadBy === null && latestVersion === null) {
        const previous = cachedUpstream?.value ?? null;
        cachedUpstream = {
          fetchedAtMs: Date.now(),
          retryAfterMs: UPSTREAM_FAILURE_RETRY_MS,
          value: previous,
        };
        return previous;
      }

      const bondbotRef = extractBondbotGitRef(currentCommit);
      let effectiveBaseCommit = RAKAZO_BASE_COMMIT;
      let effectiveBaseVersion: string | null = RAKAZO_BASE_VERSION;
      let effectiveAheadBy = resolvedAheadBy;
      let compareUrl =
        typeof compareJson?.html_url === "string" &&
        compareJson.html_url.startsWith(`${RAKAZO_REPO_URL}/`)
          ? compareJson.html_url
          : rakazoCompareUrl();

      if (effectiveAheadBy >= RAKAZO_SIGNIFICANT_AHEAD_COMMITS) {
        const verified = await resolveVerifiedUpstreamBaseCommit(
          fetchImpl,
          headers,
          controller.signal,
          bondbotRef,
        );
        if (verified) {
          effectiveBaseCommit = verified.baseCommit;
          effectiveAheadBy = verified.aheadBy;
          compareUrl = verified.compareUrl;
        }
      }

      if (
        latestVersion &&
        latestTagName &&
        effectiveBaseVersion &&
        compareBondbotSemver(latestVersion, effectiveBaseVersion) > 0 &&
        (await isUpstreamTagAlreadyMerged(
          fetchImpl,
          headers,
          controller.signal,
          latestTagName,
          bondbotRef,
        ))
      ) {
        effectiveBaseVersion = latestVersion;
      }

      const significant = isRakazoUpdateSignificant({ aheadBy: effectiveAheadBy });

      const value: BondbotUpstreamUpdate = {
        repoUrl: RAKAZO_REPO_URL,
        baseCommit: effectiveBaseCommit,
        baseVersion: effectiveBaseVersion,
        latestVersion,
        aheadBy: effectiveAheadBy,
        significant,
        compareUrl,
        checkedAt: new Date().toISOString(),
      };
      cachedUpstream = {
        fetchedAtMs: Date.now(),
        retryAfterMs: UPSTREAM_CACHE_TTL_MS,
        value,
      };
      return value;
    } finally {
      clearTimeout(timer);
      inFlightUpstreamCheck = null;
    }
  })();

  inFlightUpstreamCheck = work;
  return work;
}

async function resolveCurrentUiVersion(
  explicitUiVersion: string | undefined,
  repoRoot: string | null,
): Promise<string> {
  if (explicitUiVersion && parseBondbotVersionFile(`BONDBOT_VERSION = "${explicitUiVersion}"`)) {
    return explicitUiVersion.replace(/^v/i, "");
  }
  if (repoRoot) {
    try {
      const content = await readFile(
        path.join(repoRoot, "apps/web/src/lib/bondbot-version.ts"),
        "utf8",
      );
      const parsed = parseBondbotVersionFile(content);
      if (parsed) return parsed;
    } catch {
      // Fallback below.
    }
  }
  return BONDBOT_API_VERSION;
}

export async function getBondbotUpdateAvailability(
  deps: RouterDeps,
  actor: Actor,
  input?: { force?: boolean; uiVersion?: string },
  options?: { fetch?: typeof fetch; startDir?: string },
): Promise<BondbotUpdateAvailability> {
  const canManage = await canManageBondbotUpdate(deps, actor);
  const repoRoot = await findSourceRepoRoot(options?.startDir);
  const mode = await resolveUpdateMode(deps, repoRoot);
  const currentUiVersion = await resolveCurrentUiVersion(input?.uiVersion, repoRoot);
  const currentApiVersion = BONDBOT_API_VERSION;
  const currentCommit = deps.env?.gitSha ?? null;

  if (!canManage) {
    return {
      canManage: false,
      mode,
      canApply: false,
      currentUiVersion,
      currentApiVersion,
      currentCommit,
      latestUiVersion: null,
      latestApiVersion: null,
      latestCommit: null,
      updateAvailable: false,
      changelogSummary: null,
      repoUrl: BONDBOT_REPO_URL,
      branch: BONDBOT_GITHUB_BRANCH,
      checkedAt: null,
      checkError: null,
      manualCommands: [],
      upstream: null,
    };
  }

  const fetchImpl = options?.fetch ?? fetch;
  const force = input?.force === true;
  const [release, upstream] = await Promise.all([
    fetchRemoteRelease(fetchImpl, force),
    fetchUpstreamRakazoStatus(fetchImpl, force, currentCommit),
  ]);
  const updateAvailable = isBondbotVersionNewer({
    currentUiVersion,
    currentApiVersion,
    latestUiVersion: release.latestUiVersion,
    latestApiVersion: release.latestApiVersion,
  });

  return {
    canManage: true,
    mode,
    canApply: mode === "sidecar" || mode === "source",
    currentUiVersion,
    currentApiVersion,
    currentCommit,
    latestUiVersion: release.latestUiVersion,
    latestApiVersion: release.latestApiVersion,
    latestCommit: release.latestCommit,
    updateAvailable,
    changelogSummary: release.changelogSummary,
    repoUrl: BONDBOT_REPO_URL,
    branch: BONDBOT_GITHUB_BRANCH,
    checkedAt: release.checkedAt,
    checkError: release.checkError,
    manualCommands: buildManualCommands(mode),
    upstream,
  };
}

export async function applyBondbotUpdate(
  deps: RouterDeps,
  actor: Actor,
  input?: { expectedVersion?: string },
  options?: { fetch?: typeof fetch; run?: BondbotCommandRunner; startDir?: string },
): Promise<BondbotUpdateJob> {
  if (!(await canManageBondbotUpdate(deps, actor))) {
    throw new BondbotUpdateForbiddenError("Only this server's owner can update BondBot.");
  }

  const repoRoot = await findSourceRepoRoot(options?.startDir);
  const mode = await resolveUpdateMode(deps, repoRoot);

  if (mode === "sidecar") {
    return proxyUpdaterSidecar(deps, "/bondbot/apply", {
      method: "POST",
      body: JSON.stringify({ expectedVersion: input?.expectedVersion }),
      fetchImpl: options?.fetch ?? fetch,
    });
  }

  if (mode === "source" && repoRoot) {
    if (sourceJob.running) return sourceJob;
    sourceJob = {
      jobId: randomUUID(),
      running: true,
      phase: "checking",
      progress: 8,
      message: "Preparing local BondBot update...",
      targetUiVersion: input?.expectedVersion ?? null,
      targetApiVersion: null,
      targetCommit: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
      restartRequired: false,
      logTail: null,
    };
    void runSourceCheckoutUpdate(repoRoot, options?.run ?? defaultRunner);
    return sourceJob;
  }

  return {
    jobId: null,
    running: false,
    phase: "failed",
    progress: 0,
    message: "Automatic updates require the updater sidecar or a git checkout.",
    targetUiVersion: null,
    targetApiVersion: null,
    targetCommit: null,
    startedAt: null,
    finishedAt: new Date().toISOString(),
    error: "No updater sidecar or git checkout is configured on this deployment.",
    restartRequired: false,
    logTail: null,
  };
}

export async function getBondbotUpdateProgress(
  deps: RouterDeps,
  actor: Actor,
  options?: { fetch?: typeof fetch; startDir?: string },
): Promise<BondbotUpdateJob> {
  if (!(await canManageBondbotUpdate(deps, actor))) {
    throw new BondbotUpdateForbiddenError("Only this server's owner can see update progress.");
  }
  const repoRoot = await findSourceRepoRoot(options?.startDir);
  const mode = await resolveUpdateMode(deps, repoRoot);
  if (mode === "sidecar") {
    return proxyUpdaterSidecar(deps, "/bondbot/status", {
      method: "GET",
      fetchImpl: options?.fetch ?? fetch,
    });
  }
  return sourceJob;
}

async function proxyUpdaterSidecar(
  deps: RouterDeps,
  routePath: string,
  options: { method: "GET" | "POST"; body?: string; fetchImpl: typeof fetch },
): Promise<BondbotUpdateJob> {
  const baseUrl = deps.env?.bondbotUpdaterUrl?.trim().replace(/\/$/, "");
  const token = deps.env?.bondbotUpdaterToken?.trim();
  if (!baseUrl || !token) {
    throw new Error("Updater sidecar credentials are not configured.");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SIDECAR_FETCH_TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await options.fetchImpl(`${baseUrl}${routePath}`, {
        method: options.method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(options.body ? { "content-type": "application/json" } : {}),
        },
        body: options.body,
        signal: controller.signal,
      });
    } catch (error) {
      throw new BondbotUpdateUnavailableError(
        "Updater sidecar is unreachable. Make sure the updater service is running.",
        { cause: error },
      );
    }
    if (!res.ok) {
      const text = (await bestEffort("read updater error body", res.text())) ?? "";
      if (res.status === 409) throw new BondbotUpdateBusyError();
      throw new BondbotUpdateUnavailableError(text || `Updater sidecar returned ${res.status}.`);
    }
    return (await res.json()) as BondbotUpdateJob;
  } finally {
    clearTimeout(timer);
  }
}

async function runSourceCheckoutUpdate(repoRoot: string, run: BondbotCommandRunner) {
  const log = getLogger();
  try {
    sourceJob = {
      ...sourceJob,
      phase: "checking",
      progress: 12,
      message: "Checking local git status...",
    };
    const status = await run("git", ["status", "--porcelain"], {
      cwd: repoRoot,
      timeoutMs: 15_000,
    });
    if (!status.ok)
      throw new SourceUpdateFailure("Could not inspect git working tree.", status.output);
    if (status.stdout.trim().length > 0) {
      throw new Error(
        "Local git working tree has uncommitted changes. Commit or stash them first.",
      );
    }
    const before = await run("git", ["rev-parse", "HEAD"], {
      cwd: repoRoot,
      timeoutMs: 10_000,
    });
    const beforeCommit = before.stdout.trim();
    if (!before.ok || !/^[0-9a-f]{40,64}$/.test(beforeCommit)) {
      throw new SourceUpdateFailure("Could not read HEAD before pulling.", before.output);
    }

    sourceJob = {
      ...sourceJob,
      phase: "downloading",
      progress: 26,
      message: `Pulling latest ${BONDBOT_GITHUB_BRANCH} from GitHub...`,
    };
    const pullArgs = ["pull", "--ff-only", "origin", BONDBOT_GITHUB_BRANCH];
    const pullStartedAt = Date.now();
    const pullBindings = {
      jobId: sourceJob.jobId,
      command: "git",
      args: pullArgs,
      branch: BONDBOT_GITHUB_BRANCH,
      beforeCommit,
      timeoutMs: 120_000,
    };
    log.debug("source update git pull starting", pullBindings);
    let pull: BondbotCommandResult;
    try {
      pull = await run("git", pullArgs, {
        cwd: repoRoot,
        timeoutMs: pullBindings.timeoutMs,
        onOutput: (stream, chunk) =>
          log.debug("source update git pull output", {
            ...pullBindings,
            stream,
            elapsedMs: Date.now() - pullStartedAt,
            output: String(chunk),
          }),
      });
    } catch (error) {
      log.debug("source update git pull threw", {
        ...pullBindings,
        elapsedMs: Date.now() - pullStartedAt,
        error,
      });
      throw error;
    }
    const pullDurationMs = Date.now() - pullStartedAt;
    if (!pull.ok) {
      log.debug("source update git pull failed", {
        ...pullBindings,
        elapsedMs: pullDurationMs,
        output: pull.output,
      });
      throw new SourceUpdateFailure("Could not fast-forward pull from GitHub.", pull.output);
    }
    log.debug("source update git pull completed", {
      ...pullBindings,
      elapsedMs: pullDurationMs,
      output: pull.output,
    });

    const rev = await run("git", ["rev-parse", "HEAD", "FETCH_HEAD"], {
      cwd: repoRoot,
      timeoutMs: 10_000,
    });
    const commits = rev.stdout.trim().split(/\s+/);
    if (!rev.ok || commits.length !== 2 || commits.some((sha) => !/^[0-9a-f]{40,64}$/.test(sha))) {
      throw new SourceUpdateFailure(
        "Could not verify HEAD and fetched commit after pulling.",
        rev.output,
      );
    }
    const afterCommit = commits[0] ?? "";
    const fetchedCommit = commits[1] ?? "";
    log.debug("source update git pull verifying commits", {
      ...pullBindings,
      afterCommit,
      fetchedCommit,
      changed: beforeCommit !== afterCommit,
    });
    if (afterCommit !== fetchedCommit) {
      const message = `Git pull did not update HEAD to the fetched commit (before ${beforeCommit}, after ${afterCommit}, fetched ${fetchedCommit}).`;
      log.warn("source update git pull commit mismatch", {
        ...pullBindings,
        afterCommit,
        fetchedCommit,
      });
      throw new SourceUpdateFailure(message, pull.output);
    }
    sourceJob = {
      ...sourceJob,
      targetCommit: afterCommit.slice(0, 10),
      phase: "building",
      progress: 48,
      message: "Installing workspace dependencies...",
    };

    const install = await run("pnpm", ["install", "--frozen-lockfile"], {
      cwd: repoRoot,
      timeoutMs: 300_000,
    });
    if (!install.ok) throw new SourceUpdateFailure("pnpm install failed.", install.output);

    sourceJob = {
      ...sourceJob,
      progress: 72,
      message: "Building BondBot packages and web app...",
    };
    const build = await run("pnpm", ["build"], {
      cwd: repoRoot,
      timeoutMs: 600_000,
    });
    if (!build.ok) throw new SourceUpdateFailure("Workspace build failed.", build.output);

    await bestEffort(
      "run optional source migration",
      run("pnpm", ["--filter", "@rakazo/db", "generate"], {
        cwd: repoRoot,
        timeoutMs: 60_000,
      }),
    );

    sourceJob = {
      ...sourceJob,
      running: false,
      phase: "succeeded",
      progress: 100,
      message: "Updated local checkout! Restart the server process and reload.",
      restartRequired: true,
      finishedAt: new Date().toISOString(),
      logTail: outputTail(build.output),
    };
  } catch (error) {
    sourceJob = {
      ...sourceJob,
      running: false,
      phase: "failed",
      message: "Local update failed.",
      error: (error instanceof Error ? error.message : String(error)).slice(0, 1000),
      logTail: error instanceof SourceUpdateFailure ? error.logTail : sourceJob.logTail,
      finishedAt: new Date().toISOString(),
    };
  }
}
