// Local addition (BondBot): centralized persistent switches for BondBot-added features.
// Every newly optional feature defaults to off for fresh users while preserving any saved choice.
import { createStoredPreference } from "./stored-preference";

function flag(key: string) {
  return createStoredPreference<boolean>({
    key: `bondbot.feature.${key}`,
    parse: (raw) => raw === "on",
    serialize: (enabled) => (enabled ? "on" : "off"),
  });
}

export const bondbotFeatures = {
  /** Clickable model vendor chip & quick-switcher dropdown in the chat header. */
  quickModelSwitcher: flag("quickModelSwitcher"),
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
  /** Keep bot avatars animating even when the OS asks for reduced motion. */
  forceAvatarMotion: flag("forceAvatarMotion"),
} as const;

export type BondBotFeatureKey = keyof typeof bondbotFeatures;

/** Syncs the avatar-motion preference onto `<html>` so `@rakazo/ui-web` can react live. */
export function applyAvatarMotion(): void {
  if (typeof document === "undefined") return;
  if (bondbotFeatures.forceAvatarMotion.get()) {
    document.documentElement.dataset.avatarMotion = "force";
  } else {
    delete document.documentElement.dataset.avatarMotion;
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("bondbot:avatar-motion-change"));
  }
}

bondbotFeatures.forceAvatarMotion.subscribe(applyAvatarMotion);

/** Notify the standalone `public/host-stats.js` script whenever the hostStats toggle changes. */
bondbotFeatures.hostStats.subscribe(() => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("bondbot:host-stats-change"));
  }
});
