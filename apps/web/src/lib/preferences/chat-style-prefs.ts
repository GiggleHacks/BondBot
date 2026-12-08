import { bestEffort } from "@rakazo/logging/best-effort";
import { createStoredPreference } from "./stored-preference";

export const CHAT_PALETTES = [
  "off",
  "spectrum",
  "spectrum-pastel",
  "spectrum-neon",
  "spectrum-tactical",
  "spectrum-cobalt",
  "spectrum-ember",
  "spectrum-matrix",
  "spectrum-proton",
  "spectrum-monokai",
  "spectrum-ebony",
  "spectrum-whatsapp",
] as const;

export type ChatPalette = (typeof CHAT_PALETTES)[number];

/** Palettes that were retired, and the earlier on/off switch's "on": all now read as Spectrum. */
const RETIRED_PALETTES = [
  "on",
  "quiet",
  "sleek",
  "midnight",
  "belge",
  "monokai",
  "steel",
  "cobalt",
  "glacier",
  "carbon",
  "mint",
];

export function isSpectrumPalette(palette: ChatPalette): boolean {
  return palette.startsWith("spectrum");
}

export function parseChatPalette(raw: string | null): ChatPalette {
  if (raw !== null && RETIRED_PALETTES.includes(raw)) return "spectrum";
  return CHAT_PALETTES.includes(raw as ChatPalette) ? (raw as ChatPalette) : "off";
}

/**
 * Off by default: the app stays monochrome unless someone asks for colour. Sets `data-chat-colors`,
 * which chat-style.css reads; public/theme.js sets it too, so a reload paints in it from the start.
 */
export const chatPalettePreference = createStoredPreference<ChatPalette>({
  key: "bondbot.chatColors",
  parse: parseChatPalette,
  serialize: (palette) => (palette === "off" ? null : palette),
});

export function applyChatPalette(): void {
  if (typeof document === "undefined") return;
  const palette = chatPalettePreference.get();
  if (palette === "off") delete document.documentElement.dataset.chatColors;
  else document.documentElement.dataset.chatColors = palette;
}

chatPalettePreference.subscribe(applyChatPalette);

/** On by default: replies run out in a quick burst of typing unless turned off. */
export const typingEffectPreference = createStoredPreference<boolean>({
  key: "bondbot.typingEffect",
  parse: (raw) => raw !== "off",
  serialize: (enabled) => (enabled ? "on" : "off"),
});

/** Each typeface ships with the app and downloads only once someone picks it. */
const FONT_FACES = {
  inter: () => import("@fontsource-variable/inter"),
  geist: () => import("@fontsource-variable/geist"),
  serif: () => import("@fontsource-variable/source-serif-4"),
  rounded: () => import("@fontsource-variable/nunito"),
  mono: () => import("@fontsource-variable/jetbrains-mono"),
} as const;

export type AppFont = "system" | keyof typeof FONT_FACES;

export const APP_FONTS: readonly AppFont[] = ["system", ...(Object.keys(FONT_FACES) as AppFont[])];

function isAppFont(value: string | null): value is AppFont {
  return APP_FONTS.includes(value as AppFont);
}

export const appFontPreference = createStoredPreference<AppFont>({
  key: "bondbot.font",
  parse: (raw) => (isAppFont(raw) ? raw : "system"),
  serialize: (font) => (font === "system" ? null : font),
});

/** Sets `data-font` (which chat-style.css reads) and loads the chosen typeface. */
export function applyAppFont(): void {
  if (typeof document === "undefined") return;
  const font = appFontPreference.get();
  if (font === "system") {
    delete document.documentElement.dataset.font;
    return;
  }
  document.documentElement.dataset.font = font;
  void bestEffort(`load ${font} font`, FONT_FACES[font]());
}

appFontPreference.subscribe(applyAppFont);

export const TEXT_SIZES = ["default", "large"] as const;

export type TextSize = (typeof TEXT_SIZES)[number];

/** Large raises the small and body text one step (chat-style.css); headings keep their size. */
export const textSizePreference = createStoredPreference<TextSize>({
  key: "bondbot.textSize",
  parse: (raw) => (raw === "large" ? "large" : "default"),
  serialize: (size) => (size === "default" ? null : size),
});

/** Sets `data-text-size`, which chat-style.css reads; public/theme.js sets it before first paint. */
export function applyTextSize(): void {
  if (typeof document === "undefined") return;
  if (textSizePreference.get() === "large") document.documentElement.dataset.textSize = "large";
  else delete document.documentElement.dataset.textSize;
}

textSizePreference.subscribe(applyTextSize);
