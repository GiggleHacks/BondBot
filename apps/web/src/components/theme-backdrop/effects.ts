// Local addition (BondBot): the pixel animations the Corrupted, Void and Abyss themes
// draw behind the chat. Loaded only when one of those themes is chosen.
import type { ThemeBackdrop } from "@rakazo/ui-tokens";

export type BackdropEffect = (ctx: CanvasRenderingContext2D, now: number) => void;

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** A 4×4 ordered-dither threshold, so shading breaks into pixels instead of smooth gradients. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const bayer = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)] ?? 0.5;

function sprite(ctx: CanvasRenderingContext2D, rows: string[], ox: number, oy: number) {
  rows.forEach((row, y) => {
    for (let i = 0; i < row.length; i++) if (row[i] === "#") ctx.fillRect(ox + i, oy + y, 1, 1);
  });
}

function gradient(ctx: CanvasRenderingContext2D, height: number, stops: string[]) {
  const fill = ctx.createLinearGradient(0, 0, 0, height);
  stops.forEach((color, i) => {
    fill.addColorStop(i / (stops.length - 1), color);
  });
  return fill;
}

/** Corrupted: dead black with stray pixels and, now and then, a burst of torn colour bars. */
function glitch(w: number, h: number, onGlitch: (on: boolean) => void): BackdropEffect {
  let burst = 0;
  const specks = Math.round((w * h) / 400);
  return (ctx) => {
    ctx.fillStyle = "#050505";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#1c1c1c";
    for (let i = 0; i < specks; i++) ctx.fillRect(rnd(0, w) | 0, rnd(0, h) | 0, 1, 1);
    // About one burst every few seconds at 20 frames a second.
    if (!burst && Math.random() < 0.014) burst = 3 + ((Math.random() * 5) | 0);
    if (burst) {
      burst--;
      const colors = ["rgba(0,240,255,.7)", "rgba(255,46,99,.7)", "rgba(255,255,255,.5)"];
      for (let i = 0; i < 9; i++) {
        ctx.fillStyle = colors[i % 3] ?? "#fff";
        ctx.fillRect(
          rnd(-w * 0.1, w) | 0,
          rnd(0, h) | 0,
          rnd(w * 0.12, w * 0.7) | 0,
          rnd(1, 4) | 0,
        );
      }
    }
    onGlitch(burst > 1);
  };
}

/** Void: flying through a starfield past a slowly turning, dithered planet. */
function stars(w: number, h: number): BackdropEffect {
  const field = Array.from({ length: Math.round((w * h) / 110) }, () => ({
    x: rnd(-1, 1),
    y: rnd(-1, 1),
    z: rnd(0.05, 1),
  }));
  // Planet shades as the bytes an image holds: alpha, blue, green, red.
  const shades = [0xff2a0f12, 0xff88343d, 0xffe07b8a, 0xffffd2dd];
  const r = Math.max(10, Math.round(Math.min(w, h) * 0.15));
  const cx = Math.round(w * 0.8);
  const cy = Math.round(h * 0.24);
  // The planet is thousands of pixels, so each frame writes them into one small image and stamps
  // it on, instead of filling a rectangle per pixel. Its lighting never changes; only the bands do.
  const side = r * 2 + 1;
  const disc = document.createElement("canvas");
  disc.width = side;
  disc.height = side;
  const discCtx = disc.getContext("2d");
  const image = discCtx?.createImageData(side, side);
  const pixels = image ? new Uint32Array(image.data.buffer) : null;
  const lit = new Float64Array(side * side).fill(Number.NaN);
  for (let py = -r; py <= r; py++)
    for (let px = -r; px <= r; px++) {
      const q = px * px + py * py;
      if (q > r * r) continue;
      lit[(py + r) * side + px + r] =
        ((-px * 0.6 - py * 0.5) / r) * 0.7 + (Math.sqrt(r * r - q) / r) * 0.55;
    }
  return (ctx, now) => {
    ctx.fillStyle = "#030208";
    ctx.fillRect(0, 0, w, h);
    for (const star of field) {
      star.z -= 0.005;
      if (star.z < 0.05) Object.assign(star, { x: rnd(-1, 1), y: rnd(-1, 1), z: 1 });
      const size = star.z < 0.25 ? 2 : 1;
      ctx.fillStyle = STAR_INKS[Math.round((1 - star.z) * 100)] ?? "#ecebff";
      ctx.fillRect(
        (w / 2 + (star.x / star.z) * w * 0.25) | 0,
        (h / 2 + (star.y / star.z) * h * 0.3) | 0,
        size,
        size,
      );
    }
    if (!discCtx || !image || !pixels) return;
    for (let py = -r; py <= r; py++)
      for (let px = -r; px <= r; px++) {
        const i = (py + r) * side + px + r;
        const light = lit[i] ?? Number.NaN;
        if (Number.isNaN(light)) continue;
        const band =
          Math.sin((py / r) * 9 + Math.sin(((px + now / 110) / r) * 2.4) * 1.4) > 0.35 ? 0.18 : 0;
        const level = Math.floor((light + band) * 3.2 + bayer(px + 64, py + 64) - 0.5);
        pixels[i] = shades[Math.max(0, Math.min(3, level))] ?? 0;
      }
    discCtx.putImageData(image, 0, 0);
    ctx.drawImage(disc, cx - r, cy - r);
  };
}

