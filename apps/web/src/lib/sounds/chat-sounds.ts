import type { ProductEvent } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import type { ChatSoundKind } from "../preferences/chat-sound-mutes-pref";
import { mutedChatSoundsPreference } from "../preferences/chat-sound-mutes-pref";
import attentionUrl from "./assets/attention.m4a";
import errorUrl from "./assets/error.m4a";
import sentUrl from "./assets/sent.m4a";
import sentUrl2 from "./assets/sent-2.m4a";
import sentUrl3 from "./assets/sent-3.m4a";
import sentUrl4 from "./assets/sent-4.m4a";
import workingUrl from "./assets/working.m4a";
import workingUrl2 from "./assets/working-2.m4a";
import workingUrl3 from "./assets/working-3.m4a";
import workingUrl4 from "./assets/working-4.m4a";
import type { ChatSoundCue, StreamedChars } from "./chat-sound-events";
import { chatSoundFor } from "./chat-sound-events";
import type { TickState } from "./tick-plan";
import { idleTicks, nextVariant, planTicks } from "./tick-plan";
import type { TickVoice } from "./tick-voices";
import { renderVoice, THINKING_VOICES, TYPING_VOICES, voiceFor } from "./tick-voices";

/** The everyday cues have several versions. The two that ask for you stay recognisable. */
const CUE_URLS: Record<ChatSoundCue, string[]> = {
  sent: [sentUrl, sentUrl2, sentUrl3, sentUrl4],
  working: [workingUrl, workingUrl2, workingUrl3, workingUrl4],
  attention: [attentionUrl],
  error: [errorUrl],
};

const CUE_KINDS: Record<ChatSoundCue, ChatSoundKind> = {
  sent: "sent",
  working: "tools",
  attention: "attention",
  error: "error",
};
/** The sounds that only keep you company play far under the ones that ask for you. */
const CUE_LEVELS: Record<ChatSoundCue, number> = {
  sent: 0.6,
  working: 0.25,
  attention: 1,
  error: 1,
};

const muted = (kind: ChatSoundKind) => mutedChatSoundsPreference.get().includes(kind);

/** A cue for the same chat inside this window plays once, whichever stream reported it first. */
const REPEAT_MS: Record<ChatSoundCue, number> = {
  sent: 300,
  working: 1_200,
  attention: 5_000,
  error: 5_000,
};

/** Barely there: thinking and typing should be noticed only if you listen for them. */
const TICK_PEAK = 0.022;
const VOICES: Record<keyof StreamedChars, readonly TickVoice[]> = {
  thinking: THINKING_VOICES,
  typing: TYPING_VOICES,
};
/** Each pitch is rendered as a few slightly detuned takes, so no two ticks in a row match. */
const TAKES = 3;
const DETUNE = 0.05;

type TickBank = { ticks: AudioBuffer[]; tocks: AudioBuffer[] };
type TickStream = { state: TickState; tock: boolean };

