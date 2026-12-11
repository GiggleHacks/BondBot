import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useNow } from "@rakazo/chat-ui/hooks";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { ThreadMessage } from "@rakazo/contracts";
import type { ToolActivityTiming } from "@rakazo/core";
import {
  formatCompactDuration,
  stepsBlockTiming,
  toolActivityStamp,
  toolCallStamp,
} from "@rakazo/core";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@rakazo/ui-web/components/ui/collapsible";
import { ChevronRight } from "lucide-react";
import { Fragment } from "react";
import { toolStepCount } from "../../lib/chat/tool-activity-view";
import { toolKind } from "../../lib/chat/tool-kind";
import { StampTime, stampClockText } from "./StampTime";
import { ToolKindDots } from "./ToolKindDots";

type ToolStep = Extract<ThreadMessage["blocks"][number], { kind: "steps" }>["steps"][number];

/** While a run is live, only the most recent steps are listed so a long run does not push the chat down. */
export const LIVE_TOOL_STEP_WINDOW = 6;

/** How often a live list re-checks whether a running call has crossed the slow-call threshold. */
const LIVE_STAMP_TICK_MS = 15_000;

/** Clocks for this step's own slow calls; a repeat row never gets one for its combined time. */
function SlowCallStamps({
  step,
  now,
  headerClock,
}: {
  step: ToolStep;
  now: number;
  headerClock?: string;
}) {
  const { t } = useLingui();
  const calls = step.callTimes ?? [];
  const stamps = calls.flatMap((call, index) => {
    const at = toolCallStamp(call, now);
    if (!at) return [];
    const running = !call.finishedAt;
    const duration = formatCompactDuration(
      new Date(running ? now : (call.finishedAt as string)).getTime() -
        new Date(call.startedAt as string).getTime(),
    );
    return [{ index, at, running, duration }];
  });
  if (stamps.length === 0) return null;
  return (
    <div className="ms-5 space-y-0.5" data-testid="tool-call-stamps">
      {stamps.map(({ index, at, running, duration }) => (
        <div
          key={index}
          className="flex items-center gap-2 text-label leading-5 text-muted-foreground"
        >
          {step.count > 1 ? (
            <span>
              <Trans>Call {index + 1}</Trans>
            </span>
          ) : null}
          {duration ? <span>{duration}</span> : null}
          {headerClock && stampClockText(at) === headerClock ? null : (
            <StampTime at={at} label={running ? t`Started at` : t`Finished at`} />
          )}
        </div>
      ))}
    </div>
  );
}

export function ToolSteps({
  steps,
  currentIndex,
  limit,
  headerClock,
}: {
  steps: readonly ToolStep[];
  currentIndex?: number;
  headerClock?: string;
  /** Show only the last `limit` steps, with a count of the earlier ones above them. */
  limit?: number;
}) {
  const now = useNow(currentIndex !== undefined ? LIVE_STAMP_TICK_MS : null);
  const hidden = limit !== undefined && steps.length > limit ? steps.length - limit : 0;
  const shown = hidden > 0 ? steps.slice(hidden) : steps;
  return (
    <div className="space-y-0.5" data-testid="tool-rows">
      {hidden > 0 ? (
        <div className="text-label leading-5 text-muted-foreground" data-testid="tool-rows-hidden">
          <Plural value={hidden} one="+# earlier step" other="+# earlier steps" />
        </div>
      ) : null}
      {shown.map((step, offset) => {
        const index = hidden + offset;
        const isCurrent = index === currentIndex;
        return (
          <Fragment key={index}>
            {step.milestone ? (
              <div
                className="flex min-w-0 items-baseline gap-2 py-1 text-body-sm font-medium text-foreground"
                data-testid="run-progress-milestone"
              >
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 self-center rounded-full bg-muted-foreground"
                />
                <span dir="auto" className="min-w-0 break-words">
                  {step.milestone}
                </span>
              </div>
            ) : null}
            {step.note ? (
              <div className="py-1 text-body-sm text-foreground/75" data-testid="tool-step-note">
                <ChatMarkdown>{step.note}</ChatMarkdown>
              </div>
            ) : null}
            <div
              className="flex min-w-0 items-center gap-2 leading-5"
              data-tool-kind={toolKind(step.label)}
              data-tool-failed={step.outcomes?.failed ? true : undefined}
            >
              <span
                className={`text-label ${
                  isCurrent
                    ? "text-warning motion-safe:animate-[rkPulse_1.2s_ease-in-out_infinite]"
                    : "text-success"
                }`}
              >
                {isCurrent ? "◷" : "✓"}
              </span>
              <span
                className={`min-w-0 flex-1 truncate text-body-sm ${
                  isCurrent ? "text-foreground" : "text-muted-foreground"
                }`}
                title={step.label}
              >
                {step.label}
                {step.count > 1 ? ` ×${step.count}` : ""}
              </span>
            </div>
            <SlowCallStamps step={step} now={now} headerClock={headerClock} />
          </Fragment>
        );
      })}
    </div>
  );
}

