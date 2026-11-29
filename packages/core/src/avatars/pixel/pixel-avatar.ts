import type { PixelBotAvatarSet } from "@rakazo/contracts";
import type { LogoAvatarActivity } from "../logo-avatar-activity.js";

/** What a pixel avatar is doing: sitting still, glancing around, or eyes down at work. */
export type PixelPose = "idle" | "look" | "work";
export const PIXEL_POSES: readonly PixelPose[] = ["idle", "look", "work"];

/** Named colours a design paints with; `pixelAvatarPalette` turns them into the bot's own. */
export type PixelInk =
  | "plate"
  | "screen"
  | "bot"
  | "botHi"
  | "botLo"
  | "void"
  | "void2"
  | "void3"
  | "glow"
  | "term"
  | "metal"
  | "metalHi"
  | "metalLo"
  | "red"
  | "redMid"
  | "redHot"
  | "ghost"
  | "ghostHi"
  | "ghostLo"
  | "ghostDk"
  | "ghostXd";

/** One held state of an animated part. Missing fields keep their resting value. */
export interface PixelHold {
  t: number;
  x?: number;
  y?: number;
  o?: number;
  ink?: PixelInk;
}

/** Holds snap from one to the next: a part keeps each value until the next hold's time. */
export interface PixelTrack {
  dur: number;
  holds: readonly PixelHold[];
}

export type PixelPart = { all: PixelTrack } | Record<PixelPose, PixelTrack>;

export type PixelNode =
  | { d: string; kind: "path"; ink: PixelInk; part?: string; opacity?: number }
  | {
      kind: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
      ink?: PixelInk;
      part?: string;
      opacity?: number;
    }
  | { kind: "text"; x: number; y: number; text: string; ink: PixelInk }
  | {
      kind: "group";
      children: readonly PixelNode[];
      part?: string;
      ink?: PixelInk;
      opacity?: number;
      /** Path data the children are clipped to, in the group's own coordinates. */
      clip?: string;
      font?: { size: number; weight: number };
    };

export interface PixelAvatarDesign {
  id: PixelBotAvatarSet;
  /** View box as x, y, width, height. */
  box: readonly [number, number, number, number];
  /** Corner radius of the plate the design sits on. */
  rx: number;
  nodes: readonly PixelNode[];
  parts: Readonly<Record<string, PixelPart>>;
}

/** Pixel designs show three poses; every working kind of activity is eyes down. */
export function pixelAvatarPose(activity: LogoAvatarActivity): PixelPose {
  "worklet";
  if (activity === "thinking") return "look";
  if (activity === "idle" || activity === "waiting" || activity === "error") return "idle";
  return "work";
}

export function pixelPartTrack(part: PixelPart, pose: PixelPose): PixelTrack {
  "worklet";
  return "all" in part ? part.all : part[pose];
}

/** The hold in force `ms` into a looping track. */
export function pixelHoldAt(track: PixelTrack, ms: number): PixelHold {
  "worklet";
  const at = ((ms % track.dur) + track.dur) % track.dur;
  let current = track.holds[0]!;
  for (const hold of track.holds) {
    if (hold.t > at) break;
    current = hold;
  }
  return current;
}

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
}

