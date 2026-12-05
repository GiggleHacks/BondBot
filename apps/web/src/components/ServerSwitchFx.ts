import type { DesktopServerTransition } from "@rakazo/contracts";

const FX_DURATION_MS = 760;
const REDUCED_FX_DURATION_MS = 220;
const ROOT_Z_INDEX = "2147483001";
const BACKDROP_Z_INDEX = "2147483000";
const SNAPSHOT_Z_INDEX = "2147483002";
const CANVAS_Z_INDEX = "2147483003";
const HUD_Z_INDEX = "2147483004";

type Streak = {
  x: number;
  y: number;
  len: number;
  thickness: number;
  speed: number;
  color: string;
  alpha: number;
};

type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  vRot: number;
  color: string;
  life: number;
  maxLife: number;
};

let activeCleanup: (() => void) | null = null;

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  styles: Partial<CSSStyleDeclaration>,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  Object.assign(el.style, styles);
  return el;
}

function buildStreaks(width: number, height: number, accent: string, direction: 1 | -1): Streak[] {
  const colors = [accent, "#ffffff", "#60a5fa", "#a78bfa", "#34d399"];
  const streaks: Streak[] = [];
  for (let i = 0; i < 42; i++) {
    const startOffset = ((i * 97) % 100) / 100;
    streaks.push({
      x: direction > 0 ? width * (0.2 + startOffset * 1.1) : width * (-0.3 + startOffset * 1.1),
      y: (((i * 73 + 19) % 100) / 100) * height,
      len: 70 + ((i * 53) % 210),
      thickness: i % 5 === 0 ? 3 : 1.5,
      speed: (19 + ((i * 37) % 26)) * -direction,
      color: colors[i % colors.length] ?? accent,
      alpha: 0.35 + ((i * 29) % 55) / 100,
    });
  }
  return streaks;
}

function buildSparks(width: number, height: number, accent: string, direction: 1 | -1): Spark[] {
  const colors = [accent, "#ffffff", "#93c5fd", "#c4b5fd", "#6ee7b7"];
  const sparks: Spark[] = [];
  for (let i = 0; i < 34; i++) {
    const angleSpread = (((i * 41) % 100) / 100 - 0.5) * 1.1;
    const speed = 7 + ((i * 31) % 16);
    sparks.push({
      x: width * (direction > 0 ? 0.62 : 0.38) + (((i * 61) % 140) - 70),
      y: (((i * 83 + 17) % 92) / 100 + 0.04) * height,
      vx: -direction * speed * Math.cos(angleSpread),
      vy: speed * Math.sin(angleSpread) * 1.4,
      size: 4 + (i % 5) * 2,
      rotation: (i * 0.4) % Math.PI,
      vRot: ((i % 7) - 3) * 0.09,
      color: colors[i % colors.length] ?? accent,
      life: 0,
      maxLife: 24 + (i % 20),
    });
  }
  return sparks;
}

/**
 * Plays a full-viewport kinetic server switch transition in the incoming desktop window.
 * Falls back cleanly to a short cross-fade when `prefers-reduced-motion` is enabled.
 */
