import type { AgentRunFinishCheck } from "@rakazo/adapter-kit";
import type { ReplyMode } from "@rakazo/contracts";
import type { FinishCheckVerdict } from "./finish-check.prompt.js";

export const FINISH_CHECK_DEFAULT_MAX_CONTINUATIONS = 3;
export const FINISH_CHECK_DEFAULT_TIMEOUT_MS = 20_000;
const MAX_CONTINUATIONS_LIMIT = 10;
const TIMEOUT_MS_RANGE = [1_000, 120_000] as const;

/** Triggers where a person asked for the work in a chat and waits on the result. */
const FINISH_CHECK_TRIGGERS = new Set(["user", "messaging", "resume", "skill"]);

function boundedInt(value: string | undefined, fallback: number, min: number, max: number) {
  const raw = value?.trim();
  if (!raw || !/^\d+$/.test(raw)) return fallback;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

/**
 * The deployment's finish-check settings, or undefined when `RAKAZO_FINISH_CHECK` is false, 0 or
 * off. A malformed number falls back to its default instead of failing runs.
 */
export function finishCheckSettings(
  env: NodeJS.ProcessEnv = process.env,
): Omit<AgentRunFinishCheck, "request"> | undefined {
  const flag = env.RAKAZO_FINISH_CHECK?.trim().toLowerCase();
  if (flag === "false" || flag === "0" || flag === "off") return undefined;
  return {
    maxContinuations: boundedInt(
      env.RAKAZO_FINISH_CHECK_MAX_CONTINUATIONS,
      FINISH_CHECK_DEFAULT_MAX_CONTINUATIONS,
      1,
      MAX_CONTINUATIONS_LIMIT,
    ),
    timeoutMs: boundedInt(
      env.RAKAZO_FINISH_CHECK_TIMEOUT_MS,
      FINISH_CHECK_DEFAULT_TIMEOUT_MS,
      ...TIMEOUT_MS_RANGE,
    ),
  };
}

/**
 * Whether a run checks its last answer and continues an unfinished request. Only runs a person
 * started in a chat: never routines, reactions, webhooks, tickets, bot-to-bot or background work,
 * a group message that may need no reply, a run allowed to stay silent, a voice call, a scripted
 * run, or messages mode, where a continued turn would hide the answer the person already got.
 */
export function runChecksFinish(
  trigger: string,
  replyMode: ReplyMode,
  options: {
    allowSilentEmpty?: boolean;
    groupReplyOptional?: boolean;
    voiceCall?: boolean;
    scripted?: boolean;
  },
): boolean {
  return (
    FINISH_CHECK_TRIGGERS.has(trigger) &&
    replyMode === "chat" &&
    !options.allowSilentEmpty &&
    !options.groupReplyOptional &&
    !options.voiceCall &&
    !options.scripted
  );
}

const VERDICTS = new Set<FinishCheckVerdict>(["done", "continue", "user", "blocked", "waiting"]);

function tryParseVerdictJson(
  candidate: string,
): { verdict: FinishCheckVerdict; missing?: string } | null {
  let value: unknown;
  try {
    value = JSON.parse(candidate);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const { verdict, missing } = value as { verdict?: unknown; missing?: unknown };
  if (typeof verdict !== "string" || !VERDICTS.has(verdict as FinishCheckVerdict)) return null;
  const gap = typeof missing === "string" ? missing.trim() : "";
  // A "continue" with nothing to do gives the agent nothing to act on.
  if (verdict === "continue" && !gap) return null;
  return { verdict: verdict as FinishCheckVerdict, ...(gap ? { missing: gap.slice(0, 600) } : {}) };
}

/** Collects balanced `{...}` spans in `text` while respecting quoted JSON strings. */
function balancedBraceSpans(text: string): string[] {
  const spans: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      if (depth > 0) inString = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === "}" && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        spans.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return spans;
}

/** The checker's JSON answer, or null when it gave none that can be used. */
export function parseFinishCheckVerdict(
  text: string,
): { verdict: FinishCheckVerdict; missing?: string } | null {
  const trimmed = text.trim();
  const direct = tryParseVerdictJson(trimmed);
  if (direct) return direct;

  const fenced = [...trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (let i = fenced.length - 1; i >= 0; i -= 1) {
    const parsed = tryParseVerdictJson(fenced[i]![1]!.trim());
    if (parsed) return parsed;
  }

  const spans = balancedBraceSpans(trimmed);
  for (let i = spans.length - 1; i >= 0; i -= 1) {
    const parsed = tryParseVerdictJson(spans[i]!);
    if (parsed) return parsed;
  }

  return null;
}
