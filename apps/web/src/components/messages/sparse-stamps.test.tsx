// @vitest-environment jsdom

import type { ThreadMessage } from "@rakazo/contracts";
import type { ToolActivityTiming } from "@rakazo/core";
import { stepsBlockTiming } from "@rakazo/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { StandaloneToolActivity, ToolSteps } from "./ToolActivityDisclosure";

type StepsBlock = Extract<ThreadMessage["blocks"][number], { kind: "steps" }>;
const at = (minutes: number, seconds = 0) =>
  new Date(Date.UTC(2026, 11, 7, 18, minutes, seconds)).toISOString();

function card(block: StepsBlock, live: boolean, timing = stepsBlockTiming(block, live)) {
  return renderToStaticMarkup(
    <StandaloneToolActivity live={live} steps={block.steps} timing={timing} />,
  );
}
const stamps = (html: string) => [...html.matchAll(/<time dateTime="([^"]+)"/g)].map((m) => m[1]);

describe("tool activity header stamp", () => {
  const base = { kind: "steps", steps: [{ label: "Shell", count: 1 }] } as StepsBlock;

  it("omits the clock on legacy records without timing", () => {
    expect(stamps(card(base, false))).toEqual([]);
    expect(stamps(card(base, true))).toEqual([]);
  });

  it("shows the start while running and the finish once done", () => {
    const timed = (callTimes: { startedAt: string; finishedAt?: string }[]) =>
      ({ kind: "steps", steps: [{ label: "Shell", count: 1, callTimes }] }) as StepsBlock;
    const block = timed([{ startedAt: at(40), finishedAt: at(41) }]);
    // Recent enough that the running call itself stays under three minutes.
    const recent = new Date(Date.now() - 60_000).toISOString();
    const live = card(timed([{ startedAt: recent }]), true);
    expect(stamps(live)).toEqual([recent]);
    expect(live).toContain("Started at");
    const done = card(block, false);
    expect(stamps(done)).toEqual([at(41)]);
    expect(done).toContain("Finished at");
  });

  it("labels a stopped group as stopped", () => {
    const block = {
      kind: "steps",
      steps: [
        {
          label: "Shell",
          count: 1,
          outcomes: { stopped: 1 },
          callTimes: [{ startedAt: at(40), finishedAt: at(41) }],
        },
      ],
    } as StepsBlock;
    expect(card(block, false)).toContain("Stopped at");
  });
});

describe("slow call stamps", () => {
  const longCall = { startedAt: at(0), finishedAt: at(3, 10) };
  const singleStep = { label: "Shell", count: 1, callTimes: [longCall] };
  const single: StepsBlock = { kind: "steps", steps: [singleStep] };
  const finishedAt = at(3, 50);
  const timing: ToolActivityTiming = { status: "succeeded", finishedAt };

  it("keeps the header and the duration but omits a single row clock in the same displayed minute", () => {
    const html = card(single, false, timing);
    expect(stamps(html)).toEqual([finishedAt]);
    expect(html).toContain("3m 10s");
  });

  it("retains a single row clock when the header shows a different minute or no time", () => {
    expect(stamps(card(single, false, { ...timing, finishedAt: at(4) }))).toEqual([
      at(4),
      longCall.finishedAt,
    ]);
    expect(stamps(card(single, false, { status: "succeeded" }))).toEqual([longCall.finishedAt]);
  });

  it("keeps a matching row clock for a repeat group with incomplete call timing", () => {
    const repeat: StepsBlock = { kind: "steps", steps: [{ ...singleStep, count: 2 }] };
    expect(stamps(card(repeat, false, timing))).toEqual([finishedAt, longCall.finishedAt]);
  });

  it("omits a duplicate clock while a single call is still running", () => {
    const startedAt = new Date(Date.now() - 180_000).toISOString();
    const block: StepsBlock = {
      kind: "steps",
      steps: [{ label: "Shell", count: 1, callTimes: [{ startedAt }] }],
    };
    expect(stamps(card(block, true))).toEqual([startedAt]);
  });

  it("stamps only calls of at least three minutes, never a repeat row's total", () => {
    const calls = [
      { startedAt: at(0), finishedAt: at(2, 59) },
      { startedAt: at(3), finishedAt: at(6) },
      ...Array.from({ length: 5 }, (_, i) => ({
        startedAt: at(10 + i),
        finishedAt: at(10 + i, 50),
      })),
    ];
    const html = renderToStaticMarkup(
      <ToolSteps steps={[{ label: "User computer shell", count: 7, callTimes: calls } as never]} />,
    );
    expect(stamps(html)).toEqual([at(6)]);
    expect(html).toContain("Call 2");
  });

  it("shows a running call once it crosses three minutes", () => {
    const step = {
      label: "Shell",
      count: 1,
      callTimes: [{ startedAt: new Date(Date.now() - 181_000).toISOString() }],
    };
    const fresh = {
      label: "Shell",
      count: 1,
      callTimes: [{ startedAt: new Date(Date.now() - 60_000).toISOString() }],
    };
    expect(
      stamps(renderToStaticMarkup(<ToolSteps steps={[step as never]} currentIndex={0} />)),
    ).toHaveLength(1);
    expect(
      stamps(renderToStaticMarkup(<ToolSteps steps={[fresh as never]} currentIndex={0} />)),
    ).toHaveLength(0);
  });
});
