// Local addition (BondBot): centralized persistent switches for BondBot-added features.
// Every feature defaults to on when unset while preserving any saved choice.
import { createStoredPreference } from "./stored-preference";

function flag(key: string) {
  return createStoredPreference<boolean>({
    key: `bondbot.feature.${key}`,
    parse: (raw) => raw !== "off",
    serialize: (enabled) => (enabled ? "on" : "off"),
  });
}

export const bondbotFeatures = {
  /** A wave of pixels across the window when a model switch is saved. */
  modelSwitchFx: flag("modelSwitchFx"),
  /** Multiview button and sidebar drag-to-tile for viewing 2–4 bots side-by-side. */
  multiview: flag("multiview"),
  /** Monitor button in the chat header to dock a bot's live screen above the chat. */
  dockedScreen: flag("dockedScreen"),
  /** Live connection signal bars and latency popover in the chat header. */
  connectionBars: flag("connectionBars"),
  /** Live server CPU, RAM, and ping monitor at the bottom of the sidebar. */
  hostStats: flag("hostStats"),
  /** "Stop all" button at the bottom of the sidebar while bots are working. */
  stopAllButton: flag("stopAllButton"),
  /** Chunked resumable uploads for files over the normal limit (up to 10 GiB on web/desktop). */
  largeUploads: flag("largeUploads"),
  /** Built-in hold-to-talk voice note recorder in the chat composer. */
  voiceNotes: flag("voiceNotes"),
  /** Collapse long sent messages over 8 lines behind a "Show more" toggle. */
  foldLongMessages: flag("foldLongMessages"),
} as const;

export type BondBotFeatureKey = keyof typeof bondbotFeatures;

/** Avatars always move, even when the OS asks for reduced motion; `@rakazo/ui-web` reads this. */
export function applyAvatarMotion(): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.avatarMotion = "force";
}

/** Notify the standalone `public/host-stats.js` script whenever the hostStats toggle changes. */
bondbotFeatures.hostStats.subscribe(() => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("bondbot:host-stats-change"));
  }
});
