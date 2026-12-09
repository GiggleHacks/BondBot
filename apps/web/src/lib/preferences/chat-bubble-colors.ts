// Local addition (BondBot): user-configurable universal chat colors with a guaranteed
// contrast gap between human and bot bubbles, independent of each bot's avatar color.
import { createStoredPreference } from "./stored-preference";

export type ChatBubbleTheme = {
  preset: string;
  userBackground: string;
  userForeground: string;
  botBackground: string;
  botForeground: string;
  /** Custom chat surface hex, or null to follow the active app Theme background. */
  chatBackground: string | null;
};

export type ChatBubblePreset = Omit<ChatBubbleTheme, "preset"> & {
  id: string;
  label: string;
  /** Preview card backdrop shown in the preset grid when chatBackground is null. */
  cardPreviewBackground: string;
};

export const CHAT_BUBBLE_PRESETS: readonly ChatBubblePreset[] = [
  {
    id: "telegram",
    label: "Telegram",
    userBackground: "#2b5278",
    userForeground: "#ffffff",
    botBackground: "#182533",
    botForeground: "#f5f5f5",
    chatBackground: null,
    cardPreviewBackground: "#0e1621",
  },
  {
    id: "imessage",
    label: "iMessage",
    userBackground: "#0b63d6",
    userForeground: "#ffffff",
    botBackground: "#262629",
    botForeground: "#f5f5f5",
    chatBackground: null,
    cardPreviewBackground: "#121214",
  },
  {
    id: "tinted",
    label: "Tinted",
    userBackground: "#2b5278",
    userForeground: "#ffffff",
    botBackground: "#182533",
    botForeground: "#f5f5f5",
    chatBackground: "#0e1621",
    cardPreviewBackground: "#0e1621",
  },
  {
    id: "forest",
    label: "Forest",
    userBackground: "#005c4b",
    userForeground: "#ffffff",
    botBackground: "#202c33",
    botForeground: "#e9edef",
    chatBackground: "#0b141a",
    cardPreviewBackground: "#0b141a",
  },
  {
    id: "whatsapp",
    label: "WhatsApp",
    userBackground: "#144d37",
    userForeground: "#e9edef",
    botBackground: "#242625",
    botForeground: "#e9edef",
    chatBackground: "#161717",
    cardPreviewBackground: "#161717",
  },
  {
    id: "daylight",
    label: "Daylight",
    userBackground: "#1d6ce0",
    userForeground: "#ffffff",
    botBackground: "#ffffff",
    botForeground: "#1c1c1c",
    chatBackground: "#e6ebee",
    cardPreviewBackground: "#e6ebee",
  },
];

export const USER_BUBBLE_SWATCHES: readonly { label: string; hex: string }[] = [
  { label: "Telegram Blue", hex: "#2b5278" },
  { label: "iMessage Blue", hex: "#0b63d6" },
  { label: "Sky", hex: "#0284c7" },
  { label: "Forest", hex: "#005c4b" },
  { label: "WhatsApp Green", hex: "#144d37" },
  { label: "Plum", hex: "#7c3aed" },
  { label: "Berry", hex: "#9d365c" },
  { label: "Copper", hex: "#9a4a1a" },
  { label: "Slate", hex: "#475569" },
  { label: "Ochre", hex: "#8c6d1f" },
];

export const DEFAULT_CHAT_BUBBLE_THEME: ChatBubbleTheme = {
  preset: "telegram",
  userBackground: "#2b5278",
  userForeground: "#ffffff",
  botBackground: "#182533",
  botForeground: "#f5f5f5",
  chatBackground: null,
};

const HEX_RE = /^#([0-9a-f]{6})$/i;

