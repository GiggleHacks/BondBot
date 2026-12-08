import type { MessageBlock } from "@rakazo/contracts";
import { formatStampTime, replyStamp } from "@rakazo/core";

type Timed = { startedAt?: string | null; finishedAt?: string | null };
type StampMessage = { role: string; createdAt?: string; blocks: readonly MessageBlock[] };

/** When the reply was posted; older records lack it, and then no reply clock shows. */
export function messagePublishedAt(message: StampMessage): string | undefined {
  return (message as StampMessage & { publishedAt?: string | null }).publishedAt ?? undefined;
}

function lastToolFinishedAt(blocks: readonly MessageBlock[]): string | undefined {
  let last: string | undefined;
  for (const block of blocks) {
    if (block.kind === "steps") last = (block as typeof block & Timed).finishedAt ?? last;
  }
  return last;
}

/** A reply's own clock: only when it lands apart from its tool anchor or after a pause. */
export function visibleReplyStamp(
  message: StampMessage,
  previousAt: string | undefined,
  separated: boolean,
): string | null {
  if (message.role !== "bot" || !message.blocks.some((block) => block.kind === "text")) return null;
  const at = replyStamp(
    { publishedAt: messagePublishedAt(message) },
    { toolFinishedAt: lastToolFinishedAt(message.blocks), previousItemAt: previousAt },
  );
  if (!at) return null;
  const minute = (iso: string) => Math.floor(new Date(iso).getTime() / 60_000);
  return separated && message.createdAt && minute(at) === minute(message.createdAt) ? null : at;
}

/** The full date, time and zone, for accessibility labels. */
export function fullStampLabel(at: string, locale: string): string {
  const date = new Date(at);
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "full", timeStyle: "long" }).format(date);
  } catch {
    // Hermes builds without full Intl data still show the short time.
    return formatStampTime(at, locale) || date.toISOString();
  }
}

/** The exact send time shown in the long-press menu, since touch has no hover. */
export function messageExactTime(
  message: StampMessage,
  locale: string,
): { text: string; full: string } | null {
  const at = messagePublishedAt(message) ?? message.createdAt;
  const text = at ? formatStampTime(at, locale) : "";
  return at && text ? { text, full: fullStampLabel(at, locale) } : null;
}
