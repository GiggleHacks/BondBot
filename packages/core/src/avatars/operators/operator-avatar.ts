/**
 * The Operator avatars: 64 by 64 figures drawn from scratch for any moment in time, so every
 * copy of a bot looks the same however long it has been on screen. Loaded on demand through
 * `@rakazo/core/operator-avatars`.
 */
import type { OperatorBotAvatarSet } from "@rakazo/contracts";
import type { PixelPose } from "../pixel/pixel-avatar.js";
import type { OperatorDesign, OperatorMoment, OperatorWeights } from "./operator-designs.js";
import { OPERATOR_DESIGNS } from "./operator-designs.js";
import {
  BLACK,
  dither,
  glyph,
  hash,
  hex,
  mix,
  OPERATOR_AVATAR_SIZE,
  Pen,
  toHex,
  tone,
  WHITE,
} from "./operator-pen.js";

export type { OperatorWeights } from "./operator-designs.js";
export { OPERATOR_AVATAR_SIZE } from "./operator-pen.js";

const N = OPERATOR_AVATAR_SIZE;
const PIXELS = N * N;

export interface OperatorFrame {
  set: OperatorBotAvatarSet;
  /** The bot's colour, as `#rrggbb` or `#rgb`. */
  color: string;
  seconds: number;
  weights: OperatorWeights;
  /** Clock of the falling code, which a caller may run faster while the bot works. */
  codeSeconds?: number;
  /** A held pose without movement, texture or glow, for still images. */
  still?: boolean;
}

export const operatorPoseWeights = (pose: PixelPose): OperatorWeights => ({
  idle: pose === "idle" ? 1 : 0,
  look: pose === "look" ? 1 : 0,
  work: pose === "work" ? 1 : 0,
});

/** The weights `dt` seconds closer to a pose. */
export function easeOperatorWeights(
  weights: OperatorWeights,
  pose: PixelPose,
  dt: number,
): OperatorWeights {
  const target = operatorPoseWeights(pose);
  const k = 1 - Math.exp(-7 * dt);
  return {
    idle: weights.idle + (target.idle - weights.idle) * k,
    look: weights.look + (target.look - weights.look) * k,
    work: weights.work + (target.work - weights.work) * k,
  };
}

/** How fast the falling code runs for these weights. */
export const operatorCodeRate = (weights: OperatorWeights): number =>
  1 + weights.work * 2.6 + weights.look * 0.6;

/** A value that holds for `period` seconds, then eases to the next one. */
function stepped(t: number, period: number, rate: number, goal: (index: number) => number) {
  const index = Math.floor(t / period);
  const u = t - index * period;
  const from = goal(index - 1);
  const to = goal(index);
  return { value: from + (to - from) * (1 - Math.exp(-rate * u)), from, to, u };
}

function movement(t: number, w: OperatorWeights, jerk: number) {
  const gazeX = stepped(t, 1.9, 20, (i) => (hash(i, 11) < 0.4 ? 0 : hash(i, 12) * 2 - 1)).value;
  const gazeY = stepped(t, 1.9, 20, (i) => hash(i, 13) * 0.8 - 0.4).value;
  // Heads snap to a new angle rather than drifting there.
  const head = stepped(t, 3.4, jerk > 1 ? 26 : 12, (i) =>
    hash(i, 21) < 0.45 ? 0 : (hash(i, 22) * 0.26 - 0.13) * jerk,
  );
  const tilt =
    w.idle * head.value +
    w.look * (0.11 + Math.sin(t * 1.4) * 0.03) +
    w.work * Math.sin(t * 2) * 0.012;
  const lag = w.idle * (head.from - head.to) * Math.exp(-3 * head.u) * Math.cos(7.8 * head.u);
  const gx = w.idle * gazeX + w.look * Math.sin(t * 2.3) + w.work * Math.sin(t * 4.2) * 0.7;
  const gy = w.idle * gazeY - w.look * 0.8 + w.work * 0.9;

  const blinkSlot = Math.floor(t / 3.6);
  const blinkAt = (t - blinkSlot * 3.6 - hash(blinkSlot, 31) * 3.2) / 0.17;
  const blink = blinkAt >= 0 && blinkAt < 1 ? Math.sin(blinkAt * Math.PI) : 0;

  // A short burst every few seconds.
  const glitchSlot = Math.floor(t / 6);
  const sinceGlitch = t - glitchSlot * 6 - hash(glitchSlot, 41) * 5.5;
  const glitching = sinceGlitch >= 0 && sinceGlitch < 0.07 + hash(glitchSlot, 42) * 0.15;

  return { tilt, lag, gx, gy, blink, glitching };
}

