import type { MessageBlock } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  noteLastToolStep,
  reduceLiveMessageBlocks,
  splitToolHistory,
  withToolStepOutcomes,
} from "./events.js";
import { liveToolCall, liveToolFinished } from "./live-tool-events.js";

const t = (s: number) => new Date(Date.UTC(2026, 11, 7, 18, 0, s)).toISOString();

describe("step call times", () => {
  it("records each live call's start and end on its own entry of a repeat group", () => {
    let blocks: MessageBlock[] = [];
    for (const [id, at] of [
      ["a", t(0)],
      ["b", t(10)],
    ] as const)
      blocks = reduceLiveMessageBlocks(blocks, {
        type: "tool",
        name: "shell",
        call: liveToolCall({ executionId: id, startedAt: at }),
      });
    blocks = reduceLiveMessageBlocks(
      blocks,
      liveToolFinished({ executionId: "b", finishedAt: t(20) })!,
    );
    expect(blocks).toEqual([
      {
        kind: "steps",
        steps: [
          {
            label: "Shell",
            count: 2,
            callTimes: [
              { id: "a", startedAt: t(0) },
              { id: "b", startedAt: t(10), finishedAt: t(20) },
            ],
          },
        ],
      },
    ]);
  });
  it("keeps times aligned for tools waiting on a sentence, and adds none for legacy events", () => {
    let blocks = reduceLiveMessageBlocks([], { type: "progress", payload: { text: "Looking" } });
    blocks = reduceLiveMessageBlocks(blocks, {
      type: "tool",
      name: "find",
      call: liveToolCall({}),
    });
    blocks = reduceLiveMessageBlocks(blocks, {
      type: "tool",
      name: "find",
      call: liveToolCall({ executionId: "x", startedAt: t(1) }),
    });
    blocks = reduceLiveMessageBlocks(blocks, { type: "progress", payload: { delta: "." } });
    const steps = blocks.find((block) => block.kind === "steps");
    expect(steps).toEqual({
      kind: "steps",
      steps: [{ label: "Find", count: 2, callTimes: [{}, { id: "x", startedAt: t(1) }] }],
    });
    const legacy = reduceLiveMessageBlocks([], {
      type: "tool",
      name: "find",
      call: liveToolCall({}),
    });
    expect(legacy).toEqual([{ kind: "steps", steps: [{ label: "Find", count: 1 }] }]);
    expect(liveToolFinished({ executionId: "x" })).toBeNull();
  });
  it("saves server times per call without live ids and splits them with a note", () => {
    const segments: MessageBlock[] = [
      {
        kind: "steps",
        steps: [{ label: "Shell", count: 2, callTimes: [{ id: "a" }, { id: "b" }] }],
      },
    ];
    const saved = withToolStepOutcomes(segments, [
      { label: "Shell", outcome: "succeeded", startedAt: t(0), finishedAt: t(5) },
      { label: "Shell", outcome: "stopped" },
    ]);
    expect(splitToolHistory(saved).blocks).toEqual([
      {
        kind: "steps",
        steps: [
          {
            label: "Shell",
            count: 2,
            outcomes: { succeeded: 1, stopped: 1 },
            callTimes: [{ startedAt: t(0), finishedAt: t(5) }, {}],
          },
        ],
      },
    ]);
    const untimed = withToolStepOutcomes(segments, [
      { label: "Shell", outcome: "succeeded" },
      { label: "Shell", outcome: "succeeded" },
    ]);
    expect(untimed[0]).toEqual({
      kind: "steps",
      steps: [{ label: "Shell", count: 2, outcomes: { succeeded: 2 } }],
    });
    const noted = noteLastToolStep(saved, "why");
    expect(noted[0]?.kind === "steps" && noted[0].steps.map((step) => step.callTimes)).toEqual([
      [{ startedAt: t(0), finishedAt: t(5) }],
      [{}],
    ]);
  });
});
