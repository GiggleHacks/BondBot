import * as z from "zod";

/** The pixel-art sets, drawn from `@rakazo/core/pixel-avatars`. */
export const PIXEL_BOT_AVATAR_SETS = [
  "monolith",
  "glyph",
  "sentinel",
  "lattice",
  "sheet",
  "wisp",
  "wraith",
  "echo",
  "glitch",
  "daemon",
] as const;
export type PixelBotAvatarSet = (typeof PIXEL_BOT_AVATAR_SETS)[number];

/** The high frame rate figures, drawn from `@rakazo/core/operator-avatars`. */
export const OPERATOR_BOT_AVATAR_SETS = ["nullface", "grin", "deadair", "mute"] as const;
export type OperatorBotAvatarSet = (typeof OPERATOR_BOT_AVATAR_SETS)[number];

/** Per-bot set. Missing values belong to the original renderer. */
export const BotAvatarSetSchema = z.enum([
  "organic",
  "rakazo",
  ...PIXEL_BOT_AVATAR_SETS,
  ...OPERATOR_BOT_AVATAR_SETS,
]);
export type BotAvatarSet = z.infer<typeof BotAvatarSetSchema>;
export const DEFAULT_NEW_BOT_AVATAR_SET: BotAvatarSet = "organic";

export type BotAvatarFamily = "classic" | "aliens" | "ghosts" | "operators";

/** Every set a picker offers, grouped as pickers show them. Names are the sets' own names. */
export const BOT_AVATAR_SET_LIST: readonly {
  id: BotAvatarSet;
  name: string;
  family: BotAvatarFamily;
}[] = [
  { id: "organic", name: "Original", family: "classic" },
  { id: "rakazo", name: "BondBot", family: "classic" },
  { id: "monolith", name: "Monolith", family: "aliens" },
  { id: "glyph", name: "Glyph", family: "aliens" },
  { id: "sentinel", name: "Sentinel", family: "aliens" },
  { id: "lattice", name: "Lattice", family: "aliens" },
  { id: "sheet", name: "Sheet", family: "ghosts" },
  { id: "wisp", name: "Wisp", family: "ghosts" },
  { id: "wraith", name: "Wraith", family: "ghosts" },
  { id: "echo", name: "Echo", family: "ghosts" },
  { id: "glitch", name: "Glitch", family: "ghosts" },
  { id: "daemon", name: "Daemon", family: "ghosts" },
  { id: "nullface", name: "Null", family: "operators" },
  { id: "grin", name: "Grin", family: "operators" },
  { id: "deadair", name: "Dead Air", family: "operators" },
  { id: "mute", name: "Mute", family: "operators" },
];

export const BOT_AVATAR_FAMILIES: readonly BotAvatarFamily[] = [
  "classic",
  "aliens",
  "ghosts",
  "operators",
];

/** Retired robot and construct sets, which bots saved with them now show as an Operator. */
const RETIRED_BOT_AVATAR_SETS: ReadonlyMap<string, OperatorBotAvatarSet> = new Map([
  ["warden", "mute"],
  ["reaper", "nullface"],
  ["hex", "grin"],
  ["mandible", "grin"],
  ["prism", "deadair"],
  ["oracle", "nullface"],
  ["cortex", "mute"],
  ["orrery", "deadair"],
]);

export function resolveBotAvatarSet(value?: string | null): BotAvatarSet {
  const parsed = BotAvatarSetSchema.safeParse(RETIRED_BOT_AVATAR_SETS.get(value ?? "") ?? value);
  return parsed.success ? parsed.data : "organic";
}

export function isPixelBotAvatarSet(value?: string | null): value is PixelBotAvatarSet {
  return (PIXEL_BOT_AVATAR_SETS as readonly string[]).includes(value ?? "");
}

export function isOperatorBotAvatarSet(value?: string | null): value is OperatorBotAvatarSet {
  return (OPERATOR_BOT_AVATAR_SETS as readonly string[]).includes(value ?? "");
}

/** Sets that follow a bot's live activity: the Rakazo logo, pixel sets and Operators. */
export function isAnimatedBotAvatarSet(value?: string | null): boolean {
  return value === "rakazo" || isPixelBotAvatarSet(value) || isOperatorBotAvatarSet(value);
}

export interface BotColorDef {
  id: string;
  name: string;
  /** The bot's one color: its avatar, name and bubble all start from it. */
  hex: string;
  /** Deeper value this color was stored as before; existing bots still resolve through it. */
  previousHex?: string;
}

