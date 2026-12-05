// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

async function features(saved: Record<string, string>) {
  localStorage.clear();
  for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
  vi.resetModules();
  return (await import("./bondbot-features")).bondbotFeatures;
}

it("keeps the opt-in features off until chosen, and the rest on", async () => {
  const flags = await features({});
  expect(flags.botTintedBubbles.get()).toBe(false);
  expect(flags.connectAppsButton.get()).toBe(false);
  expect(flags.timezonePrompt.get()).toBe(false);
  expect(flags.multiview.get()).toBe(true);
});

it("honours a saved choice either way", async () => {
  const flags = await features({
    "bondbot.feature.botTintedBubbles": "on",
    "bondbot.feature.multiview": "off",
  });
  expect(flags.botTintedBubbles.get()).toBe(true);
  expect(flags.multiview.get()).toBe(false);
});
