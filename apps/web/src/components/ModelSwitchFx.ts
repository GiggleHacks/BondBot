// Local addition (BondBot): a wave of chunky pixels that ripples out from the model picker once a
// model switch is saved, in the new model's maker colour.

const CELL = 12;
const DURATION_MS = 720;
/** How thick the lit band is, in cells. */
const BAND = 3.2;
const FALLBACK_COLOR = "#d4d4d8";

/** How far (px) the wave front has travelled from its origin after `elapsed` ms. */
export function waveFront(elapsed: number, reach: number): number {
  const t = Math.min(1, Math.max(0, elapsed / DURATION_MS));
  // Fast out of the picker, easing as it reaches the far corners.
  return (1 - (1 - t) ** 3) * (reach + BAND * CELL);
}

/**
 * How lit a cell at `distance` px from the origin is, in steps so it reads as pixels: 0 is dark,
 * 4 is the crest. `jitter` (0–1, fixed per cell) ruffles the front so it is never a clean circle.
 */
export function cellLevel(distance: number, front: number, jitter: number): number {
  const behind = (front - distance) / CELL + (jitter - 0.5) * 1.4;
  if (behind < 0 || behind > BAND) return 0;
  return Math.max(1, Math.ceil(4 * (1 - behind / BAND)));
}

function hash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Plays the wave over the whole window, then removes it. It runs even when the system asks for
 * reduced motion: it is short, never flashes, and the switch is otherwise silent.
 */
export async function playModelSwitchFx(options: {
  origin: DOMRect;
  color?: string | null;
}): Promise<void> {
  if (typeof document === "undefined") return;
  const width = Math.max(1, Math.round(window.innerWidth));
  const height = Math.max(1, Math.round(window.innerHeight));
  const canvas = document.createElement("canvas");
  canvas.setAttribute("data-testid", "model-switch-fx");
  canvas.setAttribute("aria-hidden", "true");
  canvas.width = width;
  canvas.height = height;
  Object.assign(canvas.style, {
    position: "fixed",
    inset: "0",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    zIndex: "2147483000",
    imageRendering: "pixelated",
  });
  const context = canvas.getContext("2d");
  if (!context) return;
  document.body.appendChild(canvas);
  const color =
    !options.color || options.color === "currentColor" ? FALLBACK_COLOR : options.color;
  const ox = options.origin.left + options.origin.width / 2;
  const oy = options.origin.top + options.origin.height / 2;
  const columns = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const reach = Math.hypot(Math.max(ox, width - ox), Math.max(oy, height - oy));
  // Each level's alpha: the crest glows, the tail fades out in hard steps.
  const alphas = [0, 0.1, 0.2, 0.34, 0.55];

  await new Promise<void>((resolve) => {
    const start = performance.now();
    const frame = (now: number) => {
      const elapsed = now - start;
      context.clearRect(0, 0, width, height);
      const front = waveFront(elapsed, reach);
      // Only rows and columns the band can touch this frame are visited.
      const outer = front + CELL * 2;
      const inner = Math.max(0, front - CELL * (BAND + 2));
      const minRow = Math.max(0, Math.floor((oy - outer) / CELL));
      const maxRow = Math.min(rows - 1, Math.ceil((oy + outer) / CELL));
      context.fillStyle = color;
      for (let row = minRow; row <= maxRow; row++) {
        const cy = row * CELL + CELL / 2;
        const dy = cy - oy;
        const span = Math.sqrt(Math.max(0, outer * outer - dy * dy));
        const minCol = Math.max(0, Math.floor((ox - span) / CELL));
        const maxCol = Math.min(columns - 1, Math.ceil((ox + span) / CELL));
        for (let column = minCol; column <= maxCol; column++) {
          const cx = column * CELL + CELL / 2;
          const distance = Math.hypot(cx - ox, dy);
          if (distance < inner) continue;
          const level = cellLevel(distance, front, hash(column, row));
          if (!level) continue;
          context.globalAlpha = alphas[level] ?? 0;
          // A one-pixel gap keeps each block separate, like a dot-matrix screen.
          context.fillRect(column * CELL + 1, row * CELL + 1, CELL - 2, CELL - 2);
        }
      }
      context.globalAlpha = 1;
      if (elapsed < DURATION_MS) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
  canvas.remove();
}
