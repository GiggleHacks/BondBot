import { describe, expect, it } from "vitest";
import {
  FINISH_CHECK_DEFAULT_MAX_CONTINUATIONS,
  FINISH_CHECK_DEFAULT_TIMEOUT_MS,
  finishCheckSettings,
  parseFinishCheckVerdict,
  runChecksFinish,
} from "./finish-check.js";
import { finishCheckContinuationPrompt, finishCheckPrompt } from "./finish-check.prompt.js";

describe("finishCheckSettings", () => {
  it("is on with bounded defaults, and off when the deployment says so", () => {
    expect(finishCheckSettings({})).toEqual({
      maxContinuations: FINISH_CHECK_DEFAULT_MAX_CONTINUATIONS,
      timeoutMs: FINISH_CHECK_DEFAULT_TIMEOUT_MS,
    });
    for (const off of ["false", "0", "off", " FALSE "])
      expect(finishCheckSettings({ RAKAZO_FINISH_CHECK: off })).toBeUndefined();
  });

  it("reads the limits, and falls back on a value out of range", () => {
    expect(
      finishCheckSettings({
        RAKAZO_FINISH_CHECK_MAX_CONTINUATIONS: "5",
        RAKAZO_FINISH_CHECK_TIMEOUT_MS: "8000",
      }),
    ).toEqual({ maxContinuations: 5, timeoutMs: 8000 });
    expect(
      finishCheckSettings({
        RAKAZO_FINISH_CHECK_MAX_CONTINUATIONS: "50",
        RAKAZO_FINISH_CHECK_TIMEOUT_MS: "soon",
      }),
    ).toEqual({
      maxContinuations: FINISH_CHECK_DEFAULT_MAX_CONTINUATIONS,
      timeoutMs: FINISH_CHECK_DEFAULT_TIMEOUT_MS,
    });
  });
});

describe("runChecksFinish", () => {
  it.each(["user", "messaging", "resume", "skill"])("checks a %s run in chat mode", (trigger) => {
    expect(runChecksFinish(trigger, "chat", {})).toBe(true);
  });

  it.each([
    "routine",
    "reaction",
    "webhook",
    "bot_message",
    "tickets",
    "helper",
    "created",
    "follow_up",
  ])("never checks a %s run", (trigger) => {
    expect(runChecksFinish(trigger, "chat", {})).toBe(false);
  });

  it("never checks a run that may stay silent, a group message for nobody, a call, a script or messages mode", () => {
    expect(runChecksFinish("user", "chat", { allowSilentEmpty: true })).toBe(false);
    expect(runChecksFinish("user", "chat", { groupReplyOptional: true })).toBe(false);
    expect(runChecksFinish("user", "chat", { voiceCall: true })).toBe(false);
    expect(runChecksFinish("user", "chat", { scripted: true })).toBe(false);
    expect(runChecksFinish("user", "messages", {})).toBe(false);
  });
});

describe("parseFinishCheckVerdict", () => {
  it("reads the verdict from JSON, even with text around it", () => {
    expect(parseFinishCheckVerdict('{"verdict":"done"}')).toEqual({ verdict: "done" });
    expect(
      parseFinishCheckVerdict('Sure.\n```json\n{"verdict":"continue","missing":" Do 3-5. "}\n```'),
    ).toEqual({ verdict: "continue", missing: "Do 3-5." });
    expect(
      parseFinishCheckVerdict('Checked {a, b} in output, verdict: {"verdict":"done"}'),
    ).toEqual({ verdict: "done" });
  });

  it("gives nothing for an unreadable answer or a continue with nothing to do", () => {
    expect(parseFinishCheckVerdict("done")).toBeNull();
    expect(parseFinishCheckVerdict('{"verdict":"maybe"}')).toBeNull();
    expect(parseFinishCheckVerdict('{"verdict":"continue"}')).toBeNull();
    expect(parseFinishCheckVerdict("{not json}")).toBeNull();
  });
});

describe("finishCheckPrompt", () => {
  it("shows the request, the steps with their outcomes and the answer", () => {
    const prompt = finishCheckPrompt({
      request: "Rename all five files.",
      steps: [
        { tool: "shell", input: '{"command":"mv a b"}', result: "ok", failed: false },
        { tool: "shell", input: '{"command":"mv c d"}', result: "denied", failed: true },
      ],
      answer: "Renamed two. Shall I continue with the rest?",
      continuations: 1,
    });
    expect(prompt).toContain("Rename all five files.");
    expect(prompt).toContain('- shell {"command":"mv a b"} → ok');
    expect(prompt).toContain('- shell {"command":"mv c d"} (failed: denied)');
    expect(prompt).toContain("Renamed two. Shall I continue with the rest?");
    expect(prompt).toContain("continued automatically 1 times");
  });

  it("shows the person's later messages only when there are some", () => {
    const input = {
      request: "Rename all five files.",
      steps: [],
      answer: "Done.",
      continuations: 0,
    };
    expect(finishCheckPrompt(input)).not.toContain("<later-messages>");
    const prompt = finishCheckPrompt({ ...input, later: ["Only the first two, please."] });
    expect(prompt).toContain("<later-messages>\nOnly the first two, please.\n</later-messages>");
  });

  it("keeps the start and end of a long answer", () => {
    const answer = `${"a".repeat(3_000)}${"z".repeat(3_000)}`;
    const prompt = finishCheckPrompt({ request: "r", steps: [], answer, continuations: 0 });
    expect(prompt).toContain("the middle of this answer is left out");
    expect(prompt).toContain("aaaa");
    expect(prompt).toContain("zzzz");
  });
});

it("marks the continuation as automated and counts it", () => {
  const prompt = finishCheckContinuationPrompt("Rename the other three files.", 1, 3);
  expect(prompt).toContain("Automated message from Rakazo");
  expect(prompt).toContain("Rename the other three files.");
  expect(prompt).toContain("Automatic continuation 1 of 3.");
});
