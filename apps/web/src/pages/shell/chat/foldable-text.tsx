import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { useState } from "react";
import { bondbotFeatures } from "../../../lib/preferences/bondbot-features";

// Past either of these, eight lines always hide something, however wide the bubble is.
const FOLD_PAST_LINES = 12;
const FOLD_PAST_CHARS = 1600;

/** A long sent message shows its first lines until asked for the rest. */
export function FoldableText({ text, children }: { text: string; children: ReactNode }) {
  const { t } = useLingui();
  const enabled = bondbotFeatures.foldLongMessages.use();
  const [open, setOpen] = useState(false);
  if (!enabled || (text.length <= FOLD_PAST_CHARS && text.split("\n").length <= FOLD_PAST_LINES)) {
    return children;
  }
  return (
    <>
      {/* Find opens every fold: a match must not sit in a hidden line. */}
      <div className={open ? undefined : "line-clamp-8 [[data-finding]_&]:line-clamp-none"}>
        {children}
      </div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        className="mt-1.5 block select-none text-body-sm font-semibold underline underline-offset-4 [[data-finding]_&]:hidden"
      >
        {open ? t`Show less` : t`Show more`}
      </button>
    </>
  );
}
