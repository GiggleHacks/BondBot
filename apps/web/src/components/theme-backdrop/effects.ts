// Local addition (BondBot): the pixel animations the Corrupted, Void, Abyss and Whiteout themes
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
      ctx.fillStyle = `rgba(63,224,208,${a.toFixed(2)})`;
      ctx.fillRect((q.x + Math.sin(s + q.p) * 2) | 0, q.y | 0, 1, 1);
    }
    for (const [fx, fy, phase] of jellies) {
      const bob = Math.sin(s * 1.3 + phase);
      const rise = (s * 3 + phase * 9) % (h * 0.3);
      ctx.fillStyle = `rgba(214,170,255,${(0.75 + bob * 0.25).toFixed(2)})`;
      sprite(ctx, jelly, (w * fx) | 0, (h * fy + bob * 4 - rise) | 0);
    }
  };
}

/** Whiteout: pixel snow drifting past pine silhouettes on a cold morning. */
function snow(w: number, h: number): BackdropEffect {
  const flakes = Array.from({ length: Math.round((w * h) / 145) }, () => ({
    x: rnd(0, w),
    y: rnd(0, h),
    near: Math.random() < 0.3,
    p: rnd(0, 9),
  }));
  const ground = Math.round(h * 0.88);
  let scene: HTMLCanvasElement | null = null;
  function paintScene(): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return canvas;
    ctx.fillStyle = gradient(ctx, h, ["#c9dcec", "#e3edf5", "#f3f7fa"]);
    ctx.fillRect(0, 0, w, h);
    for (const [color, base, tallest] of [
      ["#b4c8d8", ground - 14, 16],
      ["#93abc0", ground - 3, 24],
    ] as const) {
      ctx.fillStyle = color;
      for (let tx = -4; tx < w; tx += 9 + ((tx * 7) % 5)) {
        const tall = 8 + ((tx * 13) % tallest);
        for (let row = 0; row < tall; row++) {
          const half = Math.max(1, (row / tall) * 6) | 0;
          ctx.fillRect(tx - half, base - tall + row, half * 2 + 1, 1);
        }
        ctx.fillRect(tx, base, 1, 3);
      }
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, ground, w, h - ground);
    return canvas;
  }
  return (ctx, now) => {
    const s = now / 1000;
    scene ??= paintScene();
    ctx.drawImage(scene, 0, 0);
    for (const f of flakes) {
      f.y += f.near ? 0.7 : 0.35;
      f.x += Math.sin(s + f.p) * 0.25 + 0.15;
      if (f.y > h) Object.assign(f, { y: -2, x: rnd(-10, w) });
      if (f.x > w) f.x = 0;
      if (f.near) {
        ctx.fillStyle = "#9fb6ca";
        ctx.fillRect(f.x | 0, (f.y | 0) + 1, 2, 2);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(f.x | 0, f.y | 0, 2, 2);
      } else {
        ctx.fillStyle = "#a9bfd2";
        ctx.fillRect(f.x | 0, f.y | 0, 1, 1);
      }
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
  if (kind === "sea") return sea(width, height);
  return snow(width, height);
}
