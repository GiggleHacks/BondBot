import { i18n } from "@lingui/core";
import { formatStampTime } from "@rakazo/core";

/** The full date, time and zone, for labels and tooltips. */
export function fullStampLabel(at: string, locale: string): string {
  const date = new Date(at);
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "full", timeStyle: "long" }).format(date);
  } catch {
    return date.toString();
  }
}

export function stampClockText(at: string): string {
  return formatStampTime(at, i18n.locale || "en");
}

/** A muted wall-clock stamp; `label` says what happened then (e.g. "Finished at"). */
export function StampTime({
  at,
  label,
  className = "",
}: {
  at: string;
  label: string;
  className?: string;
}) {
  const locale = i18n.locale || "en";
  const text = stampClockText(at);
  if (!text) return null;
  const full = fullStampLabel(at, locale);
  return (
    <time
      dateTime={at}
      title={full}
      data-testid="sparse-stamp"
      className={`whitespace-nowrap font-normal text-muted-foreground tabular-nums ${className}`}
    >
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{`${label} ${full}`}</span>
    </time>
  );
}
