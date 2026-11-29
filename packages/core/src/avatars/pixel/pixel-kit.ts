import type {
  PixelHold,
  PixelInk,
  PixelNode,
  PixelPart,
  PixelPose,
  PixelTrack,
} from "./pixel-avatar.js";

/** Authoring helpers for pixel designs: grids of characters become paths, held states become tracks. */

type Hold = Omit<PixelHold, "t">;
export type Step = readonly [number, Hold];
export type Cell = readonly [number, number];

export const T = (dur: number, steps: readonly Step[]): PixelTrack => ({
  dur,
  holds: [...steps].sort((a, b) => a[0] - b[0]).map(([t, hold]) => ({ t, ...hold })),
});
export const still = (hold: Hold): PixelTrack => T(24000, [[0, hold]]);
export const tr = (x: number, y = 0): Hold => ({ x, y });
export const op = (o: number): Hold => ({ o });
export const ink = (value: PixelInk): Hold => ({ ink: value });

export function repeat(track: PixelTrack, times: number): PixelTrack {
  const steps: Step[] = [];
  for (let i = 0; i < times; i++)
    for (const { t, ...hold } of track.holds) steps.push([t + i * track.dur, hold]);
  return T(track.dur * times, steps);
}

/** The same loop started `ms` later, for parts that should lag behind another. */
export function shift(track: PixelTrack, ms: number): PixelTrack {
  const valueAt = (time: number) => {
    let current = track.holds[0]!;
    for (const hold of track.holds) if (hold.t <= time) current = hold;
    const { t: _t, ...rest } = current;
    return rest;
  };
  const steps: Step[] = track.holds.map(({ t, ...hold }) => [(t + ms) % track.dur, hold]);
  if (!steps.some(([t]) => t === 0)) steps.push([0, valueAt(track.dur - ms)]);
  return T(track.dur, steps);
}

/** One step per pixel from `from` to `to`, `msPerPixel` apart. */
export function walk(
  start: number,
  from: number,
  to: number,
  msPerPixel: number,
  at: (v: number) => Hold,
): Step[] {
  const out: Step[] = [];
  const direction = Math.sign(to - from);
  for (let i = 0, v = from; ; i++, v += direction) {
    out.push([start + i * msPerPixel, at(v)]);
    if (v === to) break;
  }
  return out;
}

/** Visible, but switched off for `length` ms at each of `times`. */
export const onOff = (dur: number, times: readonly number[], length: number): PixelTrack =>
  T(dur, [
    [0, op(1)],
    ...times.flatMap((t): Step[] => [
      [t, op(0)],
      [t + length, op(1)],
    ]),
  ]);

/** Frame `index` of `count` frames shown in turn, `period` ms each. */
export const frames = (count: number, period: number, index: number): PixelTrack =>
  T(
    count * period,
    Array.from({ length: count }, (_, k): Step => [k * period, op(k === index ? 1 : 0)]),
  );

export const poses = (
  idle: PixelTrack,
  look: PixelTrack,
  work: PixelTrack,
): Record<PixelPose, PixelTrack> => ({
  idle,
  look,
  work,
});
export const lag = (part: Record<PixelPose, PixelTrack>, ms: number) =>
  poses(shift(part.idle, ms), shift(part.look, ms), shift(part.work, ms));

/** The head rests `base` pixels down and leans one more while it works. */
export const head = (base: number): PixelPart =>
  poses(still(tr(0, base)), still(tr(0, base)), still(tr(0, base + 1)));
/** A terminal only shown while working. */
export const TERMINAL: PixelPart = poses(still(op(0)), still(op(0)), still(op(1)));
export const TYPING: Record<string, PixelPart> = {
  ba: {
    all: T(600, [
      [0, op(1)],
      [300, op(0)],
    ]),
  },
  bb: {
    all: T(600, [
      [0, op(0)],
      [300, op(1)],
    ]),
  },
};

export function cells(rows: readonly string[], set: string): Cell[] {
  const out: Cell[] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (set.includes(row[x]!)) out.push([x, y]);
  });
  return out;
}

/** Cells as one path, each row's runs merged into rectangles. */
export function pathOf(points: readonly Cell[]): string {
  const rows = new Map<number, number[]>();
  for (const [x, y] of points) rows.set(y, [...(rows.get(y) ?? []), x]);
  let d = "";
  for (const [y, unsorted] of rows) {
    const xs = [...unsorted].sort((a, b) => a - b);
    let start = xs[0]!;
    let end = start;
    for (let i = 1; i <= xs.length; i++) {
      if (xs[i] === end + 1) {
        end = xs[i]!;
        continue;
      }
      d += `M${start} ${y}h${end - start + 1}v1h-${end - start + 1}z`;
      start = end = xs[i]!;
    }
  }
  return d;
}

export const mirrorX = (points: readonly Cell[]): Cell[] => points.map(([x, y]) => [15 - x, y]);

export const path = (
  points: readonly Cell[],
  fill: PixelInk,
  extra: { part?: string; opacity?: number } = {},
): PixelNode => ({
  kind: "path",
  d: pathOf(points),
  ink: fill,
  ...extra,
});
export const rect = (
  x: number,
  y: number,
  w: number,
  h: number,
  extra: { ink?: PixelInk; part?: string; opacity?: number } = {},
): PixelNode => ({ kind: "rect", x, y, w, h, ...extra });
export const group = (
  children: readonly PixelNode[],
  extra: Omit<Extract<PixelNode, { kind: "group" }>, "kind" | "children"> = {},
): PixelNode => ({ kind: "group", children, ...extra });

/** A keyboard slab with typing lights at the bottom of the plate. */
export function desk(lights: PixelInk, slab: PixelInk): PixelNode {
  return group(
    [
      rect(3, 14, 10, 1, { ink: "screen" }),
      rect(2, 15, 12, 1, { ink: slab }),
      path(
        [
          [4, 14],
          [5, 14],
          [7, 14],
          [10, 14],
        ],
        lights,
        { part: "ba" },
      ),
      path(
        [
          [4, 14],
          [6, 14],
          [8, 14],
          [9, 14],
          [11, 14],
        ],
        lights,
        { part: "bb" },
      ),
    ],
    { part: "term" },
  );
}
