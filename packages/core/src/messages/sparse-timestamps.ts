/** A single call at least this long gets its own clock in expanded tool activity. */
export const SPARSE_STAMP_CALL_THRESHOLD_MS = 180_000;
/** A tools-free reply this long after the previous visible item gets a visible time. */
export const SPARSE_STAMP_REPLY_GAP_MS = 180_000;

export type ToolActivityTiming = {
  status: "running" | "succeeded" | "failed" | "stopped";
  startedAt?: string | null;
  finishedAt?: string | null;
};
export type ToolActivityStamp = { at: string; kind: "started" | "finished" | "stopped" };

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
