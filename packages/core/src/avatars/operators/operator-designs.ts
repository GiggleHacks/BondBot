import type { OperatorBotAvatarSet } from "@rakazo/contracts";
import type { Pen, Ramp } from "./operator-pen.js";
import { glyph, hash, hex, INK, mix, ramp, sym, WHITE } from "./operator-pen.js";

/** How much of each pose is showing; the three add up to one. */
export interface OperatorWeights {
  idle: number;
  look: number;
  work: number;
}

/** One moment of the figure's movement, shared by every design. */
export interface OperatorMoment {
  t: number;
  w: OperatorWeights;
  /** The bot's own colour. */
  acc: number;
  blink: number;
  /** How far hanging things swing behind the head. */
  lag: number;
  /** Whole-pixel gaze. */
  lx: number;
  ly: number;
  glitching: boolean;
  /** Lights the area around a head position after the figure is outlined. */
  emit: (x: number, y: number, radius: number, color: number, strength: number) => void;
}

export interface OperatorDesign {
  sky: string;
  /** Shades of the typing hands. */
  hand: Ramp;
  claws?: boolean;
  /** How far and how sharply the head snaps to a new angle. */
  jerk: number;
  body: (pen: Pen, moment: OperatorMoment) => void;
  head: (pen: Pen, moment: OperatorMoment) => void;
}

const K = INK;
const CLOTH = ramp("#07090e", "#10131c", "#1b202d", "#2a3142", "#3d475c");
const GLOVE = ramp("#0b0d13", "#1c212d", "#30384a", "#48536b");
const ASH = ramp("#33343f", "#5d5f6c", "#8d8f99", "#bdbec4", "#e3e3e6");
const CASE = ramp("#1b1a17", "#34312a", "#555043", "#79725f", "#9c9479");
const PLATE = ramp("#05060a", "#0b0d14", "#141824", "#222839");

const HOOD = sym([
  [32, 3],
  [24, 4],
  [17, 9],
  [13, 17],
  [11, 28],
  [12, 40],
  [16, 51],
  [21, 55],
]);
const OPENING = sym([
  [32, 11],
  [26, 12],
  [22, 16],
  [19, 24],
  [19, 35],
  [22, 43],
  [26, 48],
]);
const SHOULDERS = sym([
  [23, 44],
  [13, 48],
  [6, 55],
  [3, 66],
]);

const clothAt = (pen: Pen, x: number, y: number) => {
  const grain = pen.flat ? 0 : (hash(x >> 1, y >> 1) - 0.5) * 0.12;
  return pen.tone(CLOTH, 0.78 - (x - 8) / 90 - (y - 6) / 110 + grain, x, y);
};
// The cloth is the same in every frame, so each pixel's shade is worked out once per style.
const CLOTH_SIDE = 80;
const CLOTH_MARGIN = 8;
const clothShades = [
  new Uint32Array(CLOTH_SIDE * CLOTH_SIDE),
  new Uint32Array(CLOTH_SIDE * CLOTH_SIDE),
] as const;
const cloth = (pen: Pen) => {
  const shades = clothShades[pen.flat ? 1 : 0];
  return (x: number, y: number) => {
    const column = x + CLOTH_MARGIN;
    const row = y + CLOTH_MARGIN;
    if (column < 0 || row < 0 || column >= CLOTH_SIDE || row >= CLOTH_SIDE) {
      return clothAt(pen, x, y);
    }
    const i = row * CLOTH_SIDE + column;
    const known = shades[i];
    if (known) return known;
    const shade = clothAt(pen, x, y);
    shades[i] = shade;
    return shade;
  };
};

function hoodie(pen: Pen, s: OperatorMoment, strings = true) {
  pen.poly(SHOULDERS, cloth(pen));
  pen.line(14, 66, 19, 53, CLOTH[0]!);
  pen.line(50, 66, 45, 53, CLOTH[0]!);
  pen.poly(
    [
      [23, 47],
      [41, 47],
      [32, 60],
    ],
    CLOTH[0]!,
  );
  if (!strings) return;
  for (const [x, side] of [
    [27, -1],
    [36, 1],
  ] as const) {
    const swing = Math.round(Math.sin(s.t * 2.1 + side) * 1.4 + s.lag * 3);
    pen.curve(x, 49, x, 55, x + swing, 60, hex("#aab0bd"));
    pen.rect(x + swing, 60, 2, 3, s.acc);
  }
}