class ChatSounds {
  private enabled = false;
  private ctx: AudioContext | null = null;
  private output: AudioNode | null = null;
  private cues = new Map<string, Promise<AudioBuffer>>();
  private lastVariant = new Map<ChatSoundCue, number>();
  private tickBanks = new Map<TickVoice, TickBank>();
  /** Each bot's thinking and typing tick on their own, even when two bots stream at once. */
  private tickStreams = new Map<string, TickStream>();
  private lastPlayed = new Map<string, number>();
  private previewSources: AudioBufferSourceNode[] = [];
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private previewToken = 0;

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    // Switched off, the audio device is let go; the next gesture after switching on resumes it.
    if (!enabled && this.ctx?.state === "running") {
      void bestEffort("suspend chat sounds", this.ctx.suspend());
    }
  }

  /** Stops any currently playing settings audition sound. */
  stopPreview() {
    this.previewToken += 1;
    if (this.previewTimer !== null) {
      clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    for (const source of this.previewSources) {
      try {
        source.stop();
      } catch {
        // Already ended.
      }
    }
    this.previewSources = [];
  }

  /** Auditions a file-based cue directly from Settings, even while muted or disabled. */
  async previewCue(cue: ChatSoundCue): Promise<number> {
    this.stopPreview();
    const token = this.previewToken;
    const ctx = await this.resumeForPreview();
    if (!ctx || token !== this.previewToken) return 0;
    const buffer = await this.cue(ctx, cue);
    if (token !== this.previewToken) return 0;
    const source = this.start(ctx, buffer, ctx.currentTime, CUE_LEVELS[cue]);
    if (source) this.previewSources.push(source);
    const durationMs = Math.max(250, Math.round(buffer.duration * 1000));
    this.schedulePreviewCleanup(durationMs, token);
    return durationMs;
  }

  /** Auditions a synthesized thinking or typing voice directly from Settings. */
  async previewVoice(kind: keyof StreamedChars, voiceIndex = 0): Promise<number> {
    this.stopPreview();
    const token = this.previewToken;
    const ctx = await this.resumeForPreview();
    if (!ctx || token !== this.previewToken) return 0;
    const voices = VOICES[kind];
    const voice = voices[voiceIndex] ?? voices[0];
    if (!voice) return 0;
    const bank = this.tickBank(ctx, voice);
    const step = kind === "thinking" ? 0.11 : 0.065;
    const count = kind === "thinking" ? 5 : 7;
    const baseTime = ctx.currentTime + 0.015;
    // Audition level is clearly audible on laptop/phone speakers without clipping.
    const gain = Math.min(0.45, 0.12 * voice.level);
    for (let i = 0; i < count; i += 1) {
      const takes = i % 2 === 1 ? bank.tocks : bank.ticks;
      const buffer = takes[i % takes.length];
      if (!buffer) continue;
      const source = this.start(ctx, buffer, baseTime + i * step, gain);
      if (source) this.previewSources.push(source);
    }
    const durationMs = Math.round((count * step + voice.length) * 1000);
    this.schedulePreviewCleanup(durationMs, token);
    return durationMs;
  }

  private async resumeForPreview(): Promise<AudioContext | null> {
    const ctx = this.context();
    if (!ctx) return null;
    if (ctx.state === "suspended") {
      await bestEffort("resume chat sounds for preview", ctx.resume());
    }
    return ctx.state === "running" ? ctx : null;
  }

  private schedulePreviewCleanup(durationMs: number, token: number) {
    if (this.previewTimer !== null) {
      clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    this.previewTimer = setTimeout(() => {
      if (token !== this.previewToken) return;
      this.previewTimer = null;
      this.previewSources = [];
      if (!this.enabled && this.ctx?.state === "running") {
        void bestEffort("suspend chat sounds after preview", this.ctx.suspend());
      }
    }, durationMs + 200);
  }

  /** Browsers start audio only after a gesture, so the shell calls this from one. */
  unlock() {
    if (!this.enabled) return;
    const ctx = this.context();
    if (ctx?.state === "suspended") void bestEffort("resume chat sounds", ctx.resume());
  }

  /** A sound for a live event in the open chat. */
  threadEvent(
    event: Pick<ProductEvent, "type" | "payload" | "createdAt" | "threadId" | "botId">,
    meId: string | undefined,
  ) {
    if (!this.enabled) return;
    const sound = chatSoundFor(event, meId);
    if (!sound) return;
    if ("cue" in sound) this.play(sound.cue, event.threadId);
    else {
      this.streamed(event.botId, "thinking", sound.streamed.thinking);
      this.streamed(event.botId, "typing", sound.streamed.typing);
    }
  }

  play(cue: ChatSoundCue, threadId: string) {
    const ctx = this.running();
    if (!ctx || muted(CUE_KINDS[cue])) return;
    const key = `${threadId}:${cue}`;
    const now = Date.now();
    if (now - (this.lastPlayed.get(key) ?? Number.NEGATIVE_INFINITY) < REPEAT_MS[cue]) return;
    this.lastPlayed.set(key, now);
    void bestEffort(
      "play chat sound",
      this.cue(ctx, cue).then((buffer) =>
        this.start(ctx, buffer, ctx.currentTime, CUE_LEVELS[cue]),
      ),
    );
  }

  private streamed(botId: string, kind: keyof StreamedChars, chars: number) {
    if (chars <= 0) return;
    if (typeof document !== "undefined" && document.hidden) return;
    const ctx = this.running();
    if (!ctx || muted(kind)) return;
    const voices = VOICES[kind];
    const voice = voices[voiceFor(botId, voices.length)];
    if (!voice) return;
    const key = `${botId}:${kind}`;
    const stream = this.tickStreams.get(key) ?? { state: idleTicks, tock: false };
    const planned = planTicks(chars, ctx.currentTime, stream.state);
    stream.state = planned.state;
    this.tickStreams.set(key, stream);
    const bank = this.tickBank(ctx, voice);
    for (const at of planned.times) {
      const takes = stream.tock ? bank.tocks : bank.ticks;
      stream.tock = !stream.tock;
      const buffer = takes[Math.floor(Math.random() * takes.length)];
      if (buffer)
        this.start(ctx, buffer, at, TICK_PEAK * voice.level * (0.6 + Math.random() * 0.4));
    }
  }

  private tickBank(ctx: AudioContext, voice: TickVoice): TickBank {
    const cached = this.tickBanks.get(voice);
    if (cached) return cached;
    const render = (pitches: number[]) =>
      pitches.flatMap((pitch) =>
        Array.from({ length: TAKES }, () => {
          const data = renderVoice(
            voice,
            pitch * (1 + (Math.random() * 2 - 1) * DETUNE),
            ctx.sampleRate,
          );
          const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
          buffer.copyToChannel(data, 0);
          return buffer;
        }),
      );
    const bank = { ticks: render(voice.ticks), tocks: render(voice.tocks) };
    this.tickBanks.set(voice, bank);
    return bank;
  }

  private start(
    ctx: AudioContext,
    buffer: AudioBuffer,
    at: number,
    level: number,
  ): AudioBufferSourceNode | null {
    if (!this.output) return null;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = level;
    source.connect(gain).connect(this.output);
    source.start(at);
    return source;
  }

  private cue(ctx: AudioContext, cue: ChatSoundCue): Promise<AudioBuffer> {
    const urls = CUE_URLS[cue];
    const variant = nextVariant(urls.length, this.lastVariant.get(cue) ?? -1);
    this.lastVariant.set(cue, variant);
    const url = urls[variant]!;
    let loading = this.cues.get(url);
    if (!loading) {
      loading = fetch(url)
        .then((response) => response.arrayBuffer())
        .then((bytes) => ctx.decodeAudioData(bytes));
      // A failed load is tried again next time.
      loading.catch(() => this.cues.delete(url));
      this.cues.set(url, loading);
    }
    return loading;
  }

  /** Sounds made before the first gesture would all burst out at once when it comes. */
  private running(): AudioContext | null {
    if (!this.enabled) return null;
    const ctx = this.context();
    return ctx?.state === "running" ? ctx : null;
  }

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof AudioContext === "undefined") return null;
    const ctx = new AudioContext();
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 5_000;
    lowpass.connect(ctx.destination);
    this.ctx = ctx;
    this.output = lowpass;
    return ctx;
  }
}

export const chatSounds = new ChatSounds();