export function normalizeHex(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (HEX_RE.test(trimmed)) return trimmed.toLowerCase();
  const short = /^#([0-9a-f]{3})$/i.exec(trimmed);
  if (short?.[1]) {
    const [r, g, b] = short[1].split("");
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback.toLowerCase();
}

function hexChannels(hex: string): [number, number, number] {
  const clean = normalizeHex(hex, "#000000").slice(1);
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexChannels(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [high, low] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

function rgbDistance(a: string, b: string): number {
  const [ar, ag, ab] = hexChannels(a);
  const [br, bg, bb] = hexChannels(b);
  return Math.hypot(ar - br, ag - bg, ab - bb);
}

/** True when two colors look identical or too similar to distinguish at a glance. */
export function areColorsTooClose(a: string, b: string): boolean {
  const na = normalizeHex(a, "#000000");
  const nb = normalizeHex(b, "#ffffff");
  if (na === nb) return true;
  return rgbDistance(na, nb) < 42 && contrastRatio(na, nb) < 1.35;
}

/** Pick readable white or near-black text for a bubble fill. */
export function contrastingForeground(backgroundHex: string): string {
  return contrastRatio("#ffffff", backgroundHex) >= contrastRatio("#111827", backgroundHex)
    ? "#ffffff"
    : "#111827";
}

function mixHex(a: string, b: string, weightB: number): string {
  const [ar, ag, ab] = hexChannels(a);
  const [br, bg, bb] = hexChannels(b);
  const t = Math.min(1, Math.max(0, weightB));
  const toHex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
  return `#${toHex(ar * (1 - t) + br * t)}${toHex(ag * (1 - t) + bg * t)}${toHex(ab * (1 - t) + bb * t)}`;
}

/** Shift `candidate` away from `anchor` whenever the two colors would look the same. */
export function distinctBubbleColor(anchorHex: string, candidateHex: string): string {
  const anchor = normalizeHex(anchorHex, "#2b5278");
  const candidate = normalizeHex(candidateHex, "#182533");
  if (!areColorsTooClose(anchor, candidate)) return candidate;

  const anchorLum = relativeLuminance(anchor);
  const target = anchorLum < 0.25 ? "#e2e8f0" : "#182533";
  for (let step = 1; step <= 10; step += 1) {
    const shifted = mixHex(candidate, target, step * 0.1);
    if (!areColorsTooClose(anchor, shifted)) return shifted;
  }
  return anchorLum < 0.25 ? "#475569" : "#182533";
}

/** Guarantee that bot and human bubble fills always differ, preserving readability. */
export function enforceDistinctBubbles(
  theme: ChatBubbleTheme,
  anchorSide: "user" | "bot" = "user",
): ChatBubbleTheme {
  const userBackground = normalizeHex(
    theme.userBackground,
    DEFAULT_CHAT_BUBBLE_THEME.userBackground,
  );
  const botBackground = normalizeHex(theme.botBackground, DEFAULT_CHAT_BUBBLE_THEME.botBackground);
  if (!areColorsTooClose(userBackground, botBackground)) {
    return { ...theme, userBackground, botBackground };
  }
  if (anchorSide === "user") {
    const nextBot = distinctBubbleColor(userBackground, botBackground);
    const nextBotFg =
      contrastRatio(theme.botForeground, nextBot) >= 4.5
        ? theme.botForeground
        : contrastingForeground(nextBot);
    return { ...theme, userBackground, botBackground: nextBot, botForeground: nextBotFg };
  }
  const nextUser = distinctBubbleColor(botBackground, userBackground);
  const nextUserFg =
    contrastRatio(theme.userForeground, nextUser) >= 4.5
      ? theme.userForeground
      : contrastingForeground(nextUser);
  return { ...theme, botBackground, userBackground: nextUser, userForeground: nextUserFg };
}

export function isLightSurface(hex: string): boolean {
  return relativeLuminance(hex) > 0.35;
}

function parseChatBubbleTheme(raw: string | null): ChatBubbleTheme {
  if (!raw) return DEFAULT_CHAT_BUBBLE_THEME;
  try {
    const parsed = JSON.parse(raw) as Partial<ChatBubbleTheme> | null;
    if (!parsed || typeof parsed !== "object") return DEFAULT_CHAT_BUBBLE_THEME;
    const preset =
      typeof parsed.preset === "string" && parsed.preset.trim() ? parsed.preset : "custom";
    const userBackground = normalizeHex(
      typeof parsed.userBackground === "string" ? parsed.userBackground : "",
      DEFAULT_CHAT_BUBBLE_THEME.userBackground,
    );
    const botBackground = normalizeHex(
      typeof parsed.botBackground === "string" ? parsed.botBackground : "",
      DEFAULT_CHAT_BUBBLE_THEME.botBackground,
    );
    const userForeground = normalizeHex(
      typeof parsed.userForeground === "string" ? parsed.userForeground : "",
      contrastingForeground(userBackground),
    );
    const botForeground = normalizeHex(
      typeof parsed.botForeground === "string" ? parsed.botForeground : "",
      contrastingForeground(botBackground),
    );
    const chatBackground =
      typeof parsed.chatBackground === "string" && parsed.chatBackground.trim()
        ? normalizeHex(parsed.chatBackground, "#0e1621")
        : null;
    return enforceDistinctBubbles({
      preset,
      userBackground,
      userForeground,
      botBackground,
      botForeground,
      chatBackground,
    });
  } catch {
    return DEFAULT_CHAT_BUBBLE_THEME;
  }
}

function serializeChatBubbleTheme(theme: ChatBubbleTheme): string | null {
  const isDefault =
    theme.preset === DEFAULT_CHAT_BUBBLE_THEME.preset &&
    theme.userBackground === DEFAULT_CHAT_BUBBLE_THEME.userBackground &&
    theme.userForeground === DEFAULT_CHAT_BUBBLE_THEME.userForeground &&
    theme.botBackground === DEFAULT_CHAT_BUBBLE_THEME.botBackground &&
    theme.botForeground === DEFAULT_CHAT_BUBBLE_THEME.botForeground &&
    theme.chatBackground === DEFAULT_CHAT_BUBBLE_THEME.chatBackground;
  return isDefault ? null : JSON.stringify(theme);
}

export const chatBubbleThemePreference = createStoredPreference<ChatBubbleTheme>({
  key: "bondbot.chatBubbleTheme",
  parse: parseChatBubbleTheme,
  serialize: serializeChatBubbleTheme,
});

export function presetToBubbleTheme(preset: ChatBubblePreset): ChatBubbleTheme {
  return {
    preset: preset.id,
    userBackground: preset.userBackground,
    userForeground: preset.userForeground,
    botBackground: preset.botBackground,
    botForeground: preset.botForeground,
    chatBackground: preset.chatBackground,
  };
}

/** Surface tokens when the user picks a custom chat background color. */
export function chatSurfaceTokens(
  chatBackground: string | null,
): Record<string, string> | undefined {
  if (!chatBackground) return undefined;
  const light = isLightSurface(chatBackground);
  return {
    "--background": chatBackground,
    ...(light
      ? {
          colorScheme: "light",
          "--dialog": "#ffffff",
          "--foreground": "#1c1c1c",
          "--card": "#ffffff",
          "--card-foreground": "#1c1c1c",
          "--popover": "#ffffff",
          "--popover-foreground": "#1c1c1c",
          "--glass-fill": "#ffffff",
          "--glass-stroke": "#14141416",
          "--glass-tint": chatBackground,
          "--glass-edge": "rgb(0 0 0 / 0.04)",
          "--glass-shine": "transparent",
          "--glass-drop": "rgb(0 0 0 / 0.07)",
          "--primary": "#1c1c1c",
          "--primary-foreground": "#fcfcfc",
          "--primary-hover": "#333333",
          "--primary-disabled": "#1c1c1c21",
          "--secondary": "#1c1c1c0f",
          "--secondary-foreground": "#1c1c1c",
          "--muted": "#ffffff",
          "--muted-foreground": "#1c1c1cad",
          "--faint-foreground": "#1c1c1c8f",
          "--accent": "#1c1c1c0f",
          "--accent-foreground": "#1c1c1c",
          "--destructive": "#cd2834",
          "--destructive-fill": "#e72e3b",
          "--destructive-foreground": "#ffffff",
          "--border": "#1c1c1c1f",
          "--input": "#1c1c1c3d",
          "--link": "#0b6dd3",
          "--success": "#00854a",
          "--warning": "#aa6300",
          "--status-working": "#0b6dd3",
          "--scrollbar": "#1c1c1c3d",
          "--scrollbar-hover": "#1c1c1c85",
        }
      : {
          colorScheme: "dark",
          "--foreground": "#f5f5f5",
          "--card": "#232323",
          "--card-foreground": "#f5f5f5",
          "--muted": "#232323",
          "--muted-foreground": "#f5f5f5a8",
          "--faint-foreground": "#f5f5f58a",
          "--border": "#f5f5f51a",
          "--input": "#f5f5f538",
          "--accent": "#f5f5f51a",
          "--accent-foreground": "#f5f5f5",
        }),
  };
}
