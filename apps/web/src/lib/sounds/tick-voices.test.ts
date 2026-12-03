import { describe, expect, it } from "vitest";
import { renderVoice, THINKING_VOICES, TYPING_VOICES, voiceFor } from "./tick-voices";

describe("tick voices", () => {
  it("renders every voice as a finite, peak-normalized sound", () => {
    for (const voice of [...THINKING_VOICES, ...TYPING_VOICES]) {
      for (const pitch of [...voice.ticks, ...voice.tocks]) {
        const data = renderVoice(voice, pitch, 48_000, () => 0.5);
        expect(data.every(Number.isFinite)).toBe(true);
        expect(Math.max(...data.map(Math.abs))).toBeCloseTo(1, 5);
      }
    }
  });

  it("gives each bot one voice and spreads bots across them", () => {
    const bots = Array.from({ length: 40 }, (_, i) => `bot-${i}`);
    const picks = bots.map((id) => voiceFor(id, THINKING_VOICES.length));
    expect(bots.map((id) => voiceFor(id, THINKING_VOICES.length))).toEqual(picks);
    expect(new Set(picks).size).toBe(THINKING_VOICES.length);
  });
});
