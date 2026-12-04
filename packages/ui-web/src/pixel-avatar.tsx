import type { PixelBotAvatarSet } from "@rakazo/contracts";
import type { LogoAvatarActivity, PixelAvatarDesign, PixelInk, PixelNode } from "@rakazo/core";
import {
  avatarIdentitySeed,
  avatarPhaseMs,
  pixelAvatarClass,
  pixelAvatarCss,
  pixelAvatarPalette,
  pixelAvatarPose,
} from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";
import type { CSSProperties, ReactNode } from "react";
import { memo, useId, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { useAvatarMotionVisibility } from "./hooks/use-avatar-motion-visibility.js";
import { syncAvatarAnimations } from "./lib/sync-avatar-animations.js";
import { cn } from "./lib/utils.js";
import "./pixel-avatar.css";

type Designs = Readonly<Record<PixelBotAvatarSet, PixelAvatarDesign>>;

// The designs load once, the first time any bot wears one, so the app's first paint skips them.
let designs: Designs | undefined;
let requested = false;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!requested) {
    requested = true;
    void bestEffort(
      "load pixel avatar designs",
      import("@rakazo/core/pixel-avatars").then((module) => {
        designs = module.PIXEL_AVATAR_DESIGNS;
        for (const notify of listeners) notify();
      }),
    );
  }
  return () => listeners.delete(listener);
}
const snapshot = () => designs;

const stylesheets = new Map<PixelBotAvatarSet, string>();
function stylesheet(design: PixelAvatarDesign): string {
  let css = stylesheets.get(design.id);
  if (css === undefined) {
    css = pixelAvatarCss(design);
    stylesheets.set(design.id, css);
  }
  return css;
}

/** One of the pixel-art sets, stepping through its poses as the bot works. */
export const PixelAvatar = memo(function PixelAvatar({
  set,
  color,
  activity = "idle",
  size = 38,
  identity,
  motion = true,
  className,
}: {
  set: PixelBotAvatarSet;
  color: string;
  activity?: LogoAvatarActivity;
  size?: number;
  identity?: string;
  motion?: boolean;
  className?: string;
}) {
  const design = useSyncExternalStore(subscribe, snapshot, snapshot)?.[set];
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const canMove = motion && size >= 24;
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility(canMove);
  const moving = canMove && !reducedMotion;
  const palette = useMemo(() => pixelAvatarPalette(color), [color]);
  const pose = pixelAvatarPose(activity);
  const phaseMs = avatarPhaseMs(avatarIdentitySeed(identity || color));
  useLayoutEffect(() => {
    const svg = ref.current;
    // Every copy of a bot moves together, however long each has been on screen.
    if (svg && moving) syncAvatarAnimations(svg, phaseMs);
  }, [ref, moving, visible, pose, phaseMs, design]);
  const variables = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(palette).map(([ink, hex]) => [`--pxa-${ink}`, hex]),
      ) as CSSProperties,
    [palette],
  );
  const box = design?.box ?? ([-1, -1, 18, 18] as const);
  const [x, y, w, h] = box;
  const rx = design?.rx ?? 3.6;
  return (
    <>
      {design ? (
        <style href={`pixel-avatar-${design.id}`} precedence="pixel-avatar">
          {stylesheet(design)}
        </style>
      ) : null}
      <svg
        ref={ref}
        viewBox={`${x} ${y} ${w} ${h}`}
        width={size}
        height={size}
        shapeRendering="crispEdges"
        aria-hidden="true"
        className={cn(
          "rakazo-pixel-avatar shrink-0",
          design && pixelAvatarClass(design.id),
          className,
        )}
        data-pose={pose}
        data-motion={moving}
        data-paused={!visible}
        style={{ ...variables, width: size, height: size, flex: "none" }}
      >
        <defs>
          <clipPath id={`pxa-plate-${uid}`}>
            <rect x={x} y={y} width={w} height={h} rx={rx} />
          </clipPath>
        </defs>
        <g clipPath={`url(#pxa-plate-${uid})`}>
          <rect x={x} y={y} width={w} height={h} fill={palette.plate} />
          {design ? (
            <Nodes design={design} nodes={design.nodes} palette={palette} uid={uid} path="n" />
          ) : null}
        </g>
      </svg>
    </>
  );
});

function Nodes({
  design,
  nodes,
  palette,
  uid,
  path,
}: {
  design: PixelAvatarDesign;
  nodes: readonly PixelNode[];
  palette: Record<PixelInk, string>;
  uid: string;
  path: string;
}): ReactNode {
  return nodes.map((node, index) => {
    const key = `${path}-${index}`;
    const partClass =
      "part" in node && node.part
        ? cn("pxa-anim", pixelAvatarClass(design.id, node.part))
        : undefined;
    const fill = "ink" in node && node.ink ? palette[node.ink] : undefined;
    const opacity = "opacity" in node ? node.opacity : undefined;
    if (node.kind === "path")
      return <path key={key} d={node.d} fill={fill} opacity={opacity} className={partClass} />;
    if (node.kind === "rect")
      return (
        <rect
          key={key}
          x={node.x}
          y={node.y}
          width={node.w}
          height={node.h}
          fill={fill}
          opacity={opacity}
          className={partClass}
        />
      );
    if (node.kind === "text")
      return (
        <text key={key} x={node.x} y={node.y} fill={palette[node.ink]} textAnchor="middle">
          {node.text}
        </text>
      );
    const clipId = node.clip ? `pxa-${uid}-${key}` : undefined;
    return (
      <g
        key={key}
        fill={fill}
        opacity={opacity}
        className={partClass}
        clipPath={clipId ? `url(#${clipId})` : undefined}
        fontSize={node.font?.size}
        fontWeight={node.font?.weight}
      >
        {clipId ? (
          <clipPath id={clipId}>
            <path d={node.clip} />
          </clipPath>
        ) : null}
        <Nodes design={design} nodes={node.children} palette={palette} uid={uid} path={key} />
      </g>
    );
  });
}
