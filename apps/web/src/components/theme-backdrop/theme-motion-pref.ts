// Local addition (BondBot): whether an animated theme's animation moves behind the chat.
import { createStoredPreference } from "../../lib/preferences/stored-preference";

/** "system" follows the device's reduce-motion setting; On and Off are the person's own choice. */
export type ThemeMotion = "system" | "on" | "off";

export const themeMotionPreference = createStoredPreference<ThemeMotion>({
  key: "bondbot.themeMotion",
  parse: (raw) => (raw === "on" || raw === "off" ? raw : "system"),
  serialize: (choice) => (choice === "system" ? null : choice),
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