/** A star's ink at each brightness, so a frame does not build a colour string per star. */
const STAR_INKS = Array.from(
  { length: 101 },
  (_, i) => `rgba(236,235,255,${(i / 100).toFixed(2)})`,
);
const SEA_SPECK_INKS = Array.from(
  { length: 101 },
  (_, i) => `rgba(63,224,208,${(i / 100).toFixed(2)})`,
);
const SEA_JELLY_INKS = Array.from(
  { length: 101 },
  (_, i) => `rgba(214,170,255,${(i / 100).toFixed(2)})`,
);

/** Abyss: glowing specks drifting up through dark water while pixel jellyfish pulse past. */
function sea(w: number, h: number): BackdropEffect {
  const specks = Array.from({ length: Math.round((w * h) / 200) }, () => ({
    x: rnd(0, w),
    y: rnd(0, h),
    v: rnd(0.08, 0.35),
    p: rnd(0, 6),
  }));
  const jelly = ["..####..", ".######.", "########", "#.#..#.#", ".#..#.#.", "#..#..#."];
  const jellies = [
    [0.18, 0.5, 0],
    [0.78, 0.72, 2],
    [0.58, 0.2, 4],
    [0.38, 0.85, 5],
  ] as const;
  let water: CanvasGradient | null = null;
  return (ctx, now) => {
    const s = now / 1000;
    water ??= gradient(ctx, h, ["#05223a", "#020b14", "#010408"]);
    ctx.fillStyle = water;
    ctx.fillRect(0, 0, w, h);
    for (const q of specks) {
      q.y -= q.v;
      if (q.y < 0) Object.assign(q, { y: h, x: rnd(0, w) });
      const a = 0.4 + 0.6 * Math.max(0, Math.sin(s * 1.6 + q.p));
      ctx.fillStyle = SEA_SPECK_INKS[Math.min(100, Math.max(0, Math.round(a * 100)))]!;
      ctx.fillRect((q.x + Math.sin(s + q.p) * 2) | 0, q.y | 0, 1, 1);
    }
    for (const [fx, fy, phase] of jellies) {
      const bob = Math.sin(s * 1.3 + phase);
      const rise = (s * 3 + phase * 9) % (h * 0.3);
      const a = 0.75 + bob * 0.25;
      ctx.fillStyle = SEA_JELLY_INKS[Math.min(100, Math.max(0, Math.round(a * 100)))]!;
      sprite(ctx, jelly, (w * fx) | 0, (h * fy + bob * 4 - rise) | 0);
    }
  };
}

/** A fresh effect for a canvas of `width` × `height` art pixels. */
export function createEffect(
  kind: ThemeBackdrop,
  width: number,
  height: number,
  onGlitch: (on: boolean) => void,
): BackdropEffect {
  if (kind === "glitch") return glitch(width, height, onGlitch);
  if (kind === "stars") return stars(width, height);
  return sea(width, height);
}
