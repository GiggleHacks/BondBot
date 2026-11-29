import type { PixelBotAvatarSet } from "@rakazo/contracts";
import type {
  AvatarMotionMode,
  LogoAvatarActivity,
  PixelAvatarDesign,
  PixelInk,
  PixelNode,
  PixelTrack,
} from "@rakazo/core";
import {
  avatarIdentitySeed,
  avatarPhaseMs,
  pixelAvatarPalette,
  pixelAvatarPose,
  pixelHoldAt,
  pixelPartTrack,
} from "@rakazo/core";
import { PIXEL_AVATAR_DESIGNS } from "@rakazo/core/pixel-avatars";
import type { ReactNode } from "react";
import { useId, useMemo } from "react";
import type { SharedValue } from "react-native-reanimated";
import Animated, { useAnimatedProps, useReducedMotion } from "react-native-reanimated";
import Svg, { ClipPath, Defs, G, Path, Rect, Text } from "react-native-svg";
import { useAvatarOnScreen } from "../../lib/bots/avatar-life";
import { useLogoAvatarClock } from "../../lib/bots/logo-avatar-clock";

const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedRect = Animated.createAnimatedComponent(Rect);
const MONO = "Menlo";

type Palette = Record<PixelInk, string>;
interface Motion {
  design: PixelAvatarDesign;
  pose: ReturnType<typeof pixelAvatarPose>;
  clock: SharedValue<number>;
  /** Milliseconds this bot's loops are shifted by, or null while the avatar holds still. */
  offset: number | null;
  palette: Palette;
}

/** Native renderer for the pixel sets, stepped on the shared avatar clock. */
export function PixelAvatar({
  set,
  color,
  identity,
  size,
  activity,
  motion,
}: {
  set: PixelBotAvatarSet;
  color: string;
  identity?: string;
  size: number;
  activity: LogoAvatarActivity;
  motion: AvatarMotionMode;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const design = PIXEL_AVATAR_DESIGNS[set];
  const palette = useMemo(() => pixelAvatarPalette(color), [color]);
  const reduced = useReducedMotion();
  const onScreen = useAvatarOnScreen();
  const canMove = size >= 24 && motion !== "static" && (motion !== "lazy" || activity !== "idle");
  const moving = canMove && onScreen && !reduced;
  const clock = useLogoAvatarClock(moving);
  const context: Motion = {
    design,
    pose: pixelAvatarPose(activity),
    clock,
    offset: moving ? avatarPhaseMs(avatarIdentitySeed(identity || color)) : null,
    palette,
  };
  const [x, y, w, h] = design.box;
  const clips = useMemo(() => clipPaths(design.nodes, "n"), [design]);
  return (
    <Svg width={size} height={size} viewBox={`${x} ${y} ${w} ${h}`} accessible={false}>
      <Defs>
        <ClipPath id={`plate-${uid}`}>
          <Rect x={x} y={y} width={w} height={h} rx={design.rx} />
        </ClipPath>
        {clips.map(([key, d]) => (
          <ClipPath key={key} id={`${uid}-${key}`}>
            <Path d={d} />
          </ClipPath>
        ))}
      </Defs>
      <G clipPath={`url(#plate-${uid})`}>
        <Rect x={x} y={y} width={w} height={h} fill={palette.plate} />
        <Nodes nodes={design.nodes} path="n" uid={uid} motion={context} />
      </G>
    </Svg>
  );
}

function clipPaths(nodes: readonly PixelNode[], path: string): [string, string][] {
  return nodes.flatMap((node, index) => {
    if (node.kind !== "group") return [];
    const key = `${path}-${index}`;
    return [
      ...(node.clip ? [[key, node.clip] as [string, string]] : []),
      ...clipPaths(node.children, key),
    ];
  });
}

function Nodes({
  nodes,
  path,
  uid,
  motion,
  font,
}: {
  nodes: readonly PixelNode[];
  path: string;
  uid: string;
  motion: Motion;
  font?: { size: number; weight: number };
}): ReactNode {
  return nodes.map((node, index) => {
    const key = `${path}-${index}`;
    const spec = "part" in node && node.part ? motion.design.parts[node.part] : undefined;
    if (!spec)
      return <Leaf key={key} node={node} path={key} uid={uid} motion={motion} font={font} />;
    return (
      <Part
        key={key}
        track={pixelPartTrack(spec, motion.pose)}
        motion={motion}
        node={node}
        path={key}
        uid={uid}
        font={font}
      />
    );
  });
}

/** An animated part: its group moves and fades, and a tinted shape changes colour. */
function Part({
  track,
  motion,
  node,
  path,
  uid,
  font,
}: {
  track: PixelTrack;
  motion: Motion;
  node: PixelNode;
  path: string;
  uid: string;
  font?: { size: number; weight: number };
}) {
  const { clock, offset, palette } = motion;
  const tints = track.holds.some((hold) => hold.ink !== undefined);
  const frame = useAnimatedProps(() => {
    const hold = pixelHoldAt(track, offset === null ? 0 : clock.value + offset);
    return { opacity: hold.o ?? 1, matrix: [1, 0, 0, 1, hold.x ?? 0, hold.y ?? 0] };
  });
  const tint = useAnimatedProps(() => {
    const hold = pixelHoldAt(track, offset === null ? 0 : clock.value + offset);
    return { fill: hold.ink ? palette[hold.ink] : undefined };
  });
  return (
    <AnimatedG animatedProps={frame}>
      {tints && (node.kind === "path" || node.kind === "rect") ? (
        node.kind === "path" ? (
          <AnimatedPath d={node.d} opacity={node.opacity} animatedProps={tint} />
        ) : (
          <AnimatedRect
            x={node.x}
            y={node.y}
            width={node.w}
            height={node.h}
            opacity={node.opacity}
            animatedProps={tint}
          />
        )
      ) : (
        <Leaf node={node} path={path} uid={uid} motion={motion} font={font} />
      )}
    </AnimatedG>
  );
}

function Leaf({
  node,
  path,
  uid,
  motion,
  font,
}: {
  node: PixelNode;
  path: string;
  uid: string;
  motion: Motion;
  font?: { size: number; weight: number };
}): ReactNode {
  const { palette } = motion;
  if (node.kind === "path")
    return <Path d={node.d} fill={palette[node.ink]} opacity={node.opacity} />;
  if (node.kind === "rect")
    return (
      <Rect
        x={node.x}
        y={node.y}
        width={node.w}
        height={node.h}
        fill={node.ink ? palette[node.ink] : undefined}
        opacity={node.opacity}
      />
    );
  if (node.kind === "text")
    return (
      <Text
        x={node.x}
        y={node.y}
        fill={palette[node.ink]}
        textAnchor="middle"
        fontFamily={MONO}
        fontSize={font?.size}
        fontWeight={font ? String(font.weight) : undefined}
      >
        {node.text}
      </Text>
    );
  return (
    <G
      fill={node.ink ? palette[node.ink] : undefined}
      opacity={node.opacity}
      clipPath={node.clip ? `url(#${uid}-${path})` : undefined}
    >
      <Nodes nodes={node.children} path={path} uid={uid} motion={motion} font={node.font ?? font} />
    </G>
  );
}
