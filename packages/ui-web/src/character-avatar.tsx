import type { CharacterBotAvatarSet } from "@rakazo/contracts";
import type { LogoAvatarActivity } from "@rakazo/core";
import { avatarIdentitySeed, avatarPhaseMs, logoAvatarTraits } from "@rakazo/core";
import type { CharacterGradient, CharacterSvgNode } from "@rakazo/core/character-avatars";
import { CHARACTER_AVATAR_VIEWBOX, characterAvatarArt } from "@rakazo/core/character-avatars";
import type { CSSProperties, ReactNode } from "react";
import { memo, useId, useLayoutEffect, useMemo } from "react";
import { useAvatarGaze } from "./hooks/use-avatar-gaze.js";
import { useAvatarMotionVisibility } from "./hooks/use-avatar-motion-visibility.js";
import { syncAvatarAnimations } from "./lib/sync-avatar-animations.js";
import { cn } from "./lib/utils.js";
import "./character-avatar.css";

const VIEWBOX_WIDTH = 100;

export interface CharacterAvatarProps {
  set: CharacterBotAvatarSet;
  color: string;
  activity?: LogoAvatarActivity;
  size?: number;
  identity?: string;
  motion?: boolean;
  className?: string;
}

/** One of the original-inspired character avatars, gazing toward the cursor while idle. */
export const CharacterAvatar = memo(function CharacterAvatar({
  set,
  color,
  activity = "idle",
  size = 38,
  identity,
  motion = true,
  className,
}: CharacterAvatarProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const seed = identity || color;
  const traits = useMemo(() => logoAvatarTraits(seed, color), [seed, color]);
  const art = useMemo(() => characterAvatarArt(set, color, uid), [set, color, uid]);
  const canMove = motion && size >= 24;
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility(canMove);
  const moving = canMove && !reducedMotion;
  const isWorking =
    activity === "working" ||
    activity === "reading" ||
    activity === "writing" ||
    activity === "computer";
  const phaseMs = avatarPhaseMs(avatarIdentitySeed(seed));

  useLayoutEffect(() => {
    const svg = ref.current;
    // Keep multiple instances of the same bot in lockstep when animated and visible.
    if (svg && moving && visible) syncAvatarAnimations(svg, phaseMs);
  }, [ref, moving, visible, activity, phaseMs]);

  useAvatarGaze(
    ref,
    canMove && visible && !reducedMotion && activity === "idle",
    VIEWBOX_WIDTH,
    set,
    { eyeScale: 0.42 },
  );

  const eyeRadius = Math.min(art.eyes.width, art.eyes.height) * 0.45;
  const styleVars = {
    width: size,
    height: size,
    flex: "none",
    "--char-blink-ms": `${traits.blinkMs}ms`,
    "--char-blink-delay": `${traits.blinkDelayMs}ms`,
    "--char-work-ms": `${traits.periods.working}ms`,
  } as CSSProperties;

  return (
    <svg
      ref={ref}
      viewBox={CHARACTER_AVATAR_VIEWBOX}
      width={size}
      height={size}
      aria-hidden="true"
      className={cn("rakazo-character-avatar shrink-0", className)}
      data-set={set}
      data-activity={activity}
      data-working={isWorking}
      data-motion={moving}
      data-paused={!visible}
      data-blink={traits.blinkVariant}
      style={styleVars}
    >
      <defs>
        <clipPath id={`char-plate-${uid}`}>
          <rect x={2} y={2} width={96} height={96} rx={24} />
        </clipPath>
        {art.gradients.map((grad) => (
          <CharacterGradientDef key={grad.id} gradient={grad} />
        ))}
      </defs>
      <g clipPath={`url(#char-plate-${uid})`}>
        <rect className="char-plate" x={2} y={2} width={96} height={96} rx={24} />
        <g className="char-pose">
          <g data-avatar-gaze="head" style={{ transformOrigin: art.headOrigin }}>
            <CharacterNodes nodes={art.back} prefix={`b-${uid}`} />
            <CharacterNodes nodes={art.body} prefix={`m-${uid}`} />
            <g data-avatar-gaze="eyes" style={{ transformOrigin: art.eyeOrigin }}>
              {art.eyes.width > 0 && art.eyes.height > 0 ? (
                <>
                  <CharacterEye
                    x={art.eyes.lx}
                    y={art.eyes.cy}
                    width={art.eyes.width}
                    height={art.eyes.height}
                    radius={eyeRadius}
                    ink={art.eyes.ink}
                    glint={art.eyes.glint}
                    glintInk={art.eyes.glintInk}
                    glintOpacity={art.eyes.glintOpacity}
                  />
                  <CharacterEye
                    x={art.eyes.rx}
                    y={art.eyes.cy}
                    width={art.eyes.width}
                    height={art.eyes.height}
                    radius={eyeRadius}
                    ink={art.eyes.ink}
                    glint={art.eyes.glint}
                    glintInk={art.eyes.glintInk}
                    glintOpacity={art.eyes.glintOpacity}
                  />
                </>
              ) : null}
              <CharacterNodes nodes={art.eyeExtras} prefix={`e-${uid}`} />
            </g>
            <CharacterNodes nodes={art.front} prefix={`f-${uid}`} />
          </g>
        </g>
      </g>
    </svg>
  );
});

