// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BotAvatar } from "./bot-avatar.js";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // A system that asks for reduced motion, as Windows does with animation effects off.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ["an Operator", { avatarSet: "nullface", color: "#FF3E51" }, '[data-motion="true"]'],
  ["a pixel avatar", { avatarSet: "wraith", color: "#FF3E51" }, '[data-motion="true"]'],
  ["an organic body", { color: "#8B5CF6" }, "animate"],
] as const)("keeps %s moving when the system asks for reduced motion", (_name, props, moving) => {
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => root.render(<BotAvatar {...props} identity="maya" status="running" />));
  expect(container.querySelector(moving)).not.toBeNull();
  act(() => root.unmount());
});
