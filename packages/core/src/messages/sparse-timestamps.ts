import type { MessageBlock } from "@rakazo/contracts";

/** A single call at least this long gets its own clock in expanded tool activity. */
export const SPARSE_STAMP_CALL_THRESHOLD_MS = 180_000;
/** A tools-free reply this long after the previous visible item gets a visible time. */
const SPARSE_STAMP_REPLY_GAP_MS = 180_000;

export type ToolActivityTiming = {
  status: "running" | "succeeded" | "failed" | "stopped";
  startedAt?: string | null;
  finishedAt?: string | null;
};
type ToolActivityStamp = { at: string; kind: "started" | "finished" | "stopped" };

function epoch(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/** The parent header's clock: start while running, end once terminal; none when unrecorded. */
export function toolActivityStamp(g: ToolActivityTiming): ToolActivityStamp | null {
  if (g.status === "running")
    return epoch(g.startedAt) === null ? null : { at: g.startedAt!, kind: "started" };
  if (epoch(g.finishedAt) === null) return null;
  return { at: g.finishedAt!, kind: g.status === "stopped" ? "stopped" : "finished" };
}

/**
 * One call's clock, judged by its own duration only (never a repeat group's total): its finish
 * once terminal, or its start while still running past the threshold.
 */
export function toolCallStamp(
  c: { startedAt?: string | null; finishedAt?: string | null },
  now: number = Date.now(),
): string | null {
  const started = epoch(c.startedAt);
  if (started === null) return null;
  const finished = epoch(c.finishedAt);
  const duration = (finished ?? now) - started;
  if (duration < SPARSE_STAMP_CALL_THRESHOLD_MS) return null;
  return finished === null ? c.startedAt! : c.finishedAt!;
}

function localMinute(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()} ${date.getHours()}:${date.getMinutes()}`;
}

/** The reply's visible time, when no nearby stamp already shows its minute. */
export function replyStamp(
  r: { publishedAt?: string | null },
  prev: { toolFinishedAt?: string | null; previousItemAt?: string | null },
): string | null {
  const published = epoch(r.publishedAt);
  if (published === null) return null;
  const toolFinished = epoch(prev.toolFinishedAt);
  if (toolFinished !== null)
    return localMinute(published) === localMinute(toolFinished) ? null : r.publishedAt!;
  const previous = epoch(prev.previousItemAt);
  if (previous === null) return null;
  return published - previous >= SPARSE_STAMP_REPLY_GAP_MS ? r.publishedAt! : null;
}

/** Short wall-clock time in the viewer's locale and hour cycle, e.g. "3:42 PM". */
export function formatStampTime(iso: string, locale?: string, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone }).format(
      date,
    );
  } catch {
    // Hermes builds and unsupported locales or zones must never break a transcript.
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
}

/**
 * A tool-activity group's own lifecycle from its calls' recorded times: the first call's start,
 * and the last end once every call has one. Either is absent when a call lacks it (older replies).
 */
export function toolActivityTimes(
  steps: readonly { callTimes?: readonly { startedAt?: string; finishedAt?: string }[] }[],
): { startedAt: string | null; finishedAt: string | null } {
  const calls = steps.flatMap((step) => step.callTimes ?? [{}]);
  const startedAt = calls[0]?.startedAt ?? null;
  let finishedAt: string | null = null;
  for (const call of calls) {
    const end = epoch(call.finishedAt);
    if (end === null) return { startedAt, finishedAt: null };
    if (finishedAt === null || end > Date.parse(finishedAt)) finishedAt = call.finishedAt!;
  }
  return { startedAt, finishedAt };
}

type StepsBlock = Extract<MessageBlock, { kind: "steps" }>;

/** A steps block's header lifecycle: running while live, else its worst outcome, timed by its calls. */
export function stepsBlockTiming(block: StepsBlock, live: boolean): ToolActivityTiming {
  return {
    status: live ? "running" : stepsOutcome(block.steps),
    ...toolActivityTimes(block.steps),
  };
}

function stepsOutcome(
  steps: StepsBlock["steps"],
): Exclude<ToolActivityTiming["status"], "running"> {
  if (steps.some((step) => step.outcomes?.stopped)) return "stopped";
  if (steps.some((step) => step.outcomes?.failed)) return "failed";
  return "succeeded";
}

/** When the message's tool activity last finished, the reply's anchor; null when unrecorded. */
function lastToolFinishedAt(blocks: readonly MessageBlock[]): string | null {
  let last: string | null = null;
  for (const block of blocks) {
    if (block.kind === "steps") last = toolActivityTimes(block.steps).finishedAt ?? last;
  }
  return last;
}

/**
 * A finished bot reply's visible time. `createdAt` is the publish time (the finalize transaction),
 * so a time separator directly above already shows it. A streaming `progress:` message has none yet.
 */
export function visibleReplyStamp(
  message: { id: string; role: string; createdAt?: string; blocks: readonly MessageBlock[] },
  context: { previousAt?: string; separated?: boolean },
): string | null {
  if (context.separated || message.role !== "bot" || message.id.startsWith("progress:"))
    return null;
  if (!message.blocks.some((block) => block.kind === "text")) return null;
  return replyStamp(
    { publishedAt: message.createdAt },
    { toolFinishedAt: lastToolFinishedAt(message.blocks), previousItemAt: context.previousAt },
  );
}

export function previousMessageTimes(messages: readonly { id: string; createdAt?: string }[]) {
  const times = new Map<string, string>();
  let previous: string | undefined;
  for (const message of messages) {
    if (previous) times.set(message.id, previous);
    if (message.createdAt) previous = message.createdAt;
  }
  return times;
}