function CharacterGradientDef({ gradient }: { gradient: CharacterGradient }) {
  if (gradient.kind === "radial") {
    return (
      <radialGradient id={gradient.id} cx={gradient.cx} cy={gradient.cy} r={gradient.r}>
        {gradient.stops.map((stop, idx) => (
          <stop
            key={`${gradient.id}-s-${idx}`}
            offset={stop.offset}
            stopColor={stop.color}
            stopOpacity={stop.opacity}
          />
        ))}
      </radialGradient>
    );
  }
  return (
    <linearGradient
      id={gradient.id}
      x1={gradient.x1}
      y1={gradient.y1}
      x2={gradient.x2}
      y2={gradient.y2}
    >
      {gradient.stops.map((stop, idx) => (
        <stop
          key={`${gradient.id}-s-${idx}`}
          offset={stop.offset}
          stopColor={stop.color}
          stopOpacity={stop.opacity}
        />
      ))}
    </linearGradient>
  );
}

function CharacterEye({
  x,
  y,
  width,
  height,
  radius,
  ink,
  glint,
  glintInk,
  glintOpacity,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  ink: string;
  glint: boolean;
  glintInk: string;
  glintOpacity: number;
}) {
  return (
    <g className="char-eye-lid">
      <rect
        x={x - width / 2}
        y={y - height / 2}
        width={width}
        height={height}
        rx={radius}
        fill={ink}
      />
      {glint ? (
        <circle
          cx={x - width * 0.16}
          cy={y - height * 0.24}
          r={Math.max(1.2, width * 0.18)}
          fill={glintInk}
          opacity={glintOpacity}
        />
      ) : null}
    </g>
  );
}

function CharacterNodes({
  nodes,
  prefix,
}: {
  nodes: readonly CharacterSvgNode[];
  prefix: string;
}): ReactNode {
  return nodes.map((node, index) => {
    const key = `${prefix}-${index}`;
    if (node.kind === "path") {
      return (
        <path
          key={key}
          d={node.d}
          fill={node.fill}
          fillOpacity={node.fillOpacity}
          stroke={node.stroke}
          strokeWidth={node.strokeWidth}
          strokeOpacity={node.strokeOpacity}
          strokeLinecap={node.strokeLinecap}
          strokeLinejoin={node.strokeLinejoin}
          opacity={node.opacity}
          transform={node.transform}
        />
      );
    }
    if (node.kind === "rect") {
      return (
        <rect
          key={key}
          x={node.x}
          y={node.y}
          width={node.width}
          height={node.height}
          rx={node.rx}
          fill={node.fill}
          fillOpacity={node.fillOpacity}
          stroke={node.stroke}
          strokeWidth={node.strokeWidth}
          opacity={node.opacity}
          transform={node.transform}
        />
      );
    }
    if (node.kind === "circle") {
      return (
        <circle
          key={key}
          cx={node.cx}
          cy={node.cy}
          r={node.r}
          fill={node.fill}
          fillOpacity={node.fillOpacity}
          stroke={node.stroke}
          strokeWidth={node.strokeWidth}
          opacity={node.opacity}
          transform={node.transform}
        />
      );
    }
    if (node.kind === "ellipse") {
      return (
        <ellipse
          key={key}
          cx={node.cx}
          cy={node.cy}
          rx={node.rx}
          ry={node.ry}
          fill={node.fill}
          fillOpacity={node.fillOpacity}
          opacity={node.opacity}
          transform={node.transform}
        />
      );
    }
    return (
      <g
        key={key}
        fill={node.fill}
        stroke={node.stroke}
        strokeWidth={node.strokeWidth}
        strokeLinecap={node.strokeLinecap}
        opacity={node.opacity}
        transform={node.transform}
      >
        <CharacterNodes nodes={node.children} prefix={key} />
      </g>
    );
  });
}
