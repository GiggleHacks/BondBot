import { randomUUID } from "node:crypto";
import type {
  AdapterContext,
  AgentHomeStore,
  ArtifactStore,
  JobPublisher,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import {
  provisionComputer,
  resolveBotWorkspaceCwd,
  resolveBotWorkspacePath,
  scheduleComputerSleep,
  wakeableComputerRef,
  wakeRun,
} from "@rakazo/adapters";
import type {
  Actor,
  CompiledSkill,
  CreateCompiledSkillInput,
  MessageBlock,
  RunCompiledSkillResult,
} from "@rakazo/contracts";
import { CompiledSkillSchema } from "@rakazo/contracts";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { parseComputerMode } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { createOwnedArtifact } from "../content/artifacts.js";

const SKILLS_DIR = ".rakazo/compiled-skills";
const MANIFEST_REL_PATH = `${SKILLS_DIR}/manifest.json`;
const MAX_SCRIPT_OUTPUT_CHARS = 16_000;
const DEFAULT_SKILL_TIMEOUT_MS = 120_000;

export interface FleetSkillsDeps {
  prisma: PrismaClient;
  sandbox: SandboxProvider;
  home: AgentHomeStore;
  artifacts: ArtifactStore;
  events: ThreadEvents;
  jobs: JobPublisher;
}

interface BotWithComputerAndThread {
  id: string;
  spaceId: string;
  name: string;
  thread: { id: string } | null;
  computer: {
    id: string;
    scope: string;
    homeKey: string;
    kind: string;
    state: string;
    providerRef: string | null;
  } | null;
}

function skillExtension(language: CompiledSkill["language"]): string {
  if (language === "python") return "py";
  if (language === "typescript") return "mts";
  return "mjs";
}

function adapterContext(actor: Actor, botId: string, op: string): AdapterContext {
  const id = `fleet.skill.${op}:${botId}:${randomUUID()}`;
  return {
    operationId: id,
    traceId: id,
    spaceId: actor.spaceId,
    userId: actor.userId,
    botId,
    signal: new AbortController().signal,
  };
}

async function readTextFromBot(
  deps: FleetSkillsDeps,
  bot: BotWithComputerAndThread,
  actor: Actor,
  relPath: string,
): Promise<string | null> {
  if (!bot.computer) return null;
  const mode = parseComputerMode(bot.computer.scope);
  const storedPath = resolveBotWorkspacePath(mode, bot.id, relPath);
  const ctx = adapterContext(actor, bot.id, "read");
  if (bot.computer.state === "running" && bot.computer.providerRef) {
    try {
      const ref = await wakeableComputerRef(deps.prisma, bot.computer);
      const bytes = await deps.sandbox.readFile(ref, storedPath, ctx, {
        maxBytes: 2 * 1024 * 1024,
      });
      return new TextDecoder("utf-8").decode(bytes);
    } catch {
      // Fall back to agent home store if not yet synced to running container.
    }
  }
  try {
    return await deps.home.readFile(bot.computer.homeKey, storedPath, ctx, {
      maxBytes: 2 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

async function writeTextToBot(
  deps: FleetSkillsDeps,
  bot: BotWithComputerAndThread,
  actor: Actor,
  relPath: string,
  content: string,
): Promise<void> {
  if (!bot.computer) throw new Error("Bot has no computer");
  const mode = parseComputerMode(bot.computer.scope);
  const storedPath = resolveBotWorkspacePath(mode, bot.id, relPath);
  const ctx = adapterContext(actor, bot.id, "write");
  await deps.home.writeFile(bot.computer.homeKey, storedPath, content, ctx);
  if (bot.computer.state === "running" && bot.computer.providerRef) {
    try {
      const ref = await wakeableComputerRef(deps.prisma, bot.computer);
      await deps.sandbox.writeFile(
        ref,
        { path: storedPath, content: new TextEncoder().encode(content) },
        ctx,
      );
    } catch (error) {
      getLogger().warn("fleet.skill.sync_live_failed", {
        botId: bot.id,
        path: relPath,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export async function listCompiledSkills(
  deps: FleetSkillsDeps,
  bot: BotWithComputerAndThread,
  actor: Actor,
): Promise<CompiledSkill[]> {
  const raw = await readTextFromBot(deps, bot, actor, MANIFEST_REL_PATH);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const skills: CompiledSkill[] = [];
    for (const item of parsed) {
      const result = CompiledSkillSchema.safeParse(item);
      if (result.success) skills.push(result.data);
    }
    return skills;
  } catch {
    return [];
  }
}

async function saveManifest(
  deps: FleetSkillsDeps,
  bot: BotWithComputerAndThread,
  actor: Actor,
  skills: CompiledSkill[],
): Promise<void> {
  await writeTextToBot(deps, bot, actor, MANIFEST_REL_PATH, JSON.stringify(skills, null, 2));
}

const manifestLocks = new Map<string, Promise<unknown>>();

function withManifestLock<T>(botId: string, fn: () => Promise<T>): Promise<T> {
  const prev = manifestLocks.get(botId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  const tracked = next.finally(() => {
    if (manifestLocks.get(botId) === tracked) manifestLocks.delete(botId);
  });
  manifestLocks.set(botId, tracked);
  return next;
}

export async function saveCompiledSkill(
  deps: FleetSkillsDeps,
  bot: BotWithComputerAndThread,
  actor: Actor,
  input: CreateCompiledSkillInput,
): Promise<CompiledSkill> {
  return withManifestLock(bot.id, async () => {
    const existing = await listCompiledSkills(deps, bot, actor);
    const now = new Date().toISOString();
    const id = input.id ?? `skill_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const prev = existing.find((entry) => entry.id === id);
    const entrypoint = `${SKILLS_DIR}/${id}.${skillExtension(input.language)}`;
    const record: CompiledSkill = {
      id,
      botId: bot.id,
      name: input.name,
      description: input.description,
      language: input.language,
      entrypoint,
      script: input.script,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
      lastRunAt: prev?.lastRunAt ?? null,
      lastRunStatus: prev?.lastRunStatus ?? null,
      lastRunError: prev?.lastRunError ?? null,
      runCount: prev?.runCount ?? 0,
    };
    await writeTextToBot(deps, bot, actor, entrypoint, input.script);
    const next = prev
      ? existing.map((entry) => (entry.id === id ? record : entry))
      : [record, ...existing];
    await saveManifest(deps, bot, actor, next);
    return record;
  });
}

function commandArgvForSkill(
  language: CompiledSkill["language"],
  scriptPath: string,
  args: readonly string[],
): string[] {
  if (language === "python") return ["python3", scriptPath, ...args];
  if (language === "typescript") return ["node", "--experimental-strip-types", scriptPath, ...args];
  return ["node", scriptPath, ...args];
}

export async function runCompiledSkill(
  deps: FleetSkillsDeps,
  bot: BotWithComputerAndThread,
  actor: Actor,
  skillId: string,
  options: { args?: string[]; autoHeal?: boolean } = {},
): Promise<RunCompiledSkillResult> {
  if (!bot.computer) throw new Error("Bot has no computer");
  const skills = await listCompiledSkills(deps, bot, actor);
  const skill = skills.find((entry) => entry.id === skillId);
  if (!skill) throw new Error("Compiled skill not found");

  const ctx = adapterContext(actor, bot.id, "run");
  const mode = parseComputerMode(bot.computer.scope);
  // Always derive the script path from the validated skill id and language so a modified manifest
  // cannot redirect writes or execution outside the compiled-skills directory.
  const safeId = skill.id.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId || safeId !== skill.id) {
    throw new Error("Invalid compiled skill identifier");
  }
  const scriptRelPath = `${SKILLS_DIR}/${safeId}.${skillExtension(skill.language)}`;
  const storedScriptPath = resolveBotWorkspacePath(mode, bot.id, scriptRelPath);
  const cwd = resolveBotWorkspaceCwd(mode, bot.id, undefined);

  // Ensure the computer is booted and has the latest script materialized.
  const computerRef =
    bot.computer.state === "running" && bot.computer.providerRef
      ? await wakeableComputerRef(deps.prisma, bot.computer)
      : await provisionComputer(
          {
            prisma: deps.prisma,
            sandbox: deps.sandbox,
            home: deps.home,
            jobs: deps.jobs,
            events: deps.events,
          },
          bot.computer.id,
          ctx,
          "bot",
        );
  scheduleComputerSleep(deps.jobs, bot.computer.id);

  await deps.sandbox.writeFile(
    computerRef,
    { path: storedScriptPath, content: new TextEncoder().encode(skill.script) },
    ctx,
  );

  const startedAt = Date.now();
  let stdout = "";
  let stderr = "";
  let exitCode = 1;
  try {
    for await (const event of deps.sandbox.execute(
      computerRef,
      {
        argv: commandArgvForSkill(skill.language, scriptRelPath, options.args ?? []),
        cwd,
        timeoutMs: DEFAULT_SKILL_TIMEOUT_MS,
      },
      ctx,
    )) {
      if (event.type === "stdout") {
        const remaining = MAX_SCRIPT_OUTPUT_CHARS - stdout.length;
        if (remaining > 0) stdout += event.data.slice(0, remaining);
      } else if (event.type === "stderr") {
        const remaining = MAX_SCRIPT_OUTPUT_CHARS - stderr.length;
        if (remaining > 0) stderr += event.data.slice(0, remaining);
      } else if (event.type === "exit") {
        exitCode = event.code;
      }
    }
  } catch (error) {
    stderr = `${stderr}\n${error instanceof Error ? error.message : String(error)}`.trim();
    exitCode = 1;
  }

  const durationMs = Math.max(0, Date.now() - startedAt);
  const ok = exitCode === 0;
  let healingRunId: string | null = null;

  if (!ok && options.autoHeal !== false && bot.thread) {
    const blocks: MessageBlock[] = [];
    // Best-effort failure screenshot so the self-healing bot run can inspect broken selectors.
    try {
      const obs = await deps.sandbox.observe(computerRef, ctx);
      const artifact = await createOwnedArtifact(
        { prisma: deps.prisma, artifacts: deps.artifacts },
        actor,
        {
          botId: bot.id,
          name: `skill-failure-${skill.id}.png`,
          mimeType: obs.mimeType,
          contentBase64: Buffer.from(obs.image).toString("base64"),
        },
      );
      blocks.push({
        kind: "image",
        artifactId: artifact.id,
        name: artifact.name,
        mimeType: artifact.mimeType,
      });
    } catch {
      // Headless or display-off computer: proceed with trace alone.
    }

    const healingPrompt = [
      `Compiled skill "${skill.name}" (id: ${skill.id}) failed during $0-token deterministic execution (exit code ${exitCode}).`,
      `Script path: ${scriptRelPath}`,
      stderr ? `STDERR:\n\`\`\`\n${stderr.slice(-4_000)}\n\`\`\`` : null,
      stdout ? `STDOUT:\n\`\`\`\n${stdout.slice(-2_000)}\n\`\`\`` : null,
      "Inspect the failure trace (and attached screen capture if present), repair any broken selectors or steps in the script file, verify it runs cleanly, and update the compiled skill manifest.",
    ]
      .filter(Boolean)
      .join("\n\n");

    blocks.unshift({ kind: "text", text: healingPrompt });

    try {
      const sent = await deps.events.sendUserMessage({
        spaceId: actor.spaceId,
        threadId: bot.thread.id,
        botId: bot.id,
        userId: actor.userId,
        authorUserId: actor.userId,
        blocks,
        prompt: healingPrompt,
        trigger: "user",
        linkMessageToRun: true,
      });
      healingRunId = sent.runId;
      if (healingRunId) await wakeRun(deps.jobs, healingRunId);
    } catch (error) {
      getLogger().warn("fleet.skill.auto_heal_failed", {
        botId: bot.id,
        skillId: skill.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  await withManifestLock(bot.id, async () => {
    const now = new Date().toISOString();
    const latestSkills = await listCompiledSkills(deps, bot, actor).catch(() => skills);
    const currentSkill = latestSkills.find((entry) => entry.id === skill.id) ?? skill;
    const updated: CompiledSkill = {
      ...currentSkill,
      entrypoint: scriptRelPath,
      updatedAt: now,
      lastRunAt: now,
      lastRunStatus: ok ? "ok" : healingRunId ? "healing" : "failed",
      lastRunError: ok ? null : (stderr || stdout || `Exit code ${exitCode}`).slice(0, 1_000),
      runCount: currentSkill.runCount + 1,
    };
    await saveManifest(
      deps,
      bot,
      actor,
      latestSkills.some((entry) => entry.id === skill.id)
        ? latestSkills.map((entry) => (entry.id === skill.id ? updated : entry))
        : [...latestSkills, updated],
    );
  }).catch((error) => {
    getLogger().warn("fleet.skill.manifest_update_failed", {
      botId: bot.id,
      skillId: skill.id,
      error: error instanceof Error ? error.message : String(error),
    });
  });

  return {
    ok,
    skillId: skill.id,
    botId: bot.id,
    exitCode,
    stdout: stdout.slice(0, MAX_SCRIPT_OUTPUT_CHARS),
    stderr: stderr.slice(0, MAX_SCRIPT_OUTPUT_CHARS),
    durationMs,
    tokenCostUsd: 0,
    healingRunId,
  };
}
