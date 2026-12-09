import { bestEffort } from "@rakazo/logging/best-effort";

const MAX_STAGGERED_CHIMES = 4;
const STAGGER_SEC = 0.09;
// Soft ascending pentatonic pitches (E5, G5, A5, C6) for a light pop-chime cascade.
const CHIME_FREQS = [659.25, 783.99, 880.0, 1046.5] as const;

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!sharedCtx || sharedCtx.state === "closed") {
      sharedCtx = new Ctor();
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

/**
 * Unlocks Web Audio synchronously inside a click/submit handler so creation chimes still play
 * after async RPCs settle.
 */
export function primeBotCreateAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    void bestEffort("resume bot create audio", ctx.resume());
  }
}

/**
 * Plays `count` subtle, soft ascending pop/ding chimes staggered to match the sidebar's
 * pixelate-in bot entrance. Silent when Web Audio is unavailable.
 */
export function playBotCreateSounds(count: number): void {
  const notes = Math.min(MAX_STAGGERED_CHIMES, Math.max(0, Math.floor(count)));
  if (notes <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    void bestEffort("resume bot create audio", ctx.resume());
  }

  const now = ctx.currentTime;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(2400, now);
  filter.Q.setValueAtTime(0.6, now);
  filter.connect(ctx.destination);

  for (let i = 0; i < notes; i += 1) {
    const start = now + i * STAGGER_SEC;
    const freq = CHIME_FREQS[i] ?? CHIME_FREQS[CHIME_FREQS.length - 1]!;

    // Soft rounded ding.
    const ding = ctx.createOscillator();
    const dingGain = ctx.createGain();
    ding.type = "sine";
    ding.frequency.setValueAtTime(freq, start);
    dingGain.gain.setValueAtTime(0.0001, start);
    dingGain.gain.linearRampToValueAtTime(0.048, start + 0.008);
    dingGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
    ding.connect(dingGain);
    dingGain.connect(filter);
    ding.start(start);
    ding.stop(start + 0.22);

    // Subtle warm bubble pop transient underneath.
    const pop = ctx.createOscillator();
    const popGain = ctx.createGain();
    pop.type = "triangle";
    pop.frequency.setValueAtTime(freq * 0.75, start);
    pop.frequency.exponentialRampToValueAtTime(freq * 0.5, start + 0.045);
    popGain.gain.setValueAtTime(0.0001, start);
    popGain.gain.linearRampToValueAtTime(0.032, start + 0.005);
    popGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.06);
    pop.connect(popGain);
    popGain.connect(filter);
    pop.start(start);
    pop.stop(start + 0.07);
  }
}