/** The one bot palette: every picker offers it and the server assigns from it. */
export const BOT_COLOR_LIST: readonly BotColorDef[] = [
  { id: "white", name: "Staff White", hex: "#FFFFFF" },
  {
    id: "violet",
    name: "Executive Violet",
    hex: "#A97EFE",
    previousHex: "#8B5CF6",
  },
  {
    id: "green",
    name: "Emerald",
    hex: "#00C972",
    previousHex: "#10B981",
  },
  {
    id: "orange",
    name: "Forge Orange",
    hex: "#FF781C",
    previousHex: "#F97316",
  },
  {
    id: "cyan",
    name: "Cyber Cyan",
    hex: "#1CC3B0",
    previousHex: "#06B6D4",
  },
  {
    id: "blue",
    name: "Cobalt Blue",
    hex: "#2A92FE",
    previousHex: "#3B82F6",
  },
  {
    id: "yellow",
    name: "Amber Gold",
    hex: "#FFAF38",
    previousHex: "#EAB308",
  },
  {
    id: "brown",
    name: "Caramel Bronze",
    hex: "#A27952",
    previousHex: "#8D6E63",
  },
  {
    id: "red",
    name: "Crimson Red",
    hex: "#FF3E51",
    previousHex: "#EF4444",
  },
  {
    id: "magenta",
    name: "Neon Pink",
    hex: "#FF5EB1",
    previousHex: "#EC4899",
  },
  {
    id: "gray",
    name: "Slate Silver",
    hex: "#94A3B8",
    previousHex: "#64748B",
  },
];

export const BOT_COLORS: readonly string[] = BOT_COLOR_LIST.map((color) => color.hex);

/** Matches the eight shipped mascot shapes in `@rakazo/core`. */
export const BOT_AVATAR_SHAPE_COUNT = 8;

/**
 * 256x256 webp data URLs from Avatar Studio stay well under this. Cap writes so
 * a pasted raw photo cannot bloat every bot list payload.
 */
export const BOT_AVATAR_VALUE_MAX_LENGTH = 200_000;

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const SHAPE_SUFFIX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})::shape_\d+$/;
const DATA_IMAGE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

/** A base64 png, jpeg, webp or gif data URL. */
export function isDataImageUrl(raw: string): boolean {
  return DATA_IMAGE.test(raw);
}

export const BOT_AVATAR_FILE_PATH = "/api/v1/bot-avatars";
const AVATAR_FILE_URL = new RegExp(`^${BOT_AVATAR_FILE_PATH}/[\\w-]+/[\\w-]+/[a-f0-9]{32}$`);

export function botAvatarFileUrl(spaceId: string, botId: string, version: string): string | null {
  const url = `${BOT_AVATAR_FILE_PATH}/${spaceId}/${botId}/${version}`;
  return isBotAvatarFileUrl(url) ? url : null;
}

export function isBotAvatarFileUrl(value: string): boolean {
  return AVATAR_FILE_URL.test(value);
}

export type ParsedBotAvatar =
  | { kind: "image"; imageUrl: string }
  | { kind: "shape"; color: string; shapeIndex: number }
  | { kind: "color"; color: string }
  | { kind: "other"; raw: string };

export function parseBotAvatarValue(raw: string): ParsedBotAvatar {
  if (raw.startsWith("data:image/") || isBotAvatarFileUrl(raw)) {
    return { kind: "image", imageUrl: raw };
  }
  if (raw.includes("::shape_")) {
    const parts = raw.split("::shape_");
    const color = parts[0] || "#F97316";
    const rawShape = parts[1] ?? "0";
    const parsedShape = /^\d+$/.test(rawShape) ? Number(rawShape) : 0;
    const shapeIndex = Number.isSafeInteger(parsedShape) ? parsedShape % BOT_AVATAR_SHAPE_COUNT : 0;
    return { kind: "shape", color, shapeIndex };
  }
  if (HEX_COLOR.test(raw)) return { kind: "color", color: raw };
  return { kind: "other", raw };
}

/** True for values we persist on `bots.color` (hex, encoded shape, or data image). */
export function isBotAvatarValue(raw: string): boolean {
  if (!raw || raw.length > BOT_AVATAR_VALUE_MAX_LENGTH) return false;
  return HEX_COLOR.test(raw) || SHAPE_SUFFIX.test(raw) || DATA_IMAGE.test(raw);
}

export const BotAvatarValueSchema = z
  .string()
  .min(1)
  .max(BOT_AVATAR_VALUE_MAX_LENGTH)
  .refine(isBotAvatarValue, { message: "Invalid bot avatar" });
