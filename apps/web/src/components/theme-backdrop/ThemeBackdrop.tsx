// Local addition (BondBot): the chosen theme's pixel animation, behind the open chat.
import { bestEffort } from "@rakazo/logging/best-effort";
import type { ThemeBackdrop as Kind } from "@rakazo/ui-tokens";
import { backdropForPalette } from "@rakazo/ui-tokens";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { onBackdropTick } from "../screen-backdrop/backdrop-ticker";
import type { BackdropEffect, createEffect } from "./effects";
import { systemReducesMotion, themeMotionMoves, themeMotionPreference } from "./theme-motion-pref";
import "./theme-backdrop.css";

/** CSS pixels per art pixel: big enough to read as pixel art at any window size. */
const PIXEL = 5;
const FPS = 20;
/** How strongly each animation shows through, kept low enough for messages to read over it. */
const STRENGTH: Record<Kind, number> = { glitch: 1, stars: 0.8, sea: 0.75, snow: 0.85 };

function subscribePalette(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-palette"],
  });
  return () => observer.disconnect();
}

/** The animation of the theme on screen now, or null for a theme without one. */
export function useThemeBackdropKind(): Kind | null {
  const palette = useSyncExternalStore(
    subscribePalette,
    () => document.documentElement.dataset.palette,
    () => undefined,
  );
  return backdropForPalette(palette);
}

/** Sits first in the chat's column; its parent must be positioned and isolated. */
export function ThemeBackdrop() {
  const kind = useThemeBackdropKind();
  const choice = themeMotionPreference.use();
  const on = choice !== "off";
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!kind || !on) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const host = canvas.parentElement;
    const still = !themeMotionMoves(choice, systemReducesMotion());
    let create: typeof createEffect | null = null;
    let effect: BackdropEffect | null = null;
    let visible = true;
    let stopped = false;
    let stop: (() => void) | null = null;
    let last = 0;
    const glitch = (active: boolean) => host?.toggleAttribute("data-glitch", active && !still);

    function build() {
      if (!canvas || !create || !kind) return;
      const box = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.ceil(box.width / PIXEL));
      const height = Math.max(1, Math.ceil(box.height / PIXEL));
      // A resize too small to add an art pixel keeps the scene instead of starting it over.
      if (effect && width === canvas.width && height === canvas.height) return;
      canvas.width = width;
      canvas.height = height;
      effect = create(kind, width, height, glitch);
      // A still theme keeps one frame; otherwise the first frame avoids a blank flash.
      effect(ctx as CanvasRenderingContext2D, 4000);
    }

    function tick(now: number) {
      if (now - last < 1000 / FPS) return;
      last = now;
      effect?.(ctx as CanvasRenderingContext2D, now);
    }

    function sync() {
      if (!effect || still) return;
      if (visible && !stop) stop = onBackdropTick(tick);
      else if (!visible && stop) {
        stop();
        stop = null;
      }
    }

    const resized =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(() => {
            build();
            sync();
          })
        : null;
    resized?.observe(canvas);
    const seen =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver(([entry]) => {
            visible = Boolean(entry?.isIntersecting);
            sync();
          })
        : null;
    seen?.observe(canvas);
    void bestEffort(
      "theme backdrop load",
      import("./effects").then((module) => {
        if (stopped) return;
        create = module.createEffect;
        build();
        sync();
      }),
    );
    return () => {
      stopped = true;
      stop?.();
      resized?.disconnect();
      seen?.disconnect();
      host?.removeAttribute("data-glitch");
    };
  }, [kind, on, choice]);

  if (!kind || !on) return null;
  return (
    <canvas
      ref={canvasRef}
      data-testid="theme-backdrop"
      className="theme-backdrop pointer-events-none absolute inset-0 -z-10 size-full print:hidden"
      style={{ opacity: STRENGTH[kind] }}
    />
  );
}