/**
 * The tool-activity card. It starts open while the run is live and folds when the run
 * ends. The keyed default keeps manual toggles until the run changes phase.
 */
export function ToolActivityDisclosure({
  live,
  durationMs,
  steps,
  timing,
}: {
  live: boolean;
  durationMs?: number;
  steps: readonly ToolStep[];
  /** The group's lifecycle; without it (older records) the header shows no clock. */
  timing?: ToolActivityTiming;
}) {
  const { t } = useLingui();
  const stamp = timing ? toolActivityStamp(timing) : null;
  const duration = formatCompactDuration(durationMs);
  const toolCount = toolStepCount(steps);
  const headerClock = toolCount === 1 && stamp ? stampClockText(stamp.at) : undefined;
  return (
    <Collapsible
      key={live ? "working" : "actions"}
      defaultOpen={live}
      data-testid="tool-activity"
      data-live={live || undefined}
      className="group"
    >
      <CollapsibleTrigger
        className={`flex min-h-6 w-fit cursor-pointer list-none items-center gap-1 rounded-md py-0.5 pe-1.5 text-body-sm font-medium outline-none hover:text-foreground/75 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
          live ? "text-foreground/75" : "text-muted-foreground"
        }`}
      >
        <ChevronRight
          aria-hidden
          size={14}
          strokeWidth={1.8}
          className="transition-transform duration-150 group-data-panel-open:rotate-90 motion-reduce:transition-none"
        />
        <span className="flex items-center gap-2">
          <span>{live ? <Trans>Working…</Trans> : <Trans>Done</Trans>}</span>
          <span>
            <Plural value={toolCount} one="# tool" other="# tools" />
          </span>
          {!live && duration ? <span>{duration}</span> : null}
          {stamp ? (
            <StampTime
              at={stamp.at}
              label={
                stamp.kind === "started"
                  ? t`Started at`
                  : stamp.kind === "stopped"
                    ? t`Stopped at`
                    : t`Finished at`
              }
            />
          ) : null}
          {!live ? <ToolKindDots steps={steps} /> : null}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent hiddenUntilFound>
        <div className="ms-[7px] mt-0.5 border-s border-border ps-3" data-tool-rail>
          <ToolSteps
            steps={steps}
            currentIndex={live ? steps.length - 1 : undefined}
            limit={live ? LIVE_TOOL_STEP_WINDOW : undefined}
            headerClock={headerClock}
          />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * A tools-only message: a plain muted line between messages, not a chat bubble.
 */
export function StandaloneToolActivity({
  live,
  steps,
  durationMs,
  timing,
}: {
  live: boolean;
  steps: readonly ToolStep[];
  durationMs?: number;
  timing?: ToolActivityTiming;
}) {
  return (
    <div className="flex justify-start" dir="ltr" data-testid="tool-activity-line">
      <div className="max-w-full min-w-0 ps-1">
        <ToolActivityDisclosure live={live} durationMs={durationMs} steps={steps} timing={timing} />
      </div>
    </div>
  );
}

/** A bot message whose only visible blocks are tool cards: one slim line per card, no bubble. */
export function ToolOnlyNarration({
  blocks,
  live,
}: {
  blocks: readonly ThreadMessage["blocks"][number][];
  live: boolean;
}) {
  return (
    <>
      {blocks.map((block, i) =>
        block.kind === "steps" ? (
          <StandaloneToolActivity
            key={i}
            live={live}
            steps={block.steps}
            durationMs={block.durationMs}
            timing={stepsBlockTiming(block, live)}
          />
        ) : null,
      )}
    </>
  );
}