export function playServerSwitchFx(transition: DesktopServerTransition): () => void {
  if (!transition || typeof document === "undefined" || typeof window === "undefined") {
    return () => undefined;
  }
  activeCleanup?.();

  const root = document.getElementById("root");
  if (!root) return () => undefined;

  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const duration = reduced ? REDUCED_FX_DURATION_MS : FX_DURATION_MS;
  const dir = transition.direction === -1 ? -1 : 1;
  const accent = transition.accentColor || "#3B82F6";

  const prevBodyOverflow = document.body.style.overflow;
  const prevBodyPerspective = document.body.style.perspective;
  const prevRootPosition = root.style.position;
  const prevRootZIndex = root.style.zIndex;
  const prevRootWillChange = root.style.willChange;
  const prevRootTransformOrigin = root.style.transformOrigin;

  document.body.style.overflow = "hidden";
  if (!reduced) {
    document.body.style.perspective = "1400px";
  }
  root.style.position = prevRootPosition || "relative";
  root.style.zIndex = ROOT_Z_INDEX;
  root.style.willChange = "transform, opacity, filter";
  root.style.transformOrigin = "50% 50%";

  // Layer 0: Deep kinetic backdrop behind the sliding windows
  const backdrop = createEl("div", {
    position: "fixed",
    inset: "0",
    zIndex: BACKDROP_Z_INDEX,
    pointerEvents: "none",
    background: `radial-gradient(circle at ${dir > 0 ? "72%" : "28%"} 48%, color-mix(in srgb, ${accent} 24%, #090d16) 0%, #05070c 68%)`,
    overflow: "hidden",
  });
  backdrop.dataset.testid = "server-switch-fx";

  const gridOverlay = createEl("div", {
    position: "absolute",
    inset: "-20%",
    backgroundImage: `linear-gradient(to right, rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.045) 1px, transparent 1px)`,
    backgroundSize: "52px 52px",
    opacity: "0.75",
    transform: "translate3d(0, 0, 0)",
  });
  backdrop.appendChild(gridOverlay);

  // Layer 2: Outgoing window screenshot card scrolling off-screen in 3D
  const snapshotFrame = createEl("div", {
    position: "fixed",
    inset: "0",
    zIndex: SNAPSHOT_Z_INDEX,
    pointerEvents: "none",
    overflow: "hidden",
    background: "#0a0d14",
    boxShadow: `0 24px 80px rgba(0, 0, 0, 0.7), 0 0 0 1px color-mix(in srgb, ${accent} 55%, rgba(255,255,255,0.22))`,
    willChange: "transform, opacity, border-radius, filter",
    transformOrigin: "50% 50%",
  });

  if (transition.snapshotDataUrl) {
    const img = createEl("img", {
      width: "100%",
      height: "100%",
      objectFit: "cover",
      display: "block",
      userSelect: "none",
    });
    img.alt = "";
    img.src = transition.snapshotDataUrl;
    snapshotFrame.appendChild(img);
  } else {
    const fallbackLabel = createEl("div", {
      display: "grid",
      placeItems: "center",
      width: "100%",
      height: "100%",
      color: "rgba(255,255,255,0.7)",
      fontSize: "20px",
      fontWeight: "600",
      letterSpacing: "-0.02em",
    });
    fallbackLabel.textContent = transition.fromLabel;
    snapshotFrame.appendChild(fallbackLabel);
  }

  // Layer 3: Full-screen warp streaks, portal seam beam, and pixel sparks canvas
  const width = window.innerWidth || 1280;
  const height = window.innerHeight || 840;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = createEl("canvas", {
    position: "fixed",
    inset: "0",
    width: "100%",
    height: "100%",
    zIndex: CANVAS_Z_INDEX,
    pointerEvents: "none",
  });
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const ctx = canvas.getContext("2d");

  // Layer 4: Center portal pill HUD showing From -> To
  const hud = createEl("div", {
    position: "fixed",
    top: "50%",
    left: "50%",
    transform: "translate(-50%, -50%)",
    zIndex: HUD_Z_INDEX,
    pointerEvents: "none",
    display: "inline-flex",
    alignItems: "center",
    gap: "12px",
    padding: "10px 18px",
    borderRadius: "9999px",
    background: "rgba(10, 12, 18, 0.86)",
    border: `1px solid color-mix(in srgb, ${accent} 60%, rgba(255,255,255,0.22))`,
    boxShadow: `0 18px 46px rgba(0, 0, 0, 0.55), 0 0 28px color-mix(in srgb, ${accent} 32%, transparent)`,
    backdropFilter: "blur(14px)",
    color: "#ffffff",
    fontSize: "13px",
    fontWeight: "600",
    letterSpacing: "-0.01em",
    whiteSpace: "nowrap",
  });

  const fromSpan = createEl("span", { color: "rgba(255,255,255,0.62)" });
  fromSpan.textContent = transition.fromLabel;

  const arrowSpan = createEl("span", {
    color: accent,
    fontSize: "14px",
    fontWeight: "700",
    display: "inline-flex",
    alignItems: "center",
  });
  arrowSpan.textContent = dir > 0 ? "━━▶" : "◀━━";

  const dotSpan = createEl("span", {
    width: "8px",
    height: "8px",
    borderRadius: "9999px",
    background: accent,
    boxShadow: `0 0 10px ${accent}`,
  });

  const toSpan = createEl("span", { color: "#ffffff" });
  toSpan.textContent = transition.toLabel;

  hud.append(fromSpan, arrowSpan, dotSpan, toSpan);
  document.body.append(backdrop, snapshotFrame, canvas, hud);

  const animations: Animation[] = [];
  const trackAnim = (el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
    if (typeof el.animate !== "function") return;
    animations.push(el.animate(keyframes, options));
  };

  if (reduced) {
    trackAnim(snapshotFrame, [{ opacity: 1 }, { opacity: 0 }], {
      duration,
      easing: "ease-out",
      fill: "forwards",
    });
    trackAnim(root, [{ opacity: 0.6 }, { opacity: 1 }], {
      duration,
      easing: "ease-out",
      fill: "forwards",
    });
    trackAnim(
      hud,
      [
        { opacity: 0, transform: "translate(-50%, -50%) scale(0.95)" },
        { opacity: 1, transform: "translate(-50%, -50%) scale(1)", offset: 0.25 },
        { opacity: 0, transform: "translate(-50%, -50%) scale(0.98)" },
      ],
      { duration, easing: "ease-out", fill: "forwards" },
    );
  } else {
    trackAnim(
      gridOverlay,
      [{ transform: "translate3d(0, 0, 0)" }, { transform: `translate3d(${-dir * 260}px, 0, 0)` }],
      { duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
    );
    trackAnim(backdrop, [{ opacity: 0.9 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], {
      duration,
      easing: "ease-out",
      fill: "forwards",
    });
    trackAnim(
      snapshotFrame,
      [
        {
          transform: "translate3d(0, 0, 0) scale(1) rotateY(0deg)",
          borderRadius: "0px",
          filter: "brightness(1)",
          opacity: 1,
        },
        {
          transform: `translate3d(${-dir * 8}%, 0, -70px) scale(0.89) rotateY(${dir * 14}deg)`,
          borderRadius: "18px",
          filter: "brightness(0.96)",
          opacity: 1,
          offset: 0.19,
        },
        {
          transform: `translate3d(${-dir * 124}%, 0, -240px) scale(0.75) rotateY(${dir * 24}deg)`,
          borderRadius: "24px",
          filter: "blur(2px) brightness(0.8)",
          opacity: 0.12,
        },
      ],
      {
        duration: Math.round(duration * 0.88),
        easing: "cubic-bezier(0.32, 0, 0.16, 1)",
        fill: "forwards",
      },
    );
    trackAnim(
      root,
      [
        {
          transform: `translate3d(${dir * 114}%, 0, -140px) scale(0.84) rotateY(${-dir * 16}deg)`,
          opacity: 0.85,
          filter: "brightness(1.06)",
        },
        {
          transform: `translate3d(${-dir * 1.8}%, 0, 12px) scale(1.015) rotateY(${dir * 1.3}deg)`,
          opacity: 1,
          filter: "brightness(1.01)",
          offset: 0.74,
        },
        {
          transform: "translate3d(0, 0, 0) scale(1) rotateY(0deg)",
          opacity: 1,
          filter: "none",
        },
      ],
      {
        duration: Math.round(duration * 0.94),
        easing: "cubic-bezier(0.16, 1, 0.24, 1)",
        fill: "forwards",
      },
    );

    const footerEl = root.querySelector('[data-testid="sidebar-footer"]');
    const sidebarAside = footerEl?.closest("aside");
    if (sidebarAside) {
      trackAnim(
        sidebarAside,
        [{ transform: `translate3d(${dir * 26}px, 0, 0)` }, { transform: "translate3d(0, 0, 0)" }],
        {
          duration: Math.round(duration * 0.65),
          delay: Math.round(duration * 0.26),
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "backwards",
        },
      );
    }

    trackAnim(
      hud,
      [
        {
          opacity: 0,
          transform: `translate(calc(-50% + ${dir * 38}px), -50%) scale(0.84)`,
        },
        {
          opacity: 1,
          transform: "translate(-50%, -50%) scale(1.04)",
          offset: 0.22,
        },
        {
          opacity: 1,
          transform: "translate(-50%, -50%) scale(1)",
          offset: 0.72,
        },
        {
          opacity: 0,
          transform: `translate(calc(-50% - ${dir * 36}px), -50%) scale(0.92)`,
        },
      ],
      { duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
    );
  }

  let rafId = 0;
  let cleaned = false;
  let safetyTimer: ReturnType<typeof setTimeout> | null = null;
  const streaks = reduced ? [] : buildStreaks(width, height, accent, dir);
  const sparks = reduced ? [] : buildSparks(width, height, accent, dir);
  const startedAt = performance.now();
  let lastFrameAt = startedAt;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    cancelAnimationFrame(rafId);
    if (safetyTimer !== null) {
      clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    for (const anim of animations) {
      anim.cancel();
    }
    backdrop.remove();
    snapshotFrame.remove();
    canvas.remove();
    hud.remove();
    document.body.style.overflow = prevBodyOverflow;
    document.body.style.perspective = prevBodyPerspective;
    root.style.position = prevRootPosition;
    root.style.zIndex = prevRootZIndex;
    root.style.willChange = prevRootWillChange;
    root.style.transformOrigin = prevRootTransformOrigin;
    if (activeCleanup === cleanup) activeCleanup = null;
  };
  activeCleanup = cleanup;
  // Guarantee cleanup even if requestAnimationFrame is paused (hidden/occluded/minimized window).
  safetyTimer = setTimeout(cleanup, duration + 250);

  const frame = (now: number) => {
    if (cleaned) return;
    const elapsed = now - startedAt;
    const stepScale = Math.min(3, Math.max(0.1, (now - lastFrameAt) / 16.667));
    lastFrameAt = now;
    const progress = Math.min(1, elapsed / duration);

    if (ctx && !reduced) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Sweeping energy portal beam between the outgoing and incoming windows
      const seamProgress = Math.min(1, Math.max(0, (progress - 0.08) / 0.72));
      if (seamProgress > 0 && seamProgress < 1) {
        const seamX =
          dir > 0 ? width * (1.05 - seamProgress * 1.1) : width * (-0.05 + seamProgress * 1.1);
        const beamAlpha = Math.sin(seamProgress * Math.PI) * 0.55;
        const grad = ctx.createLinearGradient(seamX - 64, 0, seamX + 64, 0);
        grad.addColorStop(0, "transparent");
        grad.addColorStop(0.5, accent);
        grad.addColorStop(1, "transparent");
        ctx.save();
        ctx.globalAlpha = beamAlpha;
        ctx.fillStyle = grad;
        ctx.fillRect(seamX - 64, 0, 128, height);
        ctx.restore();
      }

      // High-velocity warp streaks
      const streakFade = progress < 0.72 ? 1 : Math.max(0, 1 - (progress - 0.72) / 0.28);
      for (const streak of streaks) {
        streak.x += streak.speed * stepScale;
        if (streak.x < -streak.len - 40) streak.x = width + 40;
        if (streak.x > width + streak.len + 40) streak.x = -streak.len - 20;
        ctx.save();
        ctx.globalAlpha = streak.alpha * streakFade;
        ctx.strokeStyle = streak.color;
        ctx.lineWidth = streak.thickness;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(streak.x, streak.y);
        ctx.lineTo(streak.x + dir * streak.len, streak.y);
        ctx.stroke();
        ctx.restore();
      }

      // Chunky geometric sparks along the crossing seam
      if (progress > 0.14) {
        const drag = 0.96 ** stepScale;
        for (const spark of sparks) {
          spark.life += stepScale;
          if (spark.life >= spark.maxLife) continue;
          spark.x += spark.vx * stepScale;
          spark.y += spark.vy * stepScale;
          spark.vx *= drag;
          spark.vy *= drag;
          spark.rotation += spark.vRot * stepScale;
          const sparkAlpha = Math.max(0, 1 - spark.life / spark.maxLife) * streakFade;
          ctx.save();
          ctx.globalAlpha = sparkAlpha;
          ctx.translate(spark.x, spark.y);
          ctx.rotate(spark.rotation);
          ctx.fillStyle = spark.color;
          ctx.fillRect(-spark.size / 2, -spark.size / 2, spark.size, spark.size);
          ctx.restore();
        }
      }
    }

    if (elapsed >= duration) {
      cleanup();
      return;
    }
    rafId = requestAnimationFrame(frame);
  };

  rafId = requestAnimationFrame(frame);
  return cleanup;
}