/** The back of the hood and the shadow inside it. */
function hoodBack(pen: Pen) {
  const shadow = [K, hex("#07090f"), hex("#0d1019")];
  pen.poly(HOOD, cloth(pen));
  pen.poly(OPENING, (x, y) => pen.tone(shadow, (y - 20) / 40, x, y));
}

/** The hood's front edge, drawn over the face. */
function hoodRim(pen: Pen, s: OperatorMoment) {
  pen.poly(HOOD, cloth(pen), OPENING);
  OPENING.forEach(([x0, y0], index) => {
    const [x1, y1] = OPENING[(index + 1) % OPENING.length]!;
    pen.line(x0, y0, x1, y1, y0 > 40 ? CLOTH[0]! : mix(CLOTH[0]!, s.acc, 0.45));
  });
  pen.line(32, 3, 32, 10, CLOTH[0]!);
  pen.curve(16, 20, 19, 9, 29, 6, CLOTH.at(-1)!);
}

/** There is no face under the hood, and sometimes there are more eyes than there should be. */
const nullface: OperatorDesign = {
  sky: "#0b0508",
  hand: GLOVE,
  claws: true,
  jerk: 1,
  body: (pen, s) => hoodie(pen, s),
  head: (pen, s) => {
    hoodBack(pen);
    pen.poly(OPENING, K);
    for (const side of [-1, 1]) {
      const x = 32 + side * 6 + s.lx;
      const y = 28 + s.ly;
      const open = 1 - s.blink;
      if (open > 0.3) {
        const rows =
          side < 0
            ? ["aa....", ".aaaa.", "..awaa", "...aa."]
            : ["....aa", ".aaaa.", "aawa..", ".aa..."];
        pen.map(x - 3, y - 1, rows, { a: s.acc, w: WHITE });
        s.emit(x, y + 1, 9, s.acc, 0.55 * open);
      } else pen.rect(x - 2, y + 1, 5, 1, s.acc);
    }
    // Extra pairs surface in the dark, mostly while it thinks.
    for (let k = 0; k < 4; k++) {
      const cycle = Math.floor(s.t * 0.7 + k * 0.31);
      const phase = (s.t * 0.7 + k * 0.31) % 1;
      if (hash(cycle, k) > 0.18 + s.w.look * 0.8 || phase > 0.55) continue;
      const x = 23 + Math.floor(hash(k, cycle) * 15);
      const y = [17, 36, 41, 20][k]!;
      pen.set(x, y, s.acc);
      pen.set(x + 3, y, s.acc);
      s.emit(x + 1, y, 4, s.acc, 0.35);
    }
    if (s.w.work > 0.2)
      for (let x = 24; x <= 40; x++) {
        const reach = (1 - Math.abs(x - 32) / 10) * s.w.work;
        const h = Math.round(Math.abs(Math.sin(x * 1.7 + s.t * 19)) * 3 * reach);
        pen.rect(x, 40 - h, 1, h * 2 + 1, mix(s.acc, K, 0.25));
      }
    if (!pen.flat)
      for (let k = 0; k < 10; k++) {
        const u = (s.t * (0.14 + hash(k) * 0.2) + hash(k, 2)) % 1;
        pen.set(
          22 + hash(k, 5) * 20 + Math.sin(u * 8 + k) * 2,
          47 - u * 36,
          mix(K, s.acc, (1 - u) * 0.8),
        );
      }
    hoodRim(pen, s);
  },
};

