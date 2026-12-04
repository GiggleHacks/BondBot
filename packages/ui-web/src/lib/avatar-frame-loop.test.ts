import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { avatarFrameInterval, watchAvatarFrames } from "./avatar-frame-loop.js";

let queued: ((now: number) => void) | undefined;
const cancel = vi.fn(() => {
  queued = undefined;
});

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: (now: number) => void) => {
    queued = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", cancel);
});

afterEach(() => {
  queued = undefined;
  cancel.mockClear();
  vi.unstubAllGlobals();
});

let frame = 0;
/** Runs a 60 Hz display for one second. */
function second() {
  for (let count = 0; count < 60; count++) {
    const callback = queued;
    queued = undefined;
    frame++;
    callback?.((frame * 1000) / 60);
  }
}

it("paints each avatar at its own rate from one display callback", () => {
  const fast = vi.fn();
  const slow = vi.fn();
  const stopFast = watchAvatarFrames(1000 / 60, fast);
  const stopSlow = watchAvatarFrames(1000 / 15, slow);
  second();
  // The first display frame starts everyone's clock, so rates are counted from the next second.
  fast.mockClear();
  slow.mockClear();
  second();
  expect(fast).toHaveBeenCalledTimes(60);
  expect(slow).toHaveBeenCalledTimes(15);
  stopFast();
  expect(cancel).not.toHaveBeenCalled();
  stopSlow();
  expect(cancel).toHaveBeenCalledTimes(1);
  second();
  expect(slow).toHaveBeenCalledTimes(15);
});

it("gives large and working avatars the higher rates", () => {
  expect(avatarFrameInterval(96, true)).toBeCloseTo(1000 / 60);
  expect(avatarFrameInterval(96, false)).toBeCloseTo(1000 / 30);
  expect(avatarFrameInterval(38, true)).toBeCloseTo(1000 / 30);
  expect(avatarFrameInterval(38, false)).toBeCloseTo(1000 / 15);
});
