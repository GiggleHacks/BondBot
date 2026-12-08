import { formatStampTime } from "@rakazo/core";

type StampMessage = { createdAt?: string };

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
  const at = message.createdAt;
  const text = at ? formatStampTime(at, locale) : "";
  return at && text ? { text, full: fullStampLabel(at, locale) } : null;
}