type Glow = readonly [x: number, y: number, radius: number, color: number, strength: number];

// Scratch layers, reused by every frame of every avatar.
const backdropPen = new Pen();
const figure = new Pen();
const front = new Pen();
const torn = new Uint32Array(PIXELS);

const DEEP = hex("#020204");
const HALOS = [0, 0.06, 0.13, 0.21, 0.3];
/** How strongly the glow behind the head reaches each pixel; it is the same in every frame. */
const HALO = new Float64Array(PIXELS);
for (let y = 0; y < N; y++)
  for (let x = 0; x < N; x++)
    HALO[y * N + x] = Math.max(0, 1 - Math.hypot(x - 32, (y - 27) * 1.1) / 40);

function backdrop(design: OperatorDesign, s: OperatorMoment, codeSeconds: number, flat: boolean) {
  const px = backdropPen.px;
  const base = hex(design.sky);
  if (flat) {
    px.fill(mix(base, s.acc, 0.12));
    return;
  }
  const pulse = 0.9 + Math.sin(s.t * 1.1) * 0.1;
  for (let y = 0; y < N; y++) {
    const row = mix(base, DEEP, y / N);
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      px[i] = mix(row, s.acc, tone(HALOS, (HALO[i] ?? 0) * pulse, x, y));
    }
  }
  // Falling code.
  const hot = mix(s.acc, WHITE, 0.6);
  for (let column = 0; column < 16; column++) {
    const x = column * 4 + 1;
    const speed = 5 + hash(column) * 11;
    const head = ((codeSeconds * speed + hash(column, 3) * 90) % 90) - 8;
    for (let k = 0; k < 11; k++) {
      const y = Math.floor(head) - k * 2;
      if (y < 0 || y >= N || hash(column + k, Math.floor(codeSeconds * 6 + k)) < 0.28) continue;
      const i = y * N + x;
      px[i] = mix(px[i]!, k ? s.acc : hot, (k ? 0.34 : 0.7) * (1 - k / 11));
    }
  }
}

/** Outlines the figure and lights its upper and right edges with the bot's colour. */
function composite(out: Uint32Array, s: OperatorMoment, flat: boolean) {
  out.set(backdropPen.px);
  const f = figure.px;
  const rim = mix(s.acc, WHITE, 0.15);
  const flicker = 0.75 + 0.25 * Math.sin(s.t * 23) * Math.sin(s.t * 7.3);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (f[i]) {
        let color = f[i]!;
        if (x < N - 1 && !f[i + 1]) color = mix(color, rim, 0.8);
        else if (!flat && x < N - 2 && !f[i + 2]) color = mix(color, rim, 0.3);
        else if (y > 0 && !f[i - N]) color = mix(color, rim, 0.45);
        else if (!flat && x > 0 && !f[i - 1]) color = mix(color, rim, 0.14);
        // Light from the screen the bot is working at.
        if (!flat && s.w.work > 0.02 && y > 22) {
          const light = Math.min(1, (y - 22) / 34) * s.w.work * flicker;
          if (dither(x, y) < light * 1.4) color = mix(color, s.acc, 0.2 * light);
        }
        out[i] = color;
      } else if (
        (x > 0 && f[i - 1]) ||
        (x < N - 1 && f[i + 1]) ||
        (y > 0 && f[i - N]) ||
        (y < N - 1 && f[i + N])
      ) {
        out[i] = mix(out[i]!, BLACK, 0.72);
      }
    }
}

