import type { OperatorBotAvatarSet } from "@rakazo/contracts";
import type { LogoAvatarActivity, PixelPose } from "@rakazo/core";
import {
  avatarIdentitySeed,
  avatarPhaseMs,
  avatarSharedTimeMs,
  pixelAvatarPose,
} from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";
import { memo, useEffect, useRef, useSyncExternalStore } from "react";
import { useAvatarMotionVisibility } from "./hooks/use-avatar-motion-visibility.js";
import { avatarFrameInterval, watchAvatarFrames } from "./lib/avatar-frame-loop.js";
import { cn } from "./lib/utils.js";

type Operators = typeof import("@rakazo/core/operator-avatars");

// The drawings load once, the first time any bot wears one, so the app's first paint skips them.
let operators: Operators | undefined;
let requested = false;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!requested) {
    requested = true;
    void bestEffort(
      "load operator avatars",
      import("@rakazo/core/operator-avatars").then(
        (module) => {
          operators = module;
          for (const notify of listeners) notify();
        },
        (error) => {
          requested = false;
          throw error;
        },
      ),
    );
  }
  return () => listeners.delete(listener);
}
const snapshot = () => operators;

/** The shared clock wraps hourly, which keeps the numbers the drawing works with small. */
const CLOCK_WRAP_MS = 3_600_000;

/** One of the Operator figures, redrawn many times a second and acting out what the bot does. */
export const OperatorAvatar = memo(function OperatorAvatar({
  set,
  color,
  activity = "idle",
  size = 38,
  identity,
  motion = true,
  className,
}: {
  set: OperatorBotAvatarSet;
  color: string;
  activity?: LogoAvatarActivity;
  size?: number;
  identity?: string;
  motion?: boolean;
  className?: string;
}) {
  const art = useSyncExternalStore(subscribe, snapshot, snapshot);
  const canMove = motion && size >= 24;
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility<HTMLCanvasElement>(canMove);
  const moving = canMove && !reducedMotion;
  const pose = pixelAvatarPose(activity);
  const phaseMs = avatarPhaseMs(avatarIdentitySeed(identity || color));
  // What is on screen carries over when the pose changes, so the figure eases into the new one.
  const shown = useRef<{ pose: PixelPose; weights: ReturnType<Operators["operatorPoseWeights"]> }>(
    undefined,
  );

  useEffect(() => {
    const canvas = ref.current;
    const context = art && canvas?.getContext("2d");
    if (!art || !context) return;
    const side = art.OPERATOR_AVATAR_SIZE;
    const image = context.createImageData(side, side);
    const pixels = new Uint32Array(image.data.buffer);
    let weights = shown.current?.weights ?? art.operatorPoseWeights(pose);
    let last: number | undefined;
    let codeSeconds: number | undefined;
    const paint = () => {
      const now = (avatarSharedTimeMs() + phaseMs) % CLOCK_WRAP_MS;
      const seconds = now / 1000;
      const elapsed = last === undefined ? 0 : Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      weights = moving
        ? art.easeOperatorWeights(weights, pose, elapsed)
        : art.operatorPoseWeights(pose);
      shown.current = { pose, weights };
      codeSeconds = (codeSeconds ?? seconds) + elapsed * art.operatorCodeRate(weights);
      art.renderOperatorAvatar(
        { set, color, seconds, codeSeconds, weights, still: !moving },
        pixels,
      );
      context.putImageData(image, 0, 0);
    };
    paint();
    if (!moving || !visible) return;
    return watchAvatarFrames(avatarFrameInterval(size, pose !== "idle"), paint);
  }, [art, ref, set, color, pose, moving, visible, size, phaseMs]);

  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas with no tabindex takes no focus.
    <canvas
      ref={ref}
      width={64}
      height={64}
      aria-hidden="true"
      className={cn("rakazo-operator-avatar shrink-0", className)}
      data-set={set}
      data-pose={pose}
      data-motion={moving}
      data-paused={!visible}
      style={{
        width: size,
        height: size,
        flex: "none",
        borderRadius: "20%",
        // Crisp blocks when there is room for them, smooth when the figure is shrunk.
        imageRendering: size >= 64 ? "pixelated" : "auto",
      }}
    />
  );
});
