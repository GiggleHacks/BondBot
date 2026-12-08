import type { CharacterBotAvatarSet } from "@rakazo/contracts";
import { parseBotAvatarValue } from "@rakazo/contracts";
import type { AvatarMotionMode, LogoAvatarActivity } from "@rakazo/core";
import { resolvePersonaColorDef } from "@rakazo/core";
import type { CharacterGradient, CharacterSvgNode } from "@rakazo/core/character-avatars";
import { CHARACTER_AVATAR_VIEWBOX, characterAvatarArt } from "@rakazo/core/character-avatars";
import type { ReactNode } from "react";
import { useId, useMemo } from "react";
import { View } from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { useMobileTokens } from "../../lib/native/native";

/** Native renderer for the original-inspired character avatar sets. */
export function CharacterAvatar({
  set,
  color,
  identity,
  size,
}: {
  set: CharacterBotAvatarSet;
  color: string;
  identity?: string;
  size: number;
  activity: LogoAvatarActivity;
  motion?: AvatarMotionMode;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tokens = useMobileTokens();
  const parsed = parseBotAvatarValue(color);
  const { hex } = resolvePersonaColorDef(
    identity || "agent",
    "color" in parsed ? parsed.color : color,
  );
  const art = useMemo(
    () => characterAvatarArt(set, hex, uid, { page: tokens }),
    [set, hex, uid, tokens],
  );
  const eyeRadius = Math.min(art.eyes.width, art.eyes.height) * 0.45;
  const eyeGlintRadius = Math.max(1.2, art.eyes.width * 0.18);

  return (
    <View style={{ width: size, height: size, borderRadius: size / 4, overflow: "hidden" }}>
      <Svg width={size} height={size} viewBox={CHARACTER_AVATAR_VIEWBOX} accessible={false}>
        <Defs>
          <ClipPath id={`char-plate-${uid}`}>
            <Rect x={2} y={2} width={96} height={96} rx={24} />
          </ClipPath>
          {art.gradients.map((grad) => (
            <GradientDef key={grad.id} gradient={grad} />
          ))}
        </Defs>
        <G clipPath={`url(#char-plate-${uid})`}>
          <Rect
            x={2}
            y={2}
            width={96}
            height={96}
            rx={24}
            fill={tokens.sidebar}
            stroke={tokens.border}
            strokeWidth={1.5}
          />
          <Nodes nodes={art.back} prefix={`b-${uid}`} />
          <Nodes nodes={art.body} prefix={`m-${uid}`} />
          {art.eyes.width > 0 && art.eyes.height > 0 ? (
            <>
              <Rect
                x={art.eyes.lx - art.eyes.width / 2}
                y={art.eyes.cy - art.eyes.height / 2}
                width={art.eyes.width}
                height={art.eyes.height}
                rx={eyeRadius}
                fill={art.eyes.ink}
              />
              <Rect
                x={art.eyes.rx - art.eyes.width / 2}
                y={art.eyes.cy - art.eyes.height / 2}
                width={art.eyes.width}
                height={art.eyes.height}
                rx={eyeRadius}
                fill={art.eyes.ink}
              />
              {art.eyes.glint ? (
                <>
                  <Circle
                    cx={art.eyes.lx - art.eyes.width * 0.16}
                    cy={art.eyes.cy - art.eyes.height * 0.24}
                    r={eyeGlintRadius}
                    fill={art.eyes.glintInk}
                    opacity={art.eyes.glintOpacity}
                  />
                  <Circle
                    cx={art.eyes.rx - art.eyes.width * 0.16}
                    cy={art.eyes.cy - art.eyes.height * 0.24}
                    r={eyeGlintRadius}
                    fill={art.eyes.glintInk}
                    opacity={art.eyes.glintOpacity}
                  />
                </>
              ) : null}
            </>
          ) : null}
          <Nodes nodes={art.eyeExtras} prefix={`e-${uid}`} />
          <Nodes nodes={art.front} prefix={`f-${uid}`} />
        </G>
      </Svg>
    </View>
  );
}

function GradientDef({ gradient }: { gradient: CharacterGradient }) {
  if (gradient.kind === "radial") {
    return (
      <RadialGradient id={gradient.id} cx={gradient.cx} cy={gradient.cy} r={gradient.r}>
        {gradient.stops.map((stop, idx) => (
          <Stop
            key={`${gradient.id}-s-${idx}`}
            offset={stop.offset}
            stopColor={stop.color}
            stopOpacity={stop.opacity}
          />
        ))}
      </RadialGradient>
    );
  }
  return (
    <LinearGradient
      id={gradient.id}
      x1={gradient.x1}
      y1={gradient.y1}
      x2={gradient.x2}
      y2={gradient.y2}
    >
      {gradient.stops.map((stop, idx) => (
        <Stop
          key={`${gradient.id}-s-${idx}`}
          offset={stop.offset}
          stopColor={stop.color}
          stopOpacity={stop.opacity}
        />
      ))}
    </LinearGradient>
  );
}

function Nodes({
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
        <Path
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
        <Rect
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
        <Circle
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
        <Ellipse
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
      <G
        key={key}
        fill={node.fill}
        stroke={node.stroke}
        strokeWidth={node.strokeWidth}
        strokeLinecap={node.strokeLinecap}
        opacity={node.opacity}
        transform={node.transform}
      >
        <Nodes nodes={node.children} prefix={key} />
      </G>
    );
  });
}