function glow(out: Uint32Array, [x, y, radius, color, strength]: Glow) {
  for (let j = Math.floor(y - radius); j <= y + radius; j++)
    for (let i = Math.floor(x - radius); i <= x + radius; i++) {
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const q = 1 - Math.hypot(i - x, j - y) / radius;
      if (q <= 0) continue;
      const k = j * N + i;
      out[k] = mix(out[k]!, color, (Math.round(q * q * 5) / 5) * strength);
    }
}

/** The keyboard and typing hands, which rise into view while the bot works. */
function desk(out: Uint32Array, design: OperatorDesign, s: OperatorMoment, flat: boolean) {
  if (s.w.work < 0.02) return;
  front.clear(flat);
  front.oy = Math.round((1 - s.w.work) ** 2 * 16);
  front.poly(
    [
      [10, 57],
      [54, 57],
      [58, 65],
      [6, 65],
    ],
    hex("#12141b"),
  );
  front.line(10, 57, 54, 57, mix(hex("#39404f"), s.acc, 0.4));
  const lit = mix(s.acc, WHITE, 0.35);
  const key = hex("#272c38");
  for (let row = 0; row < 2; row++)
    for (let k = 0; k < 12; k++) {
      const pressed = hash(k + row * 13, Math.floor(s.t * 11)) > 0.86;
      front.rect(12 + k * 3.5 - row, 59 + row * 3, 2, 2, pressed ? lit : key);
    }
  const claw = hex("#e9e4d4");
  for (const side of [-1, 1]) {
    const x = 32 + side * 14 + Math.round(Math.sin(s.t * 3.1 + side) * 2);
    const y = 55 + Math.round(Math.max(0, Math.sin(s.t * 17 + (side > 0 ? Math.PI : 0))) * -2);
    front.ball(x, y, 5, 3.6, design.hand);
    for (let k = -2; k <= 2; k++) {
      const dip = Math.sin(s.t * 21 + k * 2.1 + side * 3) > 0.4 ? 1 : 0;
      front.rect(x + k * 2, y + 2, 1, 3 + dip, design.hand[1]!);
      if (design.claws) front.set(x + k * 2, y + 5 + dip, claw);
    }
  }
  for (let i = 0; i < PIXELS; i++) if (front.px[i]) out[i] = front.px[i]!;
}

/** Symbols that circle the head while the bot thinks. */
function thoughts(out: Uint32Array, s: OperatorMoment, flat: boolean) {
  if (s.w.look < 0.05) return;
  const characters = "?01#$%";
  for (let k = 0; k < 3; k++) {
    const angle = s.t * 1.9 + (k * Math.PI * 2) / 3;
    const x = Math.round(32 + Math.cos(angle) * 25);
    const y = Math.round(9 + Math.sin(angle) * 5);
    const character = characters[Math.floor(hash(k, Math.floor(s.t * 5)) * characters.length)]!;
    const near = 0.55 + Math.sin(angle) * 0.45;
    front.clear(flat);
    glyph(front, x - 1, y - 2, character, mix(s.acc, WHITE, near * 0.75));
    if (!flat) glow(out, [x, y, 6, s.acc, 0.4 * s.w.look]);
    const visibility = flat ? 1 : s.w.look * (0.45 + near * 0.55);
    for (let i = 0; i < PIXELS; i++)
      if (front.px[i]) out[i] = mix(out[i]!, front.px[i]!, visibility);
  }
}

/** Torn rows with the colour channels pulled apart. */
function glitch(out: Uint32Array, s: OperatorMoment) {
  if (!s.glitching) return;
  torn.set(out);
  const seed = Math.floor(s.t * 28);
  for (let band = 0; band < 5; band++) {
    const top = Math.floor(hash(seed, band) * N);
    const height = 1 + Math.floor(hash(band, seed) * 5);
    const shift = Math.round((hash(seed + 7, band) - 0.5) * 12);
    for (let y = top; y < Math.min(N, top + height); y++)
      for (let x = 0; x < N; x++) {
        const from = torn[y * N + ((x - shift + N) % N)]!;
        const split = torn[y * N + ((x - shift + 3 + N) % N)]!;
        out[y * N + x] = ((from & 0xffffff00) | (split & 255)) >>> 0;
      }
  }
}

