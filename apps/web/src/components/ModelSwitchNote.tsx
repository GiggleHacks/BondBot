// Local addition (BondBot, 2026-11-21): the small centred note in the chat where the bot's model was switched.

import type { ThinkingLevel } from "@rakazo/contracts";
import { thinkingLevelLabel } from "@rakazo/i18n/thinking-level";
import { shortModelLabel } from "../lib/model-label";
import { ModelBrandIcon, modelBrandColor, modelBrandKey } from "./ModelBrandIcon";

export function ModelSwitchNote({
  provider,
  modelId,
  thinkingLevel,
  createdAt,
}: {
  provider: string;
  modelId: string;
  thinkingLevel?: ThinkingLevel | null;
  createdAt?: string;
}) {
  const color = modelBrandColor(provider, modelId) ?? "currentColor";
  const time = createdAt
    ? new Date(createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : "";
  return (
    <div
      data-testid="model-switch-note"
      title={time ? `Switched at ${time}` : undefined}
      className="flex w-full justify-center py-0.5"
    >
      <span
        // off-scale: a quiet divider between messages.
        className="inline-flex max-w-[92%] items-center gap-1 rounded-full border px-2 text-[10.5px] leading-4 text-muted-foreground"
        style={{ borderColor: `color-mix(in srgb, ${color} 45%, transparent)` }}
      >
        {modelBrandKey(provider, modelId) ? (
          <ModelBrandIcon modelProvider={provider} modelId={modelId} className="size-3" />
        ) : null}
        <span className="truncate">{`Switched to ${shortModelLabel(modelId)}`}</span>
        {thinkingLevel ? (
          <span className="shrink-0 opacity-70">{thinkingLevelLabel(thinkingLevel)}</span>
        ) : null}
      </span>
    </div>
  );
}
