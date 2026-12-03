import type { OperatorBotAvatarSet } from "@rakazo/contracts";
import { parseBotAvatarValue } from "@rakazo/contracts";
import type { LogoAvatarActivity } from "@rakazo/core";
import { pixelAvatarPose, resolvePersonaColorDef } from "@rakazo/core";
import { operatorAvatarPaths } from "@rakazo/core/operator-avatars";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";

/** An Operator figure on native: a still drawing of what the bot is doing. */
export function OperatorAvatar({
  set,
  color,
  identity,
  size,
  activity,
}: {
  set: OperatorBotAvatarSet;
  color: string;
  identity?: string;
  size: number;
  activity: LogoAvatarActivity;
}) {
  const parsed = parseBotAvatarValue(color);
  const { hex } = resolvePersonaColorDef(
    identity || "agent",
    "color" in parsed ? parsed.color : color,
  );
  return (
    <View style={{ width: size, height: size, borderRadius: size / 5, overflow: "hidden" }}>
      <Svg width={size} height={size} viewBox="0 0 64 64" accessible={false}>
        {operatorAvatarPaths(set, hex, pixelAvatarPose(activity)).map(({ fill, d }) => (
          <Path key={fill} fill={fill} d={d} />
        ))}
      </Svg>
    </View>
  );
}