/** The moment still images hold: eyes open, face showing. */
const STILL_SECONDS = 1.2;

/** Draws one frame into `out`, row by row from the top left. */
export function renderOperatorAvatar(
  frame: OperatorFrame,
  out: Uint32Array = new Uint32Array(PIXELS),
): Uint32Array {
  const design = OPERATOR_DESIGNS[frame.set];
  const w = frame.weights;
  const flat = frame.still ?? false;
  // A still holds one moment, whatever the clock says, so it never catches a blink or a hidden face.
  const t = flat ? STILL_SECONDS : frame.seconds;
  const moved = movement(t, w, design.jerk);
  const pose = flat
    ? { tilt: w.look * 0.11, lag: 0, gx: 0, gy: w.work - w.look, blink: 0, glitching: false }
    : moved;
  const glows: Glow[] = [];
  const headX = Math.round(pose.gx * 0.8);
  const breathe = !flat && Math.sin(t * 1.8) > 0.35 ? -1 : 0;
  const bob = Math.round(w.work * 2 + (!flat && w.work > 0.5 ? Math.max(0, Math.sin(t * 8)) : 0));
  const headY = breathe + bob;
  const moment: OperatorMoment = {
    t,
    w,
    acc: hex(frame.color),
    blink: pose.blink,
    lag: pose.lag,
    lx: Math.round(pose.gx * 1.5),
    ly: Math.round(pose.gy),
    glitching: pose.glitching,
    emit: (x, y, radius, color, strength) => {
      glows.push([x + headX + pose.tilt * (figure.pivot - y), y + headY, radius, color, strength]);
    },
  };

  figure.clear(flat);
  design.body(figure, moment);
  figure.ox = headX;
  figure.oy = headY;
  figure.tilt = pose.tilt;
  design.head(figure, moment);

  backdrop(design, moment, frame.codeSeconds ?? t, flat);
  composite(out, moment, flat);
  if (!flat) for (const queued of glows) glow(out, queued);
  desk(out, design, moment, flat);
  thoughts(out, moment, flat);
  glitch(out, moment);
  return out;
}

export interface OperatorPath {
  fill: string;
  d: string;
}

const stills = new Map<string, readonly OperatorPath[]>();
const MAX_STILLS = 200;

/** A still drawing as one path per colour, backdrop first. */
export function operatorAvatarPaths(
  set: OperatorBotAvatarSet,
  color: string,
  pose: PixelPose = "idle",
): readonly OperatorPath[] {
  const key = `${set} ${color.toLowerCase()} ${pose}`;
  const cached = stills.get(key);
  if (cached) return cached;
  const px = renderOperatorAvatar({
    set,
    color,
    seconds: STILL_SECONDS,
    weights: operatorPoseWeights(pose),
    still: true,
  });
  const sky = backdropPen.px[0]!;
  const runs = new Map<number, string>();
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; ) {
      const value = px[y * N + x]!;
      let end = x + 1;
      while (end < N && px[y * N + end] === value) end++;
      if (value !== sky)
        runs.set(value, `${runs.get(value) ?? ""}M${x} ${y}h${end - x}v1h${x - end}z`);
      x = end;
    }
  const paths = [
    { fill: toHex(sky), d: `M0 0h${N}v${N}H0z` },
    ...[...runs].map(([value, d]) => ({ fill: toHex(value), d })),
  ];
  if (stills.size >= MAX_STILLS) stills.delete(stills.keys().next().value!);
  stills.set(key, paths);
  return paths;
}

/** A still portrait as a standalone SVG document, for notifications. */
export function operatorAvatarSvg(set: OperatorBotAvatarSet, color: string): string {
  const paths = operatorAvatarPaths(set, color)
    .map(({ fill, d }) => `<path fill="${fill}" d="${d}"/>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 ${N} ${N}" shape-rendering="crispEdges">${paths}</svg>`;
}
