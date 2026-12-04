/** A tiny synthesized sound played while a bot's text streams in. Pitches in Hz, times in seconds. */
export type TickVoice = {
  id: string;
  name: string;
  /** Pitches for alternate ticks and tocks, so a patter never sounds like one note repeating. */
  ticks: number[];
  tocks: number[];
  length: number;
  /** How loud it plays against the other voices. */
  level: number;
  pulses: number[];
  pulseLength: number;
  shape: "soft" | "held";
  wobble?: number;
  hiss?: number;
  cutoff: number;
  /** Extra carriers, each this fraction above or below the pitch. */
  detunes?: number[];
};

const RADAR_BLIP: TickVoice = {
  id: "radar-blip",
  name: "Radar blip",
  ticks: [600],
  tocks: [520],
  length: 0.022,
  level: 0.7,
  pulses: [0, 0.012],
  pulseLength: 0.006,
  shape: "soft",
  cutoff: 1_500,
};

const NUMBERS_STATION: TickVoice = {
  id: "numbers-station",
  name: "Numbers station",
  ticks: [440],
  tocks: [415],
  length: 0.056,
  level: 0.35,
  pulses: [0],
  pulseLength: 0.05,
  shape: "held",
  wobble: 0.004,
  hiss: 0.08,
  cutoff: 1_200,
};

const TRITONE: TickVoice = {
  ...NUMBERS_STATION,
  id: "tritone",
  name: "Tritone",
  ticks: [400],
  tocks: [380],
  length: 0.066,
  level: 0.4,
  pulseLength: 0.06,
  hiss: 0.06,
  cutoff: 1_100,
  detunes: [Math.SQRT2 - 1],
};

const CLUSTER: TickVoice = {
  id: "cluster",
  name: "Cluster",
  ticks: [420],
  tocks: [400],
  length: 0.066,
  level: 0.4,
  pulses: [0],
  pulseLength: 0.06,
  shape: "held",
  hiss: 0.05,
  cutoff: 1_000,
  detunes: [0.06, -0.055],
};

const PIN_DROP: TickVoice = {
  id: "pin-drop",
  name: "Pin drop",
  ticks: [900],
  tocks: [820],
  length: 0.004,
  level: 0.7,
  pulses: [0],
  pulseLength: 0.003,
  shape: "soft",
  cutoff: 1_400,
};

export const THINKING_VOICES: readonly TickVoice[] = [
  RADAR_BLIP,
  NUMBERS_STATION,
  TRITONE,
  CLUSTER,
];
export const TYPING_VOICES: readonly TickVoice[] = [PIN_DROP];

/** Each bot keeps one voice, picked by its id, so it sounds the same in every chat and on every device. */
export function voiceFor(botId: string, count: number): number {
  let hash = 2_166_136_261;
  for (let i = 0; i < botId.length; i += 1)
    hash = Math.imul(hash ^ botId.charCodeAt(i), 16_777_619);
  return (hash >>> 0) % count;
}

const TAU = 2 * Math.PI;
const PULSE_LEVELS = [1, 0.6];
const ENVELOPES = {
  soft: (t: number, d: number) => (t < 0 || t > d ? 0 : 0.5 - 0.5 * Math.cos((TAU * t) / d)),
  held: (t: number, d: number) => (t < 0 || t > d ? 0 : Math.min(1, t / 0.003, (d - t) / 0.004)),
};

function lowpass(cutoff: number, rate: number) {
  const w = (TAU * cutoff) / rate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / Math.SQRT2;
  const a0 = 1 + alpha;
  const b0 = (1 - cos) / 2 / a0;
  const b1 = (1 - cos) / a0;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x: number) => {
    const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

/** One take of a voice at one pitch, peak-normalized. */
export function renderVoice(
  voice: TickVoice,
  pitch: number,
  rate: number,
  random: () => number = Math.random,
): Float32Array<ArrayBuffer> {
  const length = Math.max(8, Math.round(rate * voice.length));
  const data = new Float32Array(length);
  const filter = lowpass(voice.cutoff, rate);
  const envelope = ENVELOPES[voice.shape];
  const ratios = [1, ...(voice.detunes ?? []).map((detune) => 1 + detune)];
  const weight = ratios.length > 1 ? 0.6 : 1;
  const phases = ratios.map(() => 0);
  const fadeFrom = length - Math.round(rate * 0.002);
  let peak = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / rate;
    let level = 0;
    voice.pulses.forEach((start, k) => {
      level += (PULSE_LEVELS[k] ?? 0.6) * envelope(t - start, voice.pulseLength);
    });
    const bent = pitch * (1 + (voice.wobble ?? 0) * Math.sin(TAU * 5 * t));
    let tone = 0;
    ratios.forEach((ratio, k) => {
      phases[k] = (phases[k] ?? 0) + (bent * ratio) / rate;
      tone += Math.sin(TAU * (phases[k] ?? 0));
    });
    let sample = filter(tone * level * weight + (voice.hiss ?? 0) * (random() * 2 - 1));
    if (i > fadeFrom) sample *= (length - i) / (length - fadeFrom);
    data[i] = sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  for (let i = 0; i < length; i += 1) data[i] = (data[i] ?? 0) / (peak || 1);
  return data;
}
