import type { DesktopServerTransition } from "@rakazo/contracts";

/**
 * The server switch: the outgoing window's picture lies over the incoming one, then breaks into
 * pixels that burn away outward from the account avatar, in the incoming server's colour. Nothing
 * underneath moves, so the sidebar and its stats stay exactly where they are.
 */

const DURATION_MS = 680;
const CELL_PX = 14;
/** How far behind the burning front a pixel stays lit before it clears. */
const EDGE = 0.085;
const NOISE = 0.2;
/** A window that is never shown never paints, so the picture is taken down regardless. */
const NEVER_SHOWN_MS = 5000;
const Z_INDEX = "2147483000";

let activeCleanup: (() => void) | null = null;

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  const full =
    value.length === 3
      ? value
          .split("")
          .map((c) => c + c)
          .join("")
      : value;
  const n = Number.parseInt(full.slice(0, 6), 16);
  if (Number.isNaN(n)) return [59, 130, 246];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix([r, g, b]: [number, number, number], target: number, amount: number): string {
  const blend = (c: number) => Math.round(c + (target - c) * amount);
  return `rgb(${blend(r)} ${blend(g)} ${blend(b)})`;
}

/** Same cell, same noise: deterministic so the pattern does not shimmer between frames. */
function hash(x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function easeInOut(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function avatarCenter(): { x: number; y: number } {
  const avatar = document.querySelector('[data-testid="user-menu-trigger"]');
  const rect = avatar?.getBoundingClientRect();
  if (rect && rect.width > 0)
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  return { x: 40, y: window.innerHeight - 40 };
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  styles: Partial<CSSStyleDeclaration>,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  Object.assign(el.style, styles);
  return el;
}

/** Plays even with reduced motion: the owner asked for the switch to always animate. */
export function playServerSwitchFx(transition: DesktopServerTransition): () => void {
  if (!transition || typeof document === "undefined" || typeof window === "undefined") {
    return () => undefined;
  }
  activeCleanup?.();

  const width = window.innerWidth || 1280;
  const height = window.innerHeight || 840;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const accent = hexToRgb(transition.accentColor || "#3B82F6");
  const palette = [mix(accent, 0, 0), mix(accent, 255, 0.45), mix(accent, 0, 0.5), "#ffffff"];

  const overlay = createEl("div", {
    position: "fixed",
    inset: "0",
    zIndex: Z_INDEX,
    pointerEvents: "none",
    overflow: "hidden",
  });
  overlay.dataset.testid = "server-switch-fx";
  overlay.setAttribute("aria-hidden", "true");

  // Shown at once, so the incoming window looks exactly like the outgoing one when it appears.
  const picture = createEl("img", {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    objectFit: "fill",
    userSelect: "none",
  });
  picture.alt = "";
  if (transition.snapshotDataUrl) picture.src = transition.snapshotDataUrl;
  else picture.style.display = "none";

  const canvas = createEl("canvas", {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    imageRendering: "pixelated",
  });
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const ctx = canvas.getContext("2d");

  const origin = avatarCenter();
  const label = createEl("div", {
    position: "absolute",
    left: `${Math.max(8, origin.x - 19)}px`,
    bottom: `${Math.max(8, height - origin.y + 30)}px`,
    padding: "3px 6px",
    background: mix(accent, 0, 0.75),
    boxShadow: `inset 0 0 0 1px ${palette[0]}`,
    color: palette[1] ?? "#fff",
    font: "700 11px/1 'JetBrains Mono Variable','JetBrains Mono',ui-monospace,Menlo,Consolas,monospace",
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    whiteSpace: "nowrap",
    opacity: "0",
  });
  label.textContent = `> ${transition.toLabel}`;

  overlay.append(picture, canvas, label);
  document.body.append(overlay);

  const cols = Math.ceil(width / CELL_PX);
  const rows = Math.ceil(height / CELL_PX);
  const maxDistance = Math.hypot(
    Math.max(origin.x, width - origin.x),
    Math.max(origin.y, height - origin.y),
  );
  const thresholds = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const distance = Math.hypot(
        (col + 0.5) * CELL_PX - origin.x,
        (row + 0.5) * CELL_PX - origin.y,
      );
      thresholds[row * cols + col] =
        (1 - NOISE) * (distance / maxDistance) + NOISE * hash(col, row);
    }
  }
  /** 0 untouched, 1 burning, 2 cleared. */
  const states = new Uint8Array(cols * rows);

  const animations: Animation[] = [];
  let rafId = 0;
  let startedAt: number | null = null;
  let frameIndex = 0;
  let cleaned = false;
  let ready = !transition.snapshotDataUrl;
  const neverShown = setTimeout(() => cleanup(), NEVER_SHOWN_MS);

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    cancelAnimationFrame(rafId);
    clearTimeout(neverShown);
    for (const animation of animations) animation.cancel();
    overlay.remove();
    if (activeCleanup === cleanup) activeCleanup = null;
  };
  activeCleanup = cleanup;

  const cell = (index: number) => {
    const col = index % cols;
    const row = (index - col) / cols;
    return [
      Math.floor(col * CELL_PX * dpr),
      Math.floor(row * CELL_PX * dpr),
      Math.ceil(CELL_PX * dpr),
      Math.ceil(CELL_PX * dpr),
    ] as const;
  };

  const start = () => {
    if (!ctx) return;
    if (transition.snapshotDataUrl && picture.naturalWidth > 0) {
      ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
      picture.style.display = "none";
    }
    const avatar = document.querySelector('[data-testid="user-menu-trigger"]');
    if (avatar && typeof avatar.animate === "function") {
      animations.push(
        avatar.animate(
          [
            { boxShadow: `0 0 0 0 ${palette[0]}` },
            { boxShadow: `0 0 0 3px ${palette[0]}`, offset: 0.35 },
            { boxShadow: `0 0 0 7px transparent` },
          ],
          { duration: DURATION_MS, easing: "ease-out" },
        ),
      );
    }
    if (typeof label.animate === "function") {
      animations.push(
        label.animate(
          [
            { opacity: 0, clipPath: "inset(0 100% 0 0)" },
            { opacity: 1, clipPath: "inset(0 0 0 0)", offset: 0.3 },
            { opacity: 1, clipPath: "inset(0 0 0 0)", offset: 0.75 },
            { opacity: 0, clipPath: "inset(0 0 0 0)" },
          ],
          { duration: DURATION_MS, easing: "steps(12, end)", fill: "forwards" },
        ),
      );
    }
  };

  const frame = (now: number) => {
    if (cleaned) return;
    if (!ready) {
      rafId = requestAnimationFrame(frame);
      return;
    }
    if (startedAt === null) {
      startedAt = now;
      start();
    }
    const progress = Math.min(1, (now - startedAt) / DURATION_MS);
    const front = easeInOut(progress) * (1 + EDGE);
    frameIndex++;
    if (ctx) {
      for (let index = 0; index < thresholds.length; index++) {
        const threshold = thresholds[index] ?? 1;
        if (threshold > front) continue;
        const [x, y, w, h] = cell(index);
        if (threshold <= front - EDGE) {
          if (states[index] !== 2) {
            ctx.clearRect(x, y, w, h);
            states[index] = 2;
          }
          continue;
        }
        states[index] = 1;
        // Cells near the front flicker between the server's shades; the hottest edge goes white.
        const heat = (front - threshold) / EDGE;
        const pick = hash(index, frameIndex >> 1, 7);
        const color =
          heat < 0.25 && pick > 0.7 ? palette[3] : (palette[Math.floor(pick * 3)] ?? palette[0]);
        ctx.fillStyle = color ?? "#fff";
        ctx.fillRect(x, y, w, h);
      }
    }
    if (progress >= 1) {
      cleanup();
      return;
    }
    rafId = requestAnimationFrame(frame);
  };

  if (transition.snapshotDataUrl) {
    const settle = () => {
      ready = true;
    };
    if (typeof picture.decode === "function") picture.decode().then(settle, settle);
    else settle();
  }
  rafId = requestAnimationFrame(frame);
  return cleanup;
}
