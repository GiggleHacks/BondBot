// Local addition (BondBot): whether an animated theme's animation moves behind the chat.
import { createStoredPreference } from "../../lib/preferences/stored-preference";

/** "off" is the default for fresh users; "on" plays even with OS reduced motion; "system" follows OS. */
export type ThemeMotion = "system" | "on" | "off";

export const themeMotionPreference = createStoredPreference<ThemeMotion>({
  key: "bondbot.themeMotion",
  parse: (raw) => (raw === "on" || raw === "system" ? raw : "off"),
  serialize: (choice) => choice,
});

export function systemReducesMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Turning the switch on plays the animation even where the device asks for reduced motion. */
export function themeMotionMoves(choice: ThemeMotion, reduced: boolean): boolean {
  return choice === "on" || (choice === "system" && !reduced);
}
