/**
 * A tiny pixel painter for the Operator avatars. Colours are packed ABGR, so a finished frame
 * copies straight into `ImageData` on a little-endian machine.
 */
export const OPERATOR_AVATAR_SIZE = 64;
const N = OPERATOR_AVATAR_SIZE;

export const rgb = (r: number, g: number, b: number): number =>
  ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;

/** Reads `#rrggbb` or `#rgb`. */
export function hex(value: string): number {
  const digits = value.length === 4 ? value.replace(/[0-9a-f]/gi, "$&$&") : value;
  return rgb(
    Number.parseInt(digits.slice(1, 3), 16),
    Number.parseInt(digits.slice(3, 5), 16),
    Number.parseInt(digits.slice(5, 7), 16),
  );
}

export function toHex(color: number): string {
  return `#${[color, color >>> 8, color >>> 16]
    .map((channel) => (channel & 255).toString(16).padStart(2, "0"))
    .join("")}`;
}

export function mix(a: number, b: number, t: number): number {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const u = 1 - t;
  return rgb(
    ((a & 255) * u + (b & 255) * t) | 0,
    (((a >>> 8) & 255) * u + ((b >>> 8) & 255) * t) | 0,
    (((a >>> 16) & 255) * u + ((b >>> 16) & 255) * t) | 0,
  );
}

/** Shades from darkest to lightest. */
export type Ramp = readonly number[];
export const ramp = (...colors: string[]): Ramp => colors.map(hex);

export const BLACK = hex("#000000");
export const WHITE = hex("#ffffff");
export const INK = hex("#030407");

export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (value) => (value + 0.5) / 16,
);
export const dither = (x: number, y: number): number => BAYER[((y & 3) << 2) | (x & 3)]!;

/** A repeatable value in [0, 1) for a pair of numbers. */
export function hash(a: number, b = 0): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** A step of a ramp for brightness 0 to 1, dithered between neighbours unless `flat`. */
export function tone(shades: Ramp, value: number, x: number, y: number, flat = false): number {
  const f = Math.max(0, Math.min(0.999, value)) * (shades.length - 1);
  const base = f | 0;
  const threshold = flat ? 0.5 : 0.25 + dither(x, y) * 0.5;
  return shades[Math.min(shades.length - 1, base + (f - base > threshold ? 1 : 0))]!;
}

export type Point = readonly [number, number];
export type Paint = number | ((x: number, y: number) => number);

/** Mirrors the left half of a symmetrical outline. */
export const sym = (half: readonly Point[]): Point[] => [
  ...half,
  ...[...half].reverse().map(([x, y]): Point => [N - x, y]),
];

/** Adds where a polygon's edges cross the row at height `y`. */
function crossings(points: readonly Point[], y: number, into: number[]): number[] {
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!;
    const b = points[j]!;
    if (a[1] > y !== b[1] > y) into.push(((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]);
  }
  return into;
}

export class Pen {
  readonly px = new Uint32Array(N * N);
  ox = 0;
  oy = 0;
  tilt = 0;
  /** The row a tilt leaves in place. */
  readonly pivot = 48;
  /** Draws without dithering or texture, for small still images. */
  flat = false;

  clear(flat: boolean) {
    this.px.fill(0);
    this.ox = 0;
    this.oy = 0;
    this.tilt = 0;
    this.flat = flat;
  }

  /** Offsets and a row shear stand in for head movement and tilt. */
  private at(x: number, y: number): number {
    const yy = Math.round(y + this.oy);
    const xx = Math.round(x + this.ox + this.tilt * (this.pivot - y));
    return xx < 0 || yy < 0 || xx >= N || yy >= N ? -1 : yy * N + xx;
  }

  set(x: number, y: number, color: number) {
    const i = this.at(x, y);
    if (i >= 0) this.px[i] = color;
  }

  /** Tints a pixel that is already drawn. */
  blend(x: number, y: number, color: number, amount: number) {
    const i = this.at(x, y);
    if (i >= 0 && this.px[i]) this.px[i] = mix(this.px[i]!, color, amount);
  }