function fullHex(hex: string): string {
  if (/^#[0-9a-fA-F]{3}$/.test(hex)) return `#${[...hex.slice(1)].map((c) => c + c).join("")}`;
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#a97efe";
}

/** `amount` of `a` mixed into `b`. */
function mix(a: string, amount: number, b: string): string {
  const from = fullHex(a);
  const to = fullHex(b);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(channel(from, i) * amount + channel(to, i) * (1 - amount))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** Every ink a design can use, tinted by the bot's colour. */
export function pixelAvatarPalette(botHex: string): Record<PixelInk, string> {
  const bot = fullHex(botHex);
  const ghost = mix(bot, 0.28, "#eef1ff");
  return {
    plate: "#090b10",
    screen: "#07090d",
    bot,
    botHi: mix(bot, 0.58, "#ffffff"),
    botLo: mix(bot, 0.58, "#000000"),
    void: "#03050a",
    void2: mix("#03050a", 0.9, bot),
    void3: mix("#03050a", 0.8, bot),
    glow: mix(bot, 0.28, "#ffffff"),
    term: mix("#86f3d6", 0.78, bot),
    metal: mix(bot, 0.42, "#232733"),
    metalHi: mix(bot, 0.5, "#9aa3b5"),
    metalLo: mix(bot, 0.22, "#10131a"),
    red: "#ff3347",
    redMid: "#a3182a",
    redHot: "#ffd6cf",
    ghost,
    ghostHi: mix(bot, 0.08, "#ffffff"),
    ghostLo: mix(bot, 0.55, "#6d7488"),
    ghostDk: mix(bot, 0.45, "#2b3040"),
    ghostXd: mix(bot, 0.3, "#151821"),
  };
}

const css = (ink: PixelInk) => `var(--pxa-${ink})`;

/** Class names the web renderer gives a design and its animated parts. */
export function pixelAvatarClass(id: PixelBotAvatarSet, part?: string): string {
  return part ? `pxa-${id}-${part}` : `pxa-${id}`;
}

function holdDeclarations(hold: PixelHold, track: PixelTrack): string {
  const moves = track.holds.some((h) => h.x !== undefined || h.y !== undefined);
  const fades = track.holds.some((h) => h.o !== undefined);
  const tints = track.holds.some((h) => h.ink !== undefined);
  const out: string[] = [];
  if (moves) out.push(`transform:translate(${hold.x ?? 0}px,${hold.y ?? 0}px)`);
  if (fades) out.push(`opacity:${hold.o ?? 1}`);
  if (tints && hold.ink) out.push(`fill:${css(hold.ink)}`);
  return out.join(";");
}

function keyframes(name: string, track: PixelTrack): string {
  const steps = track.holds.map(
    (hold) => `${+((hold.t / track.dur) * 100).toFixed(4)}%{${holdDeclarations(hold, track)}}`,
  );
  const last = track.holds[track.holds.length - 1]!;
  return `@keyframes ${name}{${steps.join("")}100%{${holdDeclarations(last, track)}}}`;
}

/**
 * The stylesheet that animates one design on the web: a keyframe loop per part and pose,
 * stepping between holds, while the avatar's `data-motion` is true. Without motion (small or
 * reduced motion) each part keeps its pose's first hold.
 */
export function pixelAvatarCss(design: PixelAvatarDesign): string {
  const root = `.${pixelAvatarClass(design.id)}`;
  const rules: string[] = [];
  for (const [part, spec] of Object.entries(design.parts)) {
    const target = `.${pixelAvatarClass(design.id, part)}`;
    if ("all" in spec) {
      const name = pixelAvatarClass(design.id, part);
      rules.push(keyframes(name, spec.all));
      rules.push(
        `${root} ${target}{${holdDeclarations(spec.all.holds[0]!, spec.all)}}`,
        `${root}[data-motion="true"] ${target}{animation-name:${name};animation-duration:${spec.all.dur}ms}`,
      );
      continue;
    }
    for (const pose of PIXEL_POSES) {
      const track = spec[pose];
      const name = `${pixelAvatarClass(design.id, part)}-${pose}`;
      rules.push(keyframes(name, track));
      rules.push(
        `${root}[data-pose="${pose}"] ${target}{${holdDeclarations(track.holds[0]!, track)}}`,
        `${root}[data-motion="true"][data-pose="${pose}"] ${target}{animation-name:${name};animation-duration:${track.dur}ms}`,
      );
    }
  }
  return rules.join("\n");
}

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** A still SVG of one design in its idle pose, for notification icons and other images. */
export function pixelAvatarSvg(design: PixelAvatarDesign, botHex: string, size = 96): string {
  const palette = pixelAvatarPalette(botHex);
  const [x, y, w, h] = design.box;
  let clipId = 0;
  const defs: string[] = [];
  const restingTransform = (part?: string) => {
    if (!part) return "";
    const spec = design.parts[part];
    if (!spec) return "";
    const hold = pixelPartTrack(spec, "idle").holds[0]!;
    const out: string[] = [];
    if (hold.x || hold.y) out.push(` transform="translate(${hold.x ?? 0} ${hold.y ?? 0})"`);
    if (hold.o !== undefined) out.push(` opacity="${hold.o}"`);
    if (hold.ink) out.push(` fill="${palette[hold.ink]}"`);
    return out.join("");
  };
  const draw = (node: PixelNode): string => {
    const opacity =
      "opacity" in node && node.opacity !== undefined ? ` opacity="${node.opacity}"` : "";
    if (node.kind === "path")
      return `<path d="${node.d}" fill="${palette[node.ink]}"${opacity}${restingTransform(node.part)}/>`;
    if (node.kind === "rect")
      return `<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}"${node.ink ? ` fill="${palette[node.ink]}"` : ""}${opacity}${restingTransform(node.part)}/>`;
    if (node.kind === "text")
      return `<text x="${node.x}" y="${node.y}" fill="${palette[node.ink]}" text-anchor="middle">${escapeText(node.text)}</text>`;
    let clip = "";
    if (node.clip) {
      const id = `c${++clipId}`;
      defs.push(`<clipPath id="${id}"><path d="${node.clip}"/></clipPath>`);
      clip = ` clip-path="url(#${id})"`;
    }
    const font = node.font
      ? ` font-family="ui-monospace,Menlo,monospace" font-size="${node.font.size}" font-weight="${node.font.weight}"`
      : "";
    return `<g${node.ink ? ` fill="${palette[node.ink]}"` : ""}${opacity}${clip}${font}${restingTransform(node.part)}>${node.children.map(draw).join("")}</g>`;
  };
  const body = design.nodes.map(draw).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${x} ${y} ${w} ${h}" shape-rendering="crispEdges"><defs><clipPath id="plate"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${design.rx}"/></clipPath>${defs.join("")}</defs><g clip-path="url(#plate)"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${palette.plate}"/>${body}</g></svg>`;
}
