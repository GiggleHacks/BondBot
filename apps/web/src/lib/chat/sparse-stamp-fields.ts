import type { MessageBlock, ThreadMessage } from "@rakazo/contracts";
import type { ToolActivityTiming } from "@rakazo/core";

/** Lifecycle times the server may attach; older records lack them, and then no stamp shows. */
export type CallTiming = { startedAt?: string | null; finishedAt?: string | null };
type StepsBlock = Extract<MessageBlock, { kind: "steps" }>;
type ToolStep = StepsBlock["steps"][number];

export function stepsBlockTiming(block: StepsBlock, live: boolean): ToolActivityTiming {
  const timing = block as StepsBlock & CallTiming;
  return {
    status: live ? "running" : toolGroupOutcome(block.steps),
    startedAt: timing.startedAt,
    finishedAt: timing.finishedAt,
  };
}

function toolGroupOutcome(steps: readonly ToolStep[]): ToolActivityTiming["status"] {
  if (steps.some((step) => step.outcomes?.stopped)) return "stopped";
  if (steps.some((step) => step.outcomes?.failed)) return "failed";
  return "succeeded";
}

export function stepCalls(step: ToolStep): readonly CallTiming[] {
  return (step as ToolStep & { calls?: readonly CallTiming[] }).calls ?? [];
}

export function messagePublishedAt(message: ThreadMessage): string | undefined {
  return (message as ThreadMessage & { publishedAt?: string | null }).publishedAt ?? undefined;
}

/** The last terminal tool time in a message, used as the reply's anchor. */
export function lastToolFinishedAt(blocks: readonly MessageBlock[]): string | undefined {
  let last: string | undefined;
  for (const block of blocks) {
    if (block.kind === "steps") last = (block as StepsBlock & CallTiming).finishedAt ?? last;
  }
  return last;
}
