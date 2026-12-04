// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ThemeBackdrop } from "./ThemeBackdrop";
import { themeMotionMoves, themeMotionPreference } from "./theme-motion-pref";

let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete document.documentElement.dataset.palette;
  themeMotionPreference.set("off");
  vi.unstubAllGlobals();
});

const backdrop = () => container.querySelector('[data-testid="theme-backdrop"]');

it("stays off by default until enabled, draws only for animated themes, and stops when palette changes", async () => {
  document.documentElement.dataset.palette = "void";
  act(() => root.render(<ThemeBackdrop />));
  expect(backdrop()).toBeNull();

  await act(async () => {
    themeMotionPreference.set("on");
  });
  expect(backdrop()).not.toBeNull();

  await act(async () => {
    document.documentElement.dataset.palette = "neon";
  });
  expect(backdrop()).toBeNull();

  await act(async () => {
    document.documentElement.dataset.palette = "void";
  });
  expect(backdrop()).not.toBeNull();

  await act(async () => {
    delete document.documentElement.dataset.palette;
  });
  expect(backdrop()).toBeNull();
});

it("stays off while Theme animation is switched off", () => {
  themeMotionPreference.set("on");
  document.documentElement.dataset.palette = "abyss";
  act(() => root.render(<ThemeBackdrop />));
  expect(backdrop()).not.toBeNull();

  act(() => {
    themeMotionPreference.set("off");
  });
  expect(backdrop()).toBeNull();
});

it("follows the device's reduced motion until the switch is set, and On overrides it", () => {
  expect(themeMotionMoves("system", true)).toBe(false);
  expect(themeMotionMoves("system", false)).toBe(true);
  expect(themeMotionMoves("on", true)).toBe(true);
  expect(themeMotionMoves("off", false)).toBe(false);
});