/** A cracked white mask with a stitched smile that is slightly too wide. */
const grin: OperatorDesign = {
  sky: "#07080d",
  hand: GLOVE,
  jerk: 1.4,
  body: (pen, s) => hoodie(pen, s),
  head: (pen, s) => {
    hoodBack(pen);
    const mask = sym([
      [32, 14],
      [25, 16],
      [22, 22],
      [22, 33],
      [25, 41],
      [29, 46],
    ]);
    pen.poly(mask, (x, y) => pen.tone(ASH, 1.12 - Math.hypot((x - 27) / 20, (y - 22) / 28), x, y));
    for (const side of [-1, 1]) {
      const x = 32 + side * 5;
      pen.poly(
        [
          [x - 4 * side, 28],
          [x + 4 * side, 23],
          [x + 4 * side, 28],
          [x + side, 31],
          [x - 3 * side, 31],
        ],
        K,
      );
      if (s.blink >= 0.5) continue;
      const px = x + s.lx;
      const py = 28 + s.ly;
      pen.rect(px - 1, py - 1, 2, 2, s.acc);
      pen.set(px, py - 1, WHITE);
      s.emit(px, py, 6, s.acc, 0.6);
    }
    pen.line(23, 20, 29, 25, ASH[3]!);
    pen.line(41, 20, 35, 25, ASH[3]!);
    const wide = Math.round(s.w.work * Math.abs(Math.sin(s.t * 9)) * 2 + s.w.look);
    pen.poly(
      [
        [24, 34],
        [28, 37],
        [32, 38],
        [36, 37],
        [40, 34],
        [37, 40 + wide],
        [32, 42 + wide],
        [27, 40 + wide],
      ],
      K,
    );
    for (let x = 27; x <= 37; x += 2) {
      const outer = Math.abs(x - 32) > 3;
      pen.rect(x, 37 + (outer ? 0 : 1), 1, 2, ASH[4]!);
      pen.rect(x, 40 + wide - (outer ? 1 : 0), 1, 1, ASH[3]!);
    }
    pen.line(23, 33, 25, 36, K);
    pen.line(41, 33, 39, 36, K);
    pen.line(36, 14, 34, 19, ASH[0]!);
    pen.line(34, 19, 37, 22, ASH[0]!);
    pen.line(37, 22, 36, 24, ASH[0]!);
    pen.line(38, 31, 38, 33 + (s.t % 6 > 3 ? 2 : 0), mix(s.acc, K, 0.35));
    hoodRim(pen, s);
  },
};

/** A hoodie wearing an old monitor, with a face that shows up in the static. */
const deadair: OperatorDesign = {
  sky: "#07080d",
  hand: GLOVE,
  jerk: 1.2,
  body: (pen, s) => hoodie(pen, s, false),
  head: (pen, s) => {
    const lean = Math.round(s.lag * 22);
    pen.line(25, 12, 18 + lean, 2, CASE[2]!);
    pen.line(39, 12, 47 + lean, 3, CASE[2]!);
    pen.rect(17 + lean, 1, 2, 2, s.acc);
    pen.rect(47 + lean, 2, 2, 2, s.acc);
    const shell = sym([
      [32, 10],
      [16, 11],
      [13, 14],
      [13, 43],
      [16, 46],
      [26, 47],
    ]);
    pen.poly(shell, (x, y) => pen.tone(CASE, 0.85 - (x - 13) / 80 - (y - 10) / 70, x, y));
    pen.line(16, 11, 47, 11, CASE[4]!);
    pen.rect(16, 15, 32, 25, K);
    const dark = mix(s.acc, K, 0.88);
    const grainFrame = Math.floor(s.t * 30);
    for (let y = 17; y < 38; y++) {
      const roll = Math.max(0, 1 - Math.abs(y - (17 + ((s.t * 13) % 34))) / 4);
      for (let x = 18; x < 46; x++)
        pen.set(
          x,
          y,
          pen.flat ? dark : mix(dark, s.acc, hash(x + grainFrame, y) * 0.22 + roll * 0.22),
        );
    }
    const lit = mix(s.acc, WHITE, 0.45);
    if (s.w.work > 0.5) {
      const characters = "01#$%/<>_!";
      for (let r = 0; r < 4; r++) {
        const row = Math.floor(s.t * 8) + r;
        for (let c = 0; c < 6; c++) {
          if (hash(row, c) <= 0.25) continue;
          const character = characters[Math.floor(hash(c, row) * characters.length)]!;
          glyph(pen, 19 + c * 4, 18 + r * 5, character, r === 3 ? lit : s.acc);
        }
      }
    } else if (s.w.look > 0.5) {
      for (let k = 0; k < 8; k++) {
        const angle = (k / 8) * Math.PI * 2;
        const age = (Math.floor(s.t * 11) - k) & 7;
        pen.rect(31 + Math.cos(angle) * 7, 26 + Math.sin(angle) * 7, 2, 2, mix(lit, dark, age / 8));
      }
    } else if (s.t % 7 < 5.6 || s.glitching) {
      const h = s.blink > 0.5 ? 1 : 5;
      const eyeY = 21 + s.ly + (5 - h) / 2;
      pen.rect(23 + s.lx, eyeY, 4, h, lit);
      pen.rect(37 + s.lx, eyeY, 4, h, lit);
      for (let x = 22; x <= 41; x++) {
        const y = 31 + (Math.abs(x - 31.5) > 7 ? -1 : 0) + ((x >> 1) % 2);
        pen.set(x + s.lx, y + s.ly, lit);
        pen.set(x + s.lx, y + s.ly + 1, s.acc);
      }
    }
    if (!pen.flat)
      for (let y = 17; y < 38; y += 2) for (let x = 18; x < 46; x++) pen.blend(x, y, K, 0.35);
    pen.line(18, 17, 24, 17, mix(s.acc, WHITE, 0.3));
    for (let x = 17; x < 28; x += 2) pen.rect(x, 42, 1, 3, CASE[0]!);
    pen.oval(41, 43, 2, 2, CASE[0]!);
    pen.rect(45, 42, 1, 2, Math.sin(s.t * 5) > 0 ? hex("#ff4438") : CASE[1]!);
    s.emit(32, 27, 21, s.acc, 0.22);
  },
};

