// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  areColorsTooClose,
  CHAT_BUBBLE_PRESETS,
  chatBubbleThemePreference,
  contrastingForeground,
  DEFAULT_CHAT_BUBBLE_THEME,
  enforceDistinctBubbles,
} from "./chat-bubble-colors";

describe("chat-bubble-colors", () => {
  beforeEach(() => {
    localStorage.clear();
    chatBubbleThemePreference.set(DEFAULT_CHAT_BUBBLE_THEME);
  });

  it("defaults to the Telegram-style universal palette", () => {
    expect(chatBubbleThemePreference.get()).toEqual(DEFAULT_CHAT_BUBBLE_THEME);
    expect(
      areColorsTooClose(
        DEFAULT_CHAT_BUBBLE_THEME.userBackground,
        DEFAULT_CHAT_BUBBLE_THEME.botBackground,
      ),
    ).toBe(false);
  });

  it("keeps human and bot bubbles distinct across every preset", () => {
    for (const preset of CHAT_BUBBLE_PRESETS) {
      expect(areColorsTooClose(preset.userBackground, preset.botBackground)).toBe(false);
    }
  });

  it("automatically separates identical or near-identical human and bot colors", () => {
    const sameDark = enforceDistinctBubbles(
      {
        ...DEFAULT_CHAT_BUBBLE_THEME,
        preset: "custom",
        userBackground: "#2b5278",
        botBackground: "#2b5278",
      },
      "user",
    );
    expect(sameDark.userBackground).toBe("#2b5278");
    expect(sameDark.botBackground).not.toBe("#2b5278");
    expect(areColorsTooClose(sameDark.userBackground, sameDark.botBackground)).toBe(false);

    const sameLight = enforceDistinctBubbles(
      {
        ...DEFAULT_CHAT_BUBBLE_THEME,
        preset: "custom",
        userBackground: "#ffffff",
        botBackground: "#fcfcfc",
      },
      "bot",
    );
    expect(sameLight.botBackground).toBe("#fcfcfc");
    expect(areColorsTooClose(sameLight.userBackground, sameLight.botBackground)).toBe(false);
  });

  it("persists and parses custom colors while enforcing distinctness", async () => {
    localStorage.setItem(
      "bondbot.chatBubbleTheme",
      JSON.stringify({
        preset: "custom",
        userBackground: "#123456",
        userForeground: "#ffffff",
        botBackground: "#123456",
        botForeground: "#ffffff",
        chatBackground: "#0b141a",
      }),
    );
    vi.resetModules();
    const fresh = await import("./chat-bubble-colors");
    const loaded = fresh.chatBubbleThemePreference.get();
    expect(loaded.userBackground).toBe("#123456");
    expect(loaded.botBackground).not.toBe("#123456");
    expect(fresh.areColorsTooClose(loaded.userBackground, loaded.botBackground)).toBe(false);
    expect(loaded.chatBackground).toBe("#0b141a");

    const daylight = fresh.presetToBubbleTheme(
      fresh.CHAT_BUBBLE_PRESETS.find((p) => p.id === "daylight")!,
    );
    fresh.chatBubbleThemePreference.set(daylight);
    expect(fresh.chatBubbleThemePreference.get()).toEqual(daylight);
  });

  it("picks readable contrasting text for light and dark bubble fills", () => {
    expect(contrastingForeground("#2b5278")).toBe("#ffffff");
    expect(contrastingForeground("#ffffff")).toBe("#111827");
  });
});
