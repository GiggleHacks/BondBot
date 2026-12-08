// @vitest-environment jsdom

import type { ThreadMessage } from "@rakazo/contracts";
import { stepsBlockTiming } from "@rakazo/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: unknown }) => children,
  Plural: ({ value, one, other }: { value: number; one: string; other: string }) =>
    (value === 1 ? one : other).replace("#", String(value)),
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce(
        (out, part, i) => out + part + (i < values.length ? String(values[i]) : ""),
        "",
      ),
  }),
}));

import { ToolActivityDisclosure, ToolSteps } from "./ToolActivityDisclosure";

type StepsBlock = Extract<ThreadMessage["blocks"][number], { kind: "steps" }>;
const at = (minutes: number, seconds = 0) =>
  new Date(Date.UTC(2026, 11, 7, 18, minutes, seconds)).toISOString();

function card(block: StepsBlock, live: boolean) {
  return renderToStaticMarkup(
    <ToolActivityDisclosure live={live} stepCount={1} timing={stepsBlockTiming(block, live)}>
      <ToolSteps steps={block.steps} currentIndex={live ? 0 : undefined} />
    </ToolActivityDisclosure>,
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
