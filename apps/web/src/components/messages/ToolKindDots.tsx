import { useLingui } from "@lingui/react/macro";
import type { ThreadMessage } from "@rakazo/contracts";
import type { ToolKind } from "../../lib/chat/tool-kind";
import { toolKind } from "../../lib/chat/tool-kind";
import { chatPalettePreference, isSpectrumPalette } from "../../lib/preferences/chat-style-prefs";

type ToolStep = Extract<ThreadMessage["blocks"][number], { kind: "steps" }>["steps"][number];

/** Spectrum only: a folded tool run still shows which kinds of tools it used. */
export function ToolKindDots({ steps }: { steps: readonly ToolStep[] }) {
  return isSpectrumPalette(chatPalettePreference.use()) ? <Dots steps={steps} /> : null;
}

function Dots({ steps }: { steps: readonly ToolStep[] }) {
  const { t } = useLingui();
  const names: Record<ToolKind | "failed", string> = {
    shell: t`Terminal`,
    web: t`Web`,
    computer: t`Computer`,
    files: t`Files`,
    memory: t`Memory`,
    other: t`Other tools`,
    failed: t`Failed`,
  };
  const kinds: (ToolKind | "failed")[] = [...new Set(steps.map((step) => toolKind(step.label)))];
  if (steps.some((step) => step.outcomes?.failed)) kinds.push("failed");
  return (
    <span className="flex items-center gap-1" data-tool-dots>
      {kinds.map((kind) => (
        <span key={kind} data-tool-dot={kind} role="img" aria-label={names[kind]} />
      ))}
    </span>
  );
}
