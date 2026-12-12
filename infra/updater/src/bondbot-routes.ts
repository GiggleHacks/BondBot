import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BondbotUpdateJob } from "@rakazo/contracts";
import type { ComposeTarget } from "@rakazo/core";
import {
  BONDBOT_GIT_URL,
  BONDBOT_GITHUB_BRANCH,
  BONDBOT_GITHUB_OWNER,
  BONDBOT_GITHUB_REPO,
  compareBondbotSemver,
  composeUpArgv,
  isBondbotVersionNewer,
  parseBondbotVersionFile,
  RECREATED_SERVICES,
} from "@rakazo/core";
import type { Logger } from "@rakazo/logging";
import { bestEffort } from "@rakazo/logging";
import type { Hono } from "hono";
import type { StepProgress } from "./bondbot-progress.js";
import { buildProgressReader, gitProgressReader } from "./bondbot-progress.js";
import type { UpdaterCommandRunner } from "./index.js";
import { startUpdateSchedule } from "./schedule.js";
import type { UpdaterConfig } from "./updater-logic.js";
import { readEnvAssignment, readTagState } from "./updater-logic.js";

const SOURCE_DIR_NAME = ".bondbot-source";
/** How long the last successful update took, to estimate the next one. */
const LAST_RUN_FILE = ".bondbot-update-last.json";
const CLONE_TIMEOUT_MS = 300_000;
const BUILD_TIMEOUT_MS = 1_800_000;
const MIGRATE_TIMEOUT_MS = 600_000;
const RECREATE_TIMEOUT_MS = 900_000;
const GITHUB_CHECK_TIMEOUT_MS = 10_000;
const DEFAULT_BONDBOT_AUTO_UPDATE_MINUTES = 15;

/** Parses `BONDBOT_AUTO_UPDATE_INTERVAL_MINUTES` (`0` disables background self-updates). */
export function resolveBondbotAutoUpdateIntervalMs(env: NodeJS.ProcessEnv): number {
  const raw = env.BONDBOT_AUTO_UPDATE_INTERVAL_MINUTES?.trim();
  if (!raw) return DEFAULT_BONDBOT_AUTO_UPDATE_MINUTES * 60_000;
  const minutes = Number(raw);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
    return DEFAULT_BONDBOT_AUTO_UPDATE_MINUTES * 60_000;
  }
  return minutes * 60_000;
}

export interface BondbotAutoCheckResult {
  started: boolean;
  targetVersion: string | null;
  reason: string;
}

/** Periodically checks GitHub for newer BondBot releases and starts background builds cleanly. */
export function startBondbotAutoUpdate(
  checkAndApply: () => Promise<BondbotAutoCheckResult>,
  logger?: Logger,
): () => Promise<void> {
  return startUpdateSchedule(
    resolveBondbotAutoUpdateIntervalMs(process.env),
    async () => {
      const check = await checkAndApply();
      if (check.started) {
        logger?.info("scheduled BondBot background update started", {
          "bondbot.target_version": check.targetVersion,
        });
      }
    },
    (error) => logger?.warn("scheduled BondBot update check failed", { error }),
  );
}

