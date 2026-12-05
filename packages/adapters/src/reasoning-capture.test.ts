import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  appendReasoningBlock,
  clearReasoningBuffer,
  reasoningCapture,
  reasoningEnabledFor,
  resetReasoningCacheForTests,
} from "./reasoning-capture.js";

describe("reasoning-capture", () => {
  const dirs: string[] = [];
  const origFile = process.env.RAKAZO_REASONING_BOTS_FILE;
  const origDataDir = process.env.DATA_DIR;

  afterEach(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    dirs.length = 0;
    if (origFile === undefined) delete process.env.RAKAZO_REASONING_BOTS_FILE;
    else process.env.RAKAZO_REASONING_BOTS_FILE = origFile;
    if (origDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = origDataDir;
    resetReasoningCacheForTests();
  });

  function makeDir() {
    const dir = mkdtempSync(path.join(tmpdir(), "reasoning-capture-test-"));
    dirs.push(dir);
    return dir;
  }

  it("enables reasoning capture by default when no override file exists", () => {
    const dir = makeDir();
    delete process.env.RAKAZO_REASONING_BOTS_FILE;
    process.env.DATA_DIR = dir;
    resetReasoningCacheForTests();

    expect(reasoningEnabledFor("bot-1")).toBe(true);
    expect(reasoningEnabledFor(undefined)).toBe(false);
  });

  it("honors explicit bot ids, wildcard, and off/none in reasoning-bots.txt", () => {
    const dir = makeDir();
    delete process.env.RAKAZO_REASONING_BOTS_FILE;
    process.env.DATA_DIR = dir;
    const file = path.join(dir, "reasoning-bots.txt");

    writeFileSync(file, "bot-a\nbot-b\n");
    resetReasoningCacheForTests();
    expect(reasoningEnabledFor("bot-a")).toBe(true);
    expect(reasoningEnabledFor("bot-c")).toBe(false);

    writeFileSync(file, "off\n");
    resetReasoningCacheForTests();
    expect(reasoningEnabledFor("bot-a")).toBe(false);

    writeFileSync(file, "*\n");
    resetReasoningCacheForTests();
    expect(reasoningEnabledFor("bot-c")).toBe(true);
  });

  it("keeps explicit RAKAZO_REASONING_BOTS_FILE missing as disabled", () => {
    const dir = makeDir();
    mkdirSync(dir, { recursive: true });
    process.env.RAKAZO_REASONING_BOTS_FILE = path.join(dir, "does-not-exist.txt");
    resetReasoningCacheForTests();

    expect(reasoningEnabledFor("bot-1")).toBe(false);
  });

  it("captures streamed reasoning and strips inline <think> blocks", () => {
    const dir = makeDir();
    delete process.env.RAKAZO_REASONING_BOTS_FILE;
    process.env.DATA_DIR = dir;
    resetReasoningCacheForTests();

    const capture = reasoningCapture("run-1");
    capture.start();
    capture.delta("Step 1");

    const blocks = appendReasoningBlock(
      [{ kind: "text", text: "<think>Step 2</think>\nFinal answer" }],
      "run-1",
      "bot-1",
      (text) => text,
    );
    expect(blocks).toEqual([
      { kind: "reasoning", reasoning: "Step 1\n\nStep 2" },
      { kind: "text", text: "Final answer" },
    ]);
    clearReasoningBuffer("run-1");
  });

  it("always strips raw <think> tags even when reasoning capture is off or tags are whitespace-only", () => {
    const dir = makeDir();
    delete process.env.RAKAZO_REASONING_BOTS_FILE;
    process.env.DATA_DIR = dir;
    writeFileSync(path.join(dir, "reasoning-bots.txt"), "off\n");
    resetReasoningCacheForTests();

    expect(
      appendReasoningBlock(
        [{ kind: "text", text: "<think>private thoughts</think>\nVisible reply" }],
        "run-2",
        "bot-1",
        (text) => text,
      ),
    ).toEqual([{ kind: "text", text: "Visible reply" }]);

    writeFileSync(path.join(dir, "reasoning-bots.txt"), "*\n");
    resetReasoningCacheForTests();
    expect(
      appendReasoningBlock(
        [{ kind: "text", text: "<think>   </think>\nClean reply" }],
        "run-3",
        "bot-1",
        (text) => text,
      ),
    ).toEqual([{ kind: "text", text: "Clean reply" }]);
  });
});