  tone(shades: Ramp, value: number, x: number, y: number): number {
    return tone(shades, value, x, y, this.flat);
  }

  rect(x: number, y: number, width: number, height: number, color: number) {
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) this.set(x + i, y + j, color);
  }

  /** A shaded ellipsoid lit from the upper left. */
  ball(cx: number, cy: number, rx: number, ry: number, shades: Ramp, lift = 0) {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        const q = nx * nx + ny * ny;
        if (q > 1) continue;
        const light = -nx * 0.34 - ny * 0.42 + Math.sqrt(1 - q) * 0.62 + lift;
        this.set(x, y, this.tone(shades, light, x, y));
      }
  }

  oval(cx: number, cy: number, rx: number, ry: number, color: number) {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        if (nx * nx + ny * ny <= 1) this.set(x, y, color);
      }
  }

  /** Fills a polygon, optionally around a hole, one row of spans at a time. */
  poly(points: readonly Point[], paint: Paint, hole?: readonly Point[]) {
    let top = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    for (const [, y] of points) {
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
    for (let y = Math.floor(top); y <= bottom; y++) {
      const xs = crossings(points, y + 0.5, []);
      if (hole) crossings(hole, y + 0.5, xs);
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let x = Math.ceil(xs[k]! - 0.5); x + 0.5 < xs[k + 1]!; x++)
          this.set(x, y, typeof paint === "function" ? paint(x, y) : paint);
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, color: number, width = 1) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / steps);
      const y = Math.round(y0 + ((y1 - y0) * i) / steps);
      this.rect(x, y, width, width, color);
    }
  }

  curve(
    x0: number,
    y0: number,
    cx: number,
    cy: number,
    x1: number,
    y1: number,
    color: number,
    width = 1,
  ) {
    let fromX = x0;
    let fromY = y0;
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      const u = 1 - t;
      const x = u * u * x0 + 2 * u * t * cx + t * t * x1;
      const y = u * u * y0 + 2 * u * t * cy + t * t * y1;
      this.line(fromX, fromY, x, y, color, width);
      fromX = x;
      fromY = y;
    }
  }

  /** Rows of characters, each looked up in a palette; anything unlisted is clear. */
  map(x: number, y: number, rows: readonly string[], palette: Readonly<Record<string, number>>) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const color = palette[row[i]!];
        if (color !== undefined) this.set(x + i, y + j, color);
      }
    });
  }
}

/** 3 by 5 symbols for code, expressions and thought marks. */
const FONT: Readonly<Record<string, string>> = {
  "0": "111101101101111",
  "1": "010110010010111",
  "?": "111001011000010",
  "#": "101111101111101",
  ">": "100010001010100",
  "<": "001010100010001",
  x: "000101010101000",
  _: "000000000000111",
  "/": "001001010100100",
  "!": "010010010000010",
  $: "011110010011110",
  "%": "101001010100101",
  o: "000111101101111",
  "-": "000000111000000",
  "^": "010101000000000",
};

export function glyph(pen: Pen, x: number, y: number, character: string, color: number, scale = 1) {
  const bits = FONT[character];
  if (!bits) return;
  for (let i = 0; i < 15; i++)
    if (bits[i] === "1")
      pen.rect(x + (i % 3) * scale, y + Math.floor(i / 3) * scale, scale, scale, color);
}

/** Blends a 3x5 glyph directly into a 64x64 pixel buffer without scanning the full canvas. */
export function blendGlyph(
  out: Uint32Array,
  x: number,
  y: number,
  character: string,
  color: number,
  visibility: number,
) {
  const bits = FONT[character];
  if (!bits) return;
  for (let i = 0; i < 15; i++) {
    if (bits[i] !== "1") continue;
    const px = x + (i % 3);
    const py = y + Math.floor(i / 3);
    if (px < 0 || py < 0 || px >= N || py >= N) continue;
    const index = py * N + px;
    out[index] = mix(out[index]!, color, visibility);
  }
}
