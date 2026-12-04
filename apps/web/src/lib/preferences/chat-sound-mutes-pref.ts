import { createStoredPreference } from "./stored-preference";

/** Each individual chat sound a person can enable or mute on this device. */
export const CHAT_SOUND_KINDS = [
  "sent",
  "thinking",
  "typing",
  "tools",
  "attention",
  "error",
] as const;
export type ChatSoundKind = (typeof CHAT_SOUND_KINDS)[number];

export const mutedChatSoundsPreference = createStoredPreference<readonly ChatSoundKind[]>({
  key: "bondbot.mutedChatSounds",
  parse: (raw) => {
    if (!raw) return [];
    const tokens = new Set(raw.split(","));
    // Preserve older saved "alerts" mutes by mapping them to both attention and error.
    if (tokens.has("alerts")) {
      tokens.add("attention");
      tokens.add("error");
    }
    return CHAT_SOUND_KINDS.filter((kind) => tokens.has(kind));
  },
  serialize: (muted) => (muted.length ? muted.join(",") : null),
});

export function setChatSoundMuted(kind: ChatSoundKind, muted: boolean): void {
  const others = mutedChatSoundsPreference.get().filter((other) => other !== kind);
  mutedChatSoundsPreference.set(muted ? [...others, kind] : others);
}
