import { OPERATOR_BOT_AVATAR_SETS } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  easeOperatorWeights,
  OPERATOR_AVATAR_SIZE,
  operatorAvatarPaths,
  operatorAvatarSvg,
  operatorPoseWeights,
  renderOperatorAvatar,
} from "./operator-avatar.js";

const RED = "#FF3E51";
const frame = (
  set: (typeof OPERATOR_BOT_AVATAR_SETS)[number],
  pose: "idle" | "look" | "work",
  seconds: number,
) => renderOperatorAvatar({ set, color: RED, seconds, weights: operatorPoseWeights(pose) });
const differing = (a: Uint32Array, b: Uint32Array) =>
  a.reduce((count, value, index) => count + (value === b[index] ? 0 : 1), 0);
/** The packed form of a pure colour, as `ImageData` holds it on a little-endian machine. */
const packed = (hex: string) =>
  Number.parseInt(`ff${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`, 16);

describe("operator avatars", () => {
  it.each([...OPERATOR_BOT_AVATAR_SETS])(
    "fills every pixel of %s and repeats it exactly",
    (set) => {
      for (const pose of ["idle", "look", "work"] as const) {
        const first = frame(set, pose, 12.5).slice();
        expect(first).toHaveLength(OPERATOR_AVATAR_SIZE * OPERATOR_AVATAR_SIZE);
        expect(first.every((value) => value >>> 24 === 255)).toBe(true);
        frame("mute", "work", 99);
        expect(frame(set, pose, 12.5)).toEqual(first);
      }
    },
  );

  it.each([...OPERATOR_BOT_AVATAR_SETS])("moves %s and shows what it is doing", (set) => {
    const idle = frame(set, "idle", 10).slice();
    expect(differing(idle, frame(set, "idle", 10 + 1 / 60))).toBeGreaterThan(0);
    expect(differing(idle, frame(set, "look", 10))).toBeGreaterThan(80);
    // The keyboard and typing hands rise along the bottom while the bot works.
    const work = frame(set, "work", 10);
    expect(differing(idle.subarray(56 * 64), work.subarray(56 * 64))).toBeGreaterThan(150);
  });

  it("draws the four designs differently, in the bot's own colour", () => {
    const [first, ...rest] = OPERATOR_BOT_AVATAR_SETS.map((set) => frame(set, "idle", 10).slice());
    for (const other of rest) expect(differing(first!, other)).toBeGreaterThan(200);
    const green = renderOperatorAvatar({
      set: "nullface",
      color: "#00C972",
      seconds: 10,
      weights: operatorPoseWeights("idle"),
    });
    expect(green).toContain(packed("#00c972"));
    expect(green).not.toContain(packed(RED));
  });

  it("reads a three digit colour as its six digit form", () => {
    const at = (color: string) =>
      renderOperatorAvatar({
        set: "grin",
        color,
        seconds: 3,
        weights: operatorPoseWeights("idle"),
      }).slice();
    expect(at("#f0a")).toEqual(at("#ff00aa"));
  });

  it("eases towards a new pose instead of jumping", () => {
    let weights = operatorPoseWeights("idle");
    weights = easeOperatorWeights(weights, "work", 1 / 60);
    expect(weights.work).toBeGreaterThan(0);
    expect(weights.work).toBeLessThan(0.5);
    for (let step = 0; step < 120; step++) weights = easeOperatorWeights(weights, "work", 1 / 60);
    expect(weights.work).toBeCloseTo(1, 3);
    expect(weights.idle).toBeCloseTo(0, 3);
  });

  it.each([...OPERATOR_BOT_AVATAR_SETS])("offers %s as a light still drawing", (set) => {
    const paths = operatorAvatarPaths(set, RED);
    expect(paths.length).toBeLessThanOrEqual(48);
    expect(paths.map((path) => path.fill)).toContain("#ff3e51");
    const svg = operatorAvatarSvg(set, RED);
    expect(svg).toMatch(
      /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="96" height="96" viewBox="0 0 64 64"/,
    );
    expect(svg.length).toBeLessThan(24_000);
    expect(operatorAvatarSvg(set, RED)).toBe(svg);
  });
});