export function initialBondbotJob(): BondbotUpdateJob {
  return {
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

export function appServicesToRecreate(configuredServices: readonly string[]): string[] {
  const services = new Set<string>(RECREATED_SERVICES);
  for (const name of configuredServices) {
    if (name !== "updater" && name !== "computer" && name !== "migrate") {
      services.add(name);
    }
  }
  return [...services];
}

export function mountBondbotRoutes(
  app: Hono,
  deps: {
    config: UpdaterConfig;
    run: UpdaterCommandRunner;
    composeTarget: ComposeTarget;
    readEnvFile: () => Promise<string>;
    isUpdateLocked: () => boolean;
    withRunLock: <T>(work: () => Promise<T>) => Promise<T>;
    logger?: Logger;
  },
) {
  let job: BondbotUpdateJob = initialBondbotJob();
  let lastDurationSeconds: number | null = null;
  const lastRunPath = path.join(deps.config.deployDir, LAST_RUN_FILE);

  async function readLastDuration(): Promise<number | null> {
    const text = await readOptionalText(lastRunPath);
    const seconds = Number(/"durationSeconds":\s*(\d+)/.exec(text ?? "")?.[1]);
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  }

  function withEta(current: BondbotUpdateJob): BondbotUpdateJob {
    if (!current.running || !current.startedAt || !lastDurationSeconds) return current;
    const left = lastDurationSeconds - (Date.now() - Date.parse(current.startedAt)) / 1000;
    // Past the last run's length there is nothing honest to say.
    return left > 0 ? { ...current, etaSeconds: Math.round(left) } : current;
  }

  /** Places a command's own progress inside its share of the whole update. */
  function liveProgress(from: number, to: number) {
    return ({ fraction, detail, downloadedBytes, bytesPerSecond }: StepProgress) => {
      job = {
        ...job,
        progress: Math.max(job.progress, Math.round(from + (to - from) * fraction)),
        detail: detail?.slice(0, 300) ?? null,
        downloadedBytes,
        bytesPerSecond,
        lastOutputAt: new Date().toISOString(),
      };
    };
  }

  app.get("/bondbot/status", (c) => c.json(withEta(job)));

  app.post("/bondbot/apply", async (c) => {
    // The body is read before the checks: a wait between them and the claim below would let two
    // requests both start an update.
    let expectedVersion: string | null = null;
    try {
      const body = (await c.req.json()) as { expectedVersion?: string } | null;
      if (typeof body?.expectedVersion === "string" && body.expectedVersion.trim()) {
        expectedVersion = body.expectedVersion.trim();
      }
    } catch {
      // Optional JSON body.
    }

    if (job.running) return c.json(job, 202);
    if (deps.isUpdateLocked()) {
      return c.json({ error: "Another update is already in progress." }, 409);
    }

    await startBondbotJob(expectedVersion);
    return c.json(withEta(job), 202);
  });

  async function startBondbotJob(expectedVersion: string | null) {
    job = {
      jobId: randomUUID(),
      running: true,
      phase: "checking",
      progress: 8,
      message: "Preparing update workspace...",
      targetUiVersion: expectedVersion,
      targetApiVersion: null,
      targetCommit: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
      restartRequired: false,
      logTail: null,
    };

    lastDurationSeconds = await readLastDuration();
    void runBondbotApply();
  }

  /**
   * Checks GitHub for a newer BondBot release and automatically starts a background build + rollout
   * when one is found, so updates happen even if the user never clicks "Update now".
   */
  async function checkAndApplyBondbotUpdate(options?: {
    fetchImpl?: typeof fetch;
    apiHealthUrl?: string;
  }): Promise<BondbotAutoCheckResult> {
    if (job.running || deps.isUpdateLocked()) {
      return { started: false, targetVersion: null, reason: "busy" };
    }
    const fetchImpl = options?.fetchImpl ?? fetch;
    const sourceDir = path.join(deps.config.deployDir, SOURCE_DIR_NAME);
    const localVersions = await readCheckoutVersions(sourceDir);
    const currentUiVersion = localVersions.uiVersion;
    let currentApiVersion = localVersions.apiVersion;

    if (currentUiVersion === null && currentApiVersion === null) {
      const healthUrl =
        options?.apiHealthUrl ??
        process.env.BONDBOT_API_HEALTH_URL?.trim() ??
        "http://api:3100/health";
      currentApiVersion = await probeRunningApiVersion(fetchImpl, healthUrl);
    }

    if (currentUiVersion === null && currentApiVersion === null) {
      return { started: false, targetVersion: null, reason: "unknown-current-version" };
    }

    const rawBase = `https://raw.githubusercontent.com/${BONDBOT_GITHUB_OWNER}/${BONDBOT_GITHUB_REPO}/${BONDBOT_GITHUB_BRANCH}`;
    const [webRes, contractsRes] = await Promise.all([
      fetchImpl(`${rawBase}/apps/web/src/lib/bondbot-version.ts`, {
        cache: "no-store",
        signal: AbortSignal.timeout(GITHUB_CHECK_TIMEOUT_MS),
      }),
      fetchImpl(`${rawBase}/packages/contracts/src/bondbot-version.ts`, {
        cache: "no-store",
        signal: AbortSignal.timeout(GITHUB_CHECK_TIMEOUT_MS),
      }),
    ]);

    if (!webRes.ok && !contractsRes.ok) {
      return { started: false, targetVersion: null, reason: "github-unreachable" };
    }

    const [webText, contractsText] = await Promise.all([
      webRes.ok ? webRes.text() : Promise.resolve(""),
      contractsRes.ok ? contractsRes.text() : Promise.resolve(""),
    ]);

    const latestUiVersion = webText ? parseBondbotVersionFile(webText) : null;
    const latestApiVersion = contractsText ? parseBondbotVersionFile(contractsText) : null;

    const newer = isBondbotVersionNewer({
      currentUiVersion: currentUiVersion ?? latestUiVersion ?? "0.0.0",
      currentApiVersion: currentApiVersion ?? latestApiVersion ?? "0.0.0",
      latestUiVersion: currentUiVersion !== null ? latestUiVersion : null,
      latestApiVersion: currentApiVersion !== null ? latestApiVersion : null,
    });

    if (!newer) {
      return { started: false, targetVersion: null, reason: "up-to-date" };
    }

    if (job.running || deps.isUpdateLocked()) {
      return { started: false, targetVersion: null, reason: "busy" };
    }

    const targetVersion = latestUiVersion ?? latestApiVersion;
    deps.logger?.info("detected newer BondBot release on GitHub; starting background update", {
      "bondbot.target_version": targetVersion,
    });
    await startBondbotJob(targetVersion);
    return { started: true, targetVersion, reason: "update-available" };
  }

  async function runBondbotApply() {
    try {
      await deps.withRunLock(async () => {
        const sourceDir = path.join(deps.config.deployDir, SOURCE_DIR_NAME);
        const beforeVersions = await readCheckoutVersions(sourceDir);
        const beforeHead = (await pathExists(path.join(sourceDir, ".git")))
          ? await readHeadSha(sourceDir)
          : null;
        if (beforeVersions.uiVersion === null && beforeVersions.apiVersion === null) {
          beforeVersions.apiVersion = await probeRunningApiVersion(
            fetch,
            process.env.BONDBOT_API_HEALTH_URL?.trim() ?? "http://api:3100/health",
          );
        }

        await syncSourceCheckout(sourceDir);

        const [shortSha, targetVersions] = await Promise.all([
          readHeadSha(sourceDir),
          readCheckoutVersions(sourceDir),
        ]);
        const targetUiVersion = targetVersions.uiVersion ?? job.targetUiVersion;
        const targetApiVersion = targetVersions.apiVersion;

        const downgradeError = describeDowngrade(beforeVersions, {
          uiVersion: targetUiVersion,
          apiVersion: targetApiVersion,
        });
        if (downgradeError) {
          if (beforeHead) {
            await bestEffort(
              "restore pre-downgrade checkout",
              deps.run("git", ["reset", "--hard", beforeHead], {
                cwd: sourceDir,
                timeoutMs: 30_000,
              }),
            );
          }
          throw new UpdateFailure(downgradeError, "");
        }

        job = {
          ...job,
          targetCommit: shortSha,
          targetUiVersion,
          targetApiVersion,
        };

        const envText = await deps.readEnvFile();
        const tagState = readTagState(envText);
        const imageRepo = readEnvAssignment(envText, "RAKAZO_IMAGE") ?? deps.config.image;
        const imageRef = `${imageRepo}:${tagState.currentTag}`;
        const backupRef = `${imageRepo}:pre-bondbot-update`;

        job = {
          ...job,
          phase: "building",
          progress: 20,
          detail: null,
          downloadedBytes: undefined,
          bytesPerSecond: undefined,
          message: targetUiVersion
            ? `Building BondBot v${targetUiVersion}...`
            : "Building BondBot image...",
        };

        // Preserve the running image tag for manual rollback if build succeeds and something breaks later.
        const backup = await bestEffort(
          "tag previous BondBot image",
          deps.run("docker", ["tag", imageRef, backupRef], {
            cwd: deps.config.deployDir,
            timeoutMs: 30_000,
          }),
        );

        const versionSuffix = targetUiVersion
          ? `-v${targetUiVersion.replace(/[^0-9A-Za-z]/g, "")}`
          : "";
        const gitShaArg = `${shortSha ?? "unknown"}${versionSuffix}`;
        const buildResult = await deps.run(
          "docker",
          [
            "build",
            "--progress=plain",
            "-f",
            "infra/compose/Dockerfile",
            "--build-arg",
            `GIT_SHA=${gitShaArg}`,
            "-t",
            imageRef,
            ".",
          ],
          {
            cwd: sourceDir,
            timeoutMs: BUILD_TIMEOUT_MS,
            onOutput: buildProgressReader(liveProgress(20, 88)),
          },
        );
        if (!buildResult.ok) {
          throw new UpdateFailure("Docker build failed.", buildResult.output);
        }

        job = {
          ...job,
          phase: "migrating",
          progress: 90,
          detail: null,
          bytesPerSecond: undefined,
          message: "Running database migrations...",
        };

        const composeEnv = { COMPOSE_PROJECT_NAME: deps.config.projectName };
        const migrateArgs = [
          "compose",
          "--project-directory",
          deps.config.deployDir,
          "-p",
          deps.config.projectName,
          "--env-file",
          deps.config.envFile,
          ...deps.composeTarget.composeFiles.flatMap((file) => ["--file", file]),
          "run",
          "--rm",
          "--no-deps",
          "--pull",
          "never",
          "migrate",
        ];
        const migrateResult = await deps.run("docker", migrateArgs, {
          cwd: deps.config.deployDir,
          timeoutMs: MIGRATE_TIMEOUT_MS,
          env: composeEnv,
        });
        if (!migrateResult.ok) {
          // Nothing was restarted, so the tag goes back to the image still running. A restart then
          // keeps the working build, and the next attempt backs that build up, not the failed one.
          if (backup?.ok) {
            await bestEffort(
              "restore previous BondBot image tag",
              deps.run("docker", ["tag", backupRef, imageRef], {
                cwd: deps.config.deployDir,
                timeoutMs: 30_000,
              }),
            );
          }
          throw new UpdateFailure("Database migration failed.", migrateResult.output);
        }

        job = {
          ...job,
          phase: "restarting",
          progress: 94,
          message: "Restarting BondBot services...",
        };

        const upInvocation = composeUpArgv(
          {
            ...deps.composeTarget,
            services: appServicesToRecreate(deps.config.updateServices),
          },
          { build: false },
        );
        const upArgs = [
          upInvocation.args[0]!,
          "--project-directory",
          deps.config.deployDir,
          ...upInvocation.args.slice(1),
        ];
        const upResult = await deps.run(upInvocation.command, upArgs, {
          cwd: deps.config.deployDir,
          timeoutMs: RECREATE_TIMEOUT_MS,
          env: composeEnv,
        });
        if (!upResult.ok) {
          throw new UpdateFailure("Service recreate failed.", upResult.output);
        }

        job = {
          ...job,
          running: false,
          phase: "succeeded",
          progress: 100,
          message: targetUiVersion ? `Updated to BondBot v${targetUiVersion}.` : "Update complete.",
          finishedAt: new Date().toISOString(),
          logTail: outputTail(upResult.output),
        };
        const durationSeconds = Math.max(
          1,
          Math.round((Date.now() - Date.parse(job.startedAt!)) / 1000),
        );
        await bestEffort(
          "remember how long the BondBot update took",
          writeFile(lastRunPath, JSON.stringify({ durationSeconds })),
        );
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const logTail = error instanceof UpdateFailure ? error.logTail : null;
      deps.logger?.error("bondbot self-update failed", { error: message });
      job = {
        ...job,
        running: false,
        phase: "failed",
        message: "Update failed.",
        error: message,
        logTail,
        finishedAt: new Date().toISOString(),
      };
    }
  }

  async function syncSourceCheckout(sourceDir: string) {
    job = {
      ...job,
      phase: "downloading",
      progress: 5,
      message: "Downloading latest BondBot code from GitHub...",
    };
    const onOutput = gitProgressReader(liveProgress(5, 20));

    const hasRepo = await pathExists(path.join(sourceDir, ".git"));
    if (!hasRepo) {
      await mkdir(sourceDir, { recursive: true });
      const clone = await deps.run(
        "git",
        [
          "clone",
          "--progress",
          "--depth",
          "1",
          "--branch",
          BONDBOT_GITHUB_BRANCH,
          "--single-branch",
          BONDBOT_GIT_URL,
          sourceDir,
        ],
        { cwd: deps.config.deployDir, timeoutMs: CLONE_TIMEOUT_MS, onOutput },
      );
      if (!clone.ok) {
        throw new UpdateFailure("Could not clone BondBot from GitHub.", clone.output);
      }
      return;
    }

    const fetch = await deps.run(
      "git",
      ["fetch", "--progress", "--depth", "1", BONDBOT_GIT_URL, BONDBOT_GITHUB_BRANCH],
      { cwd: sourceDir, timeoutMs: CLONE_TIMEOUT_MS, onOutput },
    );
    if (!fetch.ok) {
      throw new UpdateFailure("Could not fetch latest changes from GitHub.", fetch.output);
    }

    const reset = await deps.run("git", ["reset", "--hard", "FETCH_HEAD"], {
      cwd: sourceDir,
      timeoutMs: 60_000,
    });
    if (!reset.ok) {
      throw new UpdateFailure("Could not update local build checkout.", reset.output);
    }
  }

  async function readHeadSha(sourceDir: string): Promise<string | null> {
    const rev = await deps.run("git", ["rev-parse", "--short=10", "HEAD"], {
      cwd: sourceDir,
      timeoutMs: 10_000,
    });
    return rev.ok ? rev.stdout.trim() || null : null;
  }

  async function readCheckoutVersions(sourceDir: string): Promise<{
    uiVersion: string | null;
    apiVersion: string | null;
  }> {
    const [webSrc, apiSrc] = await Promise.all([
      readOptionalText(path.join(sourceDir, "apps/web/src/lib/bondbot-version.ts")),
      readOptionalText(path.join(sourceDir, "packages/contracts/src/bondbot-version.ts")),
    ]);
    return {
      uiVersion: webSrc ? parseBondbotVersionFile(webSrc) : null,
      apiVersion: apiSrc ? parseBondbotVersionFile(apiSrc) : null,
    };
  }

  async function probeRunningApiVersion(
    fetchImpl: typeof fetch,
    healthUrl: string,
  ): Promise<string | null> {
    const healthRes = await bestEffort(
      "probe running api version",
      fetchImpl(healthUrl, { cache: "no-store", signal: AbortSignal.timeout(5_000) }),
    );
    if (!healthRes?.ok) return null;
    const healthBody =
      (await bestEffort(
        "parse api health json",
        healthRes.json() as Promise<{ version?: unknown }>,
      )) ?? null;
    if (typeof healthBody?.version !== "string") return null;
    return parseBondbotVersionFile(`BONDBOT_API_VERSION = "${healthBody.version}"`) ?? null;
  }

  return { checkAndApplyBondbotUpdate };
}

function describeDowngrade(
  before: { uiVersion: string | null; apiVersion: string | null },
  target: { uiVersion: string | null; apiVersion: string | null },
): string | null {
  if (
    before.uiVersion &&
    target.uiVersion &&
    compareBondbotSemver(target.uiVersion, before.uiVersion) < 0
  ) {
    return `Refusing to downgrade BondBot UI from v${before.uiVersion} to v${target.uiVersion}.`;
  }
  if (
    before.apiVersion &&
    target.apiVersion &&
    compareBondbotSemver(target.apiVersion, before.apiVersion) < 0
  ) {
    return `Refusing to downgrade BondBot API from v${before.apiVersion} to v${target.apiVersion}.`;
  }
  return null;
}

class UpdateFailure extends Error {
  readonly logTail: string | null;
  constructor(message: string, output: string) {
    super(message);
    this.name = "UpdateFailure";
    this.logTail = outputTail(output);
  }
}

/** The end of a command's output, short enough for the job's logTail (4,000 at most). */
function outputTail(output: string): string | null {
  const trimmed = output.trim();
  return trimmed.length > 3500 ? trimmed.slice(-3500) : trimmed || null;
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function readOptionalText(target: string): Promise<string | null> {
  try {
    return await readFile(target, "utf8");
  } catch {
    return null;
  }
}
