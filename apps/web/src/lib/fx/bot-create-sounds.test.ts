// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { playBotCreateSounds, primeBotCreateAudio } from "./bot-create-sounds";

describe("bot-create-sounds", () => {
  const originalAudioContext = window.AudioContext;

  afterEach(() => {
    window.AudioContext = originalAudioContext;
    vi.restoreAllMocks();
  });

  it("stays silent when Web Audio is unavailable", () => {
    // @ts-expect-error simulating environment without Web Audio
    delete window.AudioContext;
    expect(() => {
      primeBotCreateAudio();
      playBotCreateSounds(4);
    }).not.toThrow();
  });

  it("schedules staggered chime oscillators up to 4 bots", () => {
    const startTimes: number[] = [];
    const fakeOsc = () => ({
      type: "sine",
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn((when: number) => startTimes.push(when)),
      stop: vi.fn(),
    });
    const fakeGain = () => ({
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    });
    const fakeFilter = () => ({
      type: "lowpass",
      frequency: { setValueAtTime: vi.fn() },
      Q: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
    });
    class FakeAudioContext {
      state = "running";
      currentTime = 10;
      destination = {};
      resume = vi.fn(async () => undefined);
      createOscillator = vi.fn(fakeOsc);
      createGain = vi.fn(fakeGain);
      createBiquadFilter = vi.fn(fakeFilter);
    }
    window.AudioContext = FakeAudioContext as unknown as typeof AudioContext;

    playBotCreateSounds(3);
    // 2 oscillators (ding + pop) per bot = 6 scheduled notes across 3 stagger steps.
    expect(startTimes).toEqual([10, 10, 10.09, 10.09, 10.18, 10.18]);
  });
});
