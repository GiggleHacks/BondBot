import { PIXEL_BOT_AVATAR_SETS, resolveBotAvatarSet } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { botAvatarActivity } from "../logo-avatar-activity.js";
import type { PixelNode } from "./pixel-avatar.js";
import {
  PIXEL_POSES,
  pixelAvatarCss,
  pixelAvatarPose,
  pixelHoldAt,
  pixelPartTrack,
} from "./pixel-avatar.js";
import { PIXEL_AVATAR_DESIGNS } from "./pixel-designs.js";

function partsIn(nodes: readonly PixelNode[]): string[] {
  return nodes.flatMap((node) => [
    ...("part" in node && node.part ? [node.part] : []),
    ...(node.kind === "group" ? partsIn(node.children) : []),
  ]);
}

describe("pixel avatars", () => {
  it("holds each value until the next hold, looping", () => {
    const track = {
      dur: 1000,
      holds: [
        { t: 0, x: 0 },
        { t: 400, x: 1 },
      ],
    };
    expect(pixelHoldAt(track, 399).x).toBe(0);
    expect(pixelHoldAt(track, 400).x).toBe(1);
    expect(pixelHoldAt(track, 1399).x).toBe(0);
  });

  it("animates exactly the parts each design draws, from the start of every loop", () => {
    for (const set of PIXEL_BOT_AVATAR_SETS) {
      const design = PIXEL_AVATAR_DESIGNS[set];
      expect(new Set(partsIn(design.nodes)), set).toEqual(new Set(Object.keys(design.parts)));
      for (const part of Object.values(design.parts))
        for (const pose of PIXEL_POSES) {
          const { dur, holds } = pixelPartTrack(part, pose);
          expect(holds[0]?.t, set).toBe(0);
          expect(
            holds.every((hold) => hold.t < dur),
            set,
          ).toBe(true);
        }
      expect(pixelAvatarCss(design)).toContain(`.pxa-${set}[data-motion="true"][data-pose="work"]`);
    }
  });

  it("is a set bots keep and act their activity out in", () => {
    expect(resolveBotAvatarSet("wraith")).toBe("wraith");
    expect(botAvatarActivity({ avatarSet: "wraith", color: "#2A92FE" }, "writing")).toBe("writing");
    expect(botAvatarActivity({ avatarSet: "wraith", color: "#2A92FE::shape_1" }, "writing")).toBe(
      "idle",
    );
    expect(pixelAvatarPose("thinking")).toBe("look");
    expect(pixelAvatarPose("computer")).toBe("work");
    expect(pixelAvatarPose("waiting")).toBe("idle");
  });
});