/** A black faceplate that only speaks in LEDs. */
const mute: OperatorDesign = {
  sky: "#07080d",
  hand: GLOVE,
  jerk: 1,
  body: (pen, s) => hoodie(pen, s),
  head: (pen, s) => {
    hoodBack(pen);
    const plate = sym([
      [32, 15],
      [24, 16],
      [21, 22],
      [21, 36],
      [25, 43],
      [30, 46],
    ]);
    pen.poly(plate, (x, y) => pen.tone(PLATE, 1 - Math.hypot((x - 25) / 22, (y - 19) / 28), x, y));
    pen.curve(23, 20, 26, 16, 34, 17, hex("#5a6480"));
    if (!pen.flat)
      for (let y = 22; y <= 42; y += 2)
        for (let x = 24; x <= 40; x += 2) pen.set(x, y, mix(K, s.acc, 0.16));
    const lit = mix(s.acc, WHITE, 0.35);
    const faces = ["x", "o", "-", "^", ">", "0", "!"];
    const shown = Math.floor(s.t * (0.35 + s.w.look * 4));
    const left = faces[Math.floor(hash(shown, 4) * faces.length)]!;
    if (s.blink < 0.5) {
      glyph(pen, 24 + s.lx, 23 + s.ly, left, lit, 2);
      glyph(pen, 35 + s.lx, 23 + s.ly, left === ">" ? "<" : left, lit, 2);
    } else {
      pen.rect(24, 28, 6, 1, lit);
      pen.rect(35, 28, 6, 1, lit);
    }
    const amplitude = 0.7 + s.w.look * 1.6 + s.w.work * 3.4;
    for (let x = 24; x <= 40; x++) {
      const reach = amplitude * (1 - Math.abs(x - 32) / 9);
      const y = 38 + Math.round(Math.sin(x * 1.3 - s.t * 14) * Math.sin(x * 0.4 + s.t * 4) * reach);
      pen.set(x, y, lit);
      pen.set(x, y + 1, mix(s.acc, K, 0.3));
    }
    s.emit(28, 27, 8, s.acc, 0.25);
    s.emit(37, 27, 8, s.acc, 0.25);
    s.emit(32, 38, 11, s.acc, 0.2);
    hoodRim(pen, s);
  },
};

export const OPERATOR_DESIGNS: Readonly<Record<OperatorBotAvatarSet, OperatorDesign>> = {
  nullface,
  grin,
  deadair,
  mute,
};
