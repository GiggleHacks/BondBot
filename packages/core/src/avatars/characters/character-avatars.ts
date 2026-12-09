import type { CharacterBotAvatarSet } from "@rakazo/contracts";
import { lightTokens } from "@rakazo/ui-tokens";
import { contrastRatio } from "../bot-avatar-colors.js";
import { logoAvatarEyeInk } from "../logo-avatar-art.js";

export type CharacterSvgNode =
  | {
      kind: "path";
      d: string;
      fill?: string;
      fillOpacity?: number;
      stroke?: string;
      strokeWidth?: number;
      strokeOpacity?: number;
      strokeLinecap?: "round" | "square" | "butt";
      strokeLinejoin?: "round" | "miter" | "bevel";
      opacity?: number;
      transform?: string;
    }
  | {
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      rx?: number;
      fill?: string;
      fillOpacity?: number;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
      transform?: string;
    }
  | {
      kind: "circle";
      cx: number;
      cy: number;
      r: number;
      fill?: string;
      fillOpacity?: number;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
      transform?: string;
    }
  | {
      kind: "ellipse";
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      fill?: string;
      fillOpacity?: number;
      opacity?: number;
      transform?: string;
    }
  | {
      kind: "g";
      children: readonly CharacterSvgNode[];
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      strokeLinecap?: "round" | "square" | "butt";
      opacity?: number;
      transform?: string;
    };

export interface CharacterGradientStop {
  offset: string;
  color: string;
  opacity?: number;
}

export type CharacterGradient =
  | {
      kind: "radial";
      id: string;
      cx: string;
      cy: string;
      r: string;
      stops: readonly CharacterGradientStop[];
    }
  | {
      kind: "linear";
      id: string;
      x1: string;
      y1: string;
      x2: string;
      y2: string;
      stops: readonly CharacterGradientStop[];
    };

export interface CharacterEyeSpec {
  lx: number;
  rx: number;
  cy: number;
  width: number;
  height: number;
  ink: string;
  glint: boolean;
  glintInk: string;
  glintOpacity: number;
}

export interface CharacterPalette {
  base: string;
  light: string;
  shadow: string;
  deep: string;
  rim: string;
  eyeInk: string;
  glintInk: string;
}

export interface CharacterAvatarArtwork {
  headOrigin: string;
  eyeOrigin: string;
  gradients: readonly CharacterGradient[];
  back: readonly CharacterSvgNode[];
  body: readonly CharacterSvgNode[];
  eyes: CharacterEyeSpec;
  eyeExtras: readonly CharacterSvgNode[];
  front: readonly CharacterSvgNode[];
  palette: CharacterPalette;
}

export const CHARACTER_AVATAR_VIEWBOX = "0 0 100 100";

function fullHex(hex: string): string {
  if (/^#[0-9a-fA-F]{3}$/.test(hex)) return `#${[...hex.slice(1)].map((c) => c + c).join("")}`;
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toLowerCase() : "#a97efe";
}

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
}

function rgbHex(channels: readonly [number, number, number]): string {
  return `#${channels
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function mixHex(hexA: string, hexB: string, t: number): string {
  const a = fullHex(hexA);
  const b = fullHex(hexB);
  return rgbHex([
    channel(a, 0) * (1 - t) + channel(b, 0) * t,
    channel(a, 1) * (1 - t) + channel(b, 1) * t,
    channel(a, 2) * (1 - t) + channel(b, 2) * t,
  ]);
}

function shadeHex(hex: string, factor: number): string {
  const full = fullHex(hex);
  return rgbHex([channel(full, 0) * factor, channel(full, 1) * factor, channel(full, 2) * factor]);
}

export function characterPalette(
  rawColor: string,
  page: { background: string; foreground: string } = lightTokens,
): CharacterPalette {
  const base = fullHex(rawColor);
  const eyeInk = logoAvatarEyeInk(base, page);
  const eyeDark = "#121318";
  return {
    base,
    light: mixHex(base, "#ffffff", 0.24),
    shadow: shadeHex(base, 0.76),
    deep: shadeHex(base, 0.48),
    rim: mixHex(base, "#ffffff", 0.78),
    eyeInk,
    glintInk: contrastRatio(eyeInk, eyeDark) < 2 ? "#ffffff" : "#121318",
  };
}

const pth = (
  d: string,
  extra: Omit<Extract<CharacterSvgNode, { kind: "path" }>, "kind" | "d"> = {},
): CharacterSvgNode => ({ kind: "path", d, ...extra });

const rct = (
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Omit<
    Extract<CharacterSvgNode, { kind: "rect" }>,
    "kind" | "x" | "y" | "width" | "height"
  > = {},
): CharacterSvgNode => ({ kind: "rect", x, y, width, height, ...extra });

const cir = (
  cx: number,
  cy: number,
  r: number,
  extra: Omit<Extract<CharacterSvgNode, { kind: "circle" }>, "kind" | "cx" | "cy" | "r"> = {},
): CharacterSvgNode => ({ kind: "circle", cx, cy, r, ...extra });

const ell = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  extra: Omit<
    Extract<CharacterSvgNode, { kind: "ellipse" }>,
    "kind" | "cx" | "cy" | "rx" | "ry"
  > = {},
): CharacterSvgNode => ({ kind: "ellipse", cx, cy, rx, ry, ...extra });

const grp = (
  children: readonly CharacterSvgNode[],
  extra: Omit<Extract<CharacterSvgNode, { kind: "g" }>, "kind" | "children"> = {},
): CharacterSvgNode => ({ kind: "g", children, ...extra });

function standardGradients(uid: string, p: CharacterPalette, cy = "32%"): CharacterGradient[] {
  return [
    {
      kind: "radial",
      id: `char-body-${uid}`,
      cx: "44%",
      cy,
      r: "72%",
      stops: [
        { offset: "0%", color: p.light },
        { offset: "52%", color: p.base },
        { offset: "100%", color: p.shadow },
      ],
    },
    {
      kind: "linear",
      id: `char-rim-${uid}`,
      x1: "0",
      y1: "0",
      x2: "1",
      y2: "1",
      stops: [
        { offset: "0%", color: p.rim, opacity: 0.55 },
        { offset: "50%", color: p.rim, opacity: 0.1 },
        { offset: "100%", color: p.rim, opacity: 0 },
      ],
    },
  ];
}

function skinGradient(
  uid: string,
  skin: { light: string; base: string; shadow: string },
  cy = "34%",
): CharacterGradient {
  return {
    kind: "radial",
    id: `char-skin-${uid}`,
    cx: "44%",
    cy,
    r: "72%",
    stops: [
      { offset: "0%", color: skin.light },
      { offset: "56%", color: skin.base },
      { offset: "100%", color: skin.shadow },
    ],
  };
}

function rim(uid: string, d: string, strokeWidth = 2.4): CharacterSvgNode {
  return pth(d, {
    fill: "none",
    stroke: `url(#char-rim-${uid})`,
    strokeWidth,
    strokeLinecap: "round",
  });
}

function defaultEyes(
  p: CharacterPalette,
  overrides: Partial<CharacterEyeSpec> = {},
): CharacterEyeSpec {
  return {
    lx: 41,
    rx: 59,
    cy: 55,
    width: 9,
    height: 14.5,
    ink: p.eyeInk,
    glint: true,
    glintInk: p.glintInk,
    glintOpacity: 0.22,
    ...overrides,
  };
}

type DesignSpec = {
  bodyGradientCy?: string;
  headOrigin: string;
  eyeOrigin: string;
  build: (
    uid: string,
    p: CharacterPalette,
    bodyFill: string,
    flat: boolean,
  ) => {
    extraGradients?: readonly CharacterGradient[];
    back?: readonly CharacterSvgNode[];
    body: readonly CharacterSvgNode[];
    eyes?: Partial<CharacterEyeSpec>;
    eyeExtras?: readonly CharacterSvgNode[];
    front?: readonly CharacterSvgNode[];
  };
};

const DESIGNS: Readonly<Record<CharacterBotAvatarSet, DesignSpec>> = {
  // 1. Spirits & Blobs
  wisp: {
    bodyGradientCy: "44%",
    headOrigin: "50px 58px",
    eyeOrigin: "50px 59px",
    build: (uid, p, bodyFill) => ({
      body: [
        pth(
          "M50 12C57 24 79 38 79 60C79 79 67 89 50 89C33 89 21 79 21 60C21 43 35 32 41 21C44 26 47 20 50 12Z",
          { fill: bodyFill },
        ),
        ell(50, 64, 18, 15, { fill: p.rim, opacity: 0.16 }),
        rim(uid, "M31 44C34 32 42 25 49 18"),
      ],
      eyes: { lx: 41, rx: 59, cy: 59, width: 9.2, height: 14.5 },
    }),
  },
  sprout: {
    bodyGradientCy: "40%",
    headOrigin: "50px 60px",
    eyeOrigin: "50px 60px",
    build: (uid, p, bodyFill) => ({
      back: [
        pth("M50 37Q50 26 47 21", {
          fill: "none",
          stroke: p.deep,
          strokeWidth: 3.2,
          strokeLinecap: "round",
        }),
        pth("M48 25C36 16 26 21 29 29C32 36 44 33 48 25Z", { fill: p.light }),
        pth("M49 23C59 12 72 15 69 24C66 32 54 30 49 23Z", { fill: p.base }),
      ],
      body: [
        pth("M50 34C71 34 83 45 83 61C83 78 70 88 50 88C30 88 17 78 17 61C17 45 29 34 50 34Z", {
          fill: bodyFill,
        }),
        rim(uid, "M25 48C29 40 37 37 46 37"),
      ],
      eyes: { lx: 41, rx: 59, cy: 60, width: 9, height: 14.5 },
    }),
  },
  puff: {
    bodyGradientCy: "36%",
    headOrigin: "50px 56px",
    eyeOrigin: "50px 58px",
    build: (uid, _p, bodyFill) => ({
      body: [
        pth(
          "M31 82C19 82 12 73 13 62C14 53 20 47 28 45C29 31 40 21 53 22C65 23 74 32 75 45C83 47 88 55 87 64C86 74 78 82 67 82Z",
          { fill: bodyFill },
        ),
        rim(uid, "M33 37C37 28 45 25 54 25", 2.5),
      ],
      eyes: { lx: 41.5, rx: 58.5, cy: 58, width: 8.8, height: 14 },
    }),
  },
  mallow: {
    bodyGradientCy: "32%",
    headOrigin: "50px 54px",
    eyeOrigin: "50px 52px",
    build: (uid, _p, bodyFill) => ({
      body: [
        pth(
          "M21 56C21 28 33 17 50 17C67 17 79 28 79 56L79 79C79 84 73 87 68 83C64 79 60 79 56 83C52 87 48 87 44 83C40 79 36 79 32 83C27 87 21 84 21 79Z",
          { fill: bodyFill },
        ),
        rim(uid, "M28 36C31 26 39 21 49 20", 2.5),
      ],
      eyes: { lx: 40.5, rx: 59.5, cy: 52, width: 9.6, height: 15.5 },
    }),
  },

  // 2. Critters
  mochi: {
    bodyGradientCy: "40%",
    headOrigin: "50px 58px",
    eyeOrigin: "50px 58px",
    build: (uid, p, bodyFill) => ({
      back: [
        pth("M24 46L22 22Q22 16 28 19L45 31Z", { fill: p.shadow }),
        pth("M27 40L26 24L39 33Z", { fill: p.rim, opacity: 0.45 }),
        pth("M76 46L78 22Q78 16 72 19L55 31Z", { fill: p.shadow }),
        pth("M73 40L74 24L61 33Z", { fill: p.rim, opacity: 0.45 }),
      ],
      body: [
        pth("M50 28C70 28 82 40 82 59C82 77 69 87 50 87C31 87 18 77 18 59C18 40 30 28 50 28Z", {
          fill: bodyFill,
        }),
        rim(uid, "M27 42C32 34 40 31 49 31"),
      ],
      eyes: { lx: 40.5, rx: 59.5, cy: 58, width: 9.2, height: 15 },
    }),
  },
  pip: {
    bodyGradientCy: "38%",
    headOrigin: "50px 55px",
    eyeOrigin: "50px 52px",
    build: (uid, p, bodyFill) => ({
      body: [
        pth(
          "M29 22Q36 27 50 27Q64 27 71 22Q79 34 80 56C80 76 68 88 50 88C32 88 20 76 20 56Q21 34 29 22Z",
          { fill: bodyFill },
        ),
        ell(50, 72, 19, 12, { fill: p.rim, opacity: 0.22 }),
        rim(uid, "M26 39C28 32 32 29 37 29", 2.2),
      ],
      eyes: { lx: 40, rx: 60, cy: 52, width: 9.4, height: 15 },
      eyeExtras: [
        pth("M46.5 58.5L50 64L53.5 58.5Q50 56.5 46.5 58.5Z", { fill: p.rim, opacity: 0.9 }),
      ],
    }),
  },
  bloop: {
    bodyGradientCy: "40%",
    headOrigin: "50px 56px",
    eyeOrigin: "50px 55px",
    build: (uid, p, bodyFill) => ({
      back: [
        grp(
          [
            rct(10, 42, 16, 6.5, { rx: 3.2, transform: "rotate(14 18 45)" }),
            rct(8, 53, 17, 6.5, { rx: 3.2 }),
            rct(11, 64, 15, 6.5, { rx: 3.2, transform: "rotate(-14 18 67)" }),
            rct(74, 42, 16, 6.5, { rx: 3.2, transform: "rotate(-14 82 45)" }),
            rct(75, 53, 17, 6.5, { rx: 3.2 }),
            rct(74, 64, 15, 6.5, { rx: 3.2, transform: "rotate(14 82 67)" }),
          ],
          { fill: p.shadow },
        ),
      ],
      body: [
        pth("M50 28C70 28 80 39 80 56C80 74 69 84 50 84C31 84 20 74 20 56C20 39 30 28 50 28Z", {
          fill: bodyFill,
        }),
        rim(uid, "M27 42C32 34 39 31 48 31"),
      ],
      eyes: { lx: 39.5, rx: 60.5, cy: 55, width: 9.2, height: 14.5 },
    }),
  },
  nori: {
    bodyGradientCy: "48%",
    headOrigin: "50px 63px",
    eyeOrigin: "50px 63px",
    build: (uid, p, bodyFill) => ({
      back: [
        rct(33, 10, 14, 36, { rx: 7, fill: p.shadow, transform: "rotate(-6 40 32)" }),
        rct(36.5, 15, 7, 22, {
          rx: 3.5,
          fill: p.rim,
          opacity: 0.4,
          transform: "rotate(-6 40 32)",
        }),
        pth("M55 40C55 24 59 15 67 16C74 17 82 26 79 34C76 39 67 36 62 42Z", { fill: p.shadow }),
      ],
      body: [
        pth("M50 36C69 36 80 46 80 63C80 79 69 89 50 89C31 89 20 79 20 63C20 46 31 36 50 36Z", {
          fill: bodyFill,
        }),
        rim(uid, "M27 50C31 42 38 39 46 39"),
      ],
      eyes: { lx: 41, rx: 59, cy: 63, width: 9, height: 14.5 },
    }),
  },

  // 3. Bots & Sparks
  beamo: {
    bodyGradientCy: "28%",
    headOrigin: "50px 55px",
    eyeOrigin: "50px 52px",
    build: (_uid, p, bodyFill) => ({
      back: [rct(48.5, 15, 3, 10, { rx: 1.5, fill: p.deep }), cir(50, 14, 4.2, { fill: p.light })],
      body: [
        rct(17, 23, 66, 62, { rx: 19, fill: bodyFill }),
        rct(24, 32, 52, 40, { rx: 12, fill: "#0d0f15" }),
        pth("M28 36H48", {
          stroke: "#ffffff",
          strokeOpacity: 0.18,
          strokeWidth: 2.2,
          strokeLinecap: "round",
        }),
      ],
      eyes: {
        lx: 41,
        rx: 59,
        cy: 52,
        width: 8.6,
        height: 15,
        ink: p.light,
        glint: true,
        glintInk: "#121318",
        glintOpacity: 0.35,
      },
    }),
  },
  nova: {
    bodyGradientCy: "34%",
    headOrigin: "50px 50px",
    eyeOrigin: "50px 51px",
    build: (uid, _p, bodyFill) => ({
      body: [
        pth(
          "M50 11C56 11 59 35 65 39C71 43 89 44 89 50C89 56 71 57 65 61C59 65 56 89 50 89C44 89 41 65 35 61C29 57 11 56 11 50C11 44 29 43 35 39C41 35 44 11 50 11Z",
          { fill: bodyFill },
        ),
        rim(uid, "M36 41C42 36 45 27 48 18"),
      ],
      eyes: { lx: 42.5, rx: 57.5, cy: 51, width: 7.4, height: 14 },
    }),
  },
  orbit: {
    bodyGradientCy: "32%",
    headOrigin: "50px 50px",
    eyeOrigin: "50px 50px",
    build: (uid, p, bodyFill) => ({
      back: [
        pth("M12 58C10 49 26 39 48 35C70 31 89 35 91 44", {
          fill: "none",
          stroke: p.deep,
          strokeWidth: 5.5,
          strokeLinecap: "round",
        }),
      ],
      body: [cir(50, 50, 27, { fill: bodyFill }), rim(uid, "M31 35C36 28 44 26 52 26")],
      eyes: { lx: 42, rx: 58, cy: 50, width: 8.2, height: 13.5 },
      front: [
        pth("M11 57C14 66 34 68 55 64C76 60 91 50 89 42", {
          fill: "none",
          stroke: p.rim,
          strokeWidth: 4.2,
          strokeLinecap: "round",
          opacity: 0.88,
        }),
      ],
    }),
  },
  pod: {
    bodyGradientCy: "26%",
    headOrigin: "50px 50px",
    eyeOrigin: "50px 50px",
    build: (_uid, p, bodyFill) => ({
      body: [
        rct(13, 23, 74, 54, { rx: 27, fill: bodyFill }),
        rct(21, 31, 58, 38, { rx: 19, fill: "#10121a" }),
        pth("M30 37H54", {
          stroke: "#ffffff",
          strokeOpacity: 0.22,
          strokeWidth: 2.4,
          strokeLinecap: "round",
        }),
      ],
      eyes: {
        lx: 40.5,
        rx: 59.5,
        cy: 50,
        width: 9,
        height: 15,
        ink: p.base === "#ffffff" ? "#7dd3fc" : p.light,
        glint: true,
        glintInk: "#121318",
        glintOpacity: 0.4,
      },
    }),
  },

  // 4. Tactile Charms
  prism: {
    bodyGradientCy: "30%",
    headOrigin: "50px 50px",
    eyeOrigin: "50px 51px",
    build: (uid, p, bodyFill) => ({
      body: [
        pth(
          "M50 13Q57 13 64 17L78 26Q85 30 85 38L85 62Q85 70 78 74L64 83Q57 87 50 87Q43 87 36 83L22 74Q15 70 15 62L15 38Q15 30 22 26L36 17Q43 13 50 13Z",
          { fill: bodyFill },
        ),
        pth("M50 14L84 34L50 50L16 34Z", { fill: p.rim, opacity: 0.16 }),
        rim(uid, "M25 30L46 18"),
      ],
      eyes: { lx: 41, rx: 59, cy: 51, width: 8.8, height: 15 },
    }),
  },
  gummy: {
    bodyGradientCy: "34%",
    headOrigin: "50px 54px",
    eyeOrigin: "50px 55px",
    build: (uid, p, bodyFill) => ({
      back: [
        cir(29, 29, 12, { fill: p.shadow }),
        cir(29, 29, 6, { fill: p.rim, opacity: 0.32 }),
        cir(71, 29, 12, { fill: p.shadow }),
        cir(71, 29, 6, { fill: p.rim, opacity: 0.32 }),
      ],
      body: [
        rct(19, 25, 62, 59, { rx: 26, fill: bodyFill }),
        rim(uid, "M28 38C32 30 40 28 49 28", 2.5),
      ],
      eyes: { lx: 40.5, rx: 59.5, cy: 55, width: 9.2, height: 14.5 },
    }),
  },
  bell: {
    bodyGradientCy: "32%",
    headOrigin: "50px 52px",
    eyeOrigin: "50px 52px",
    build: (uid, p, bodyFill) => ({
      back: [cir(50, 15, 5, { fill: "none", stroke: p.deep, strokeWidth: 3.5 })],
      body: [
        pth(
          "M50 18C66 18 73 30 75 51C77 65 83 72 83 76C83 80 76 82 50 82C24 82 17 80 17 76C17 72 23 65 25 51C27 30 34 18 50 18Z",
          { fill: bodyFill },
        ),
        rim(uid, "M31 35C33 25 40 21 48 21"),
      ],
      eyes: { lx: 41.5, rx: 58.5, cy: 52, width: 8.8, height: 14.5 },
      front: [cir(50, 86, 5, { fill: p.deep })],
    }),
  },
  acorn: {
    bodyGradientCy: "56%",
    headOrigin: "50px 56px",
    eyeOrigin: "50px 61px",
    build: (_uid, p, bodyFill) => ({
      body: [pth("M23 41H77V58C77 77 65 88 50 88C35 88 23 77 23 58Z", { fill: bodyFill })],
      eyes: { lx: 41, rx: 59, cy: 61, width: 9, height: 14.5 },
      front: [
        rct(47.5, 13, 5, 9, { rx: 2.5, fill: p.deep }),
        pth("M18 42C20 24 33 19 50 19C67 19 80 24 82 42Q50 48 18 42Z", { fill: p.deep }),
        pth("M26 32C31 24 39 22 49 22", {
          fill: "none",
          stroke: p.rim,
          strokeOpacity: 0.38,
          strokeWidth: 2.3,
          strokeLinecap: "round",
        }),
      ],
    }),
  },

  // 5. Character Crew
  hoodie: {
    headOrigin: "50px 54px",
    eyeOrigin: "50px 52px",
    build: (uid, p, _bodyFill, flat) => {
      const hoodLight = mixHex(p.base, "#232836", 0.82);
      const hoodMid = mixHex(p.base, "#151924", 0.88);
      const hoodDark = "#090b10";
      const hoodFill = flat ? hoodMid : `url(#char-hood-${uid})`;
      return {
        extraGradients: flat
          ? []
          : [
              {
                kind: "radial",
                id: `char-hood-${uid}`,
                cx: "42%",
                cy: "28%",
                r: "74%",
                stops: [
                  { offset: "0%", color: hoodLight },
                  { offset: "55%", color: hoodMid },
                  { offset: "100%", color: hoodDark },
                ],
              },
            ],
        back: [pth("M22 86C24 69 35 64 50 64C65 64 76 69 78 86Z", { fill: hoodMid })],
        body: [
          pth("M50 15C70 15 82 29 82 52C82 68 74 79 50 79C26 79 18 68 18 52C18 29 30 15 50 15Z", {
            fill: hoodFill,
          }),
          ell(50, 52, 22, 20, { fill: "#06070b" }),
          pth("M50 32A22 20 0 1 1 49.9 32Z", {
            fill: "none",
            stroke: p.base,
            strokeOpacity: 0.5,
            strokeWidth: 1.6,
          }),
          pth("M27 32C32 22 41 18 50 18", {
            fill: "none",
            stroke: "#ffffff",
            strokeOpacity: 0.22,
            strokeWidth: 2.4,
            strokeLinecap: "round",
          }),
        ],
        eyes: {
          lx: 41.5,
          rx: 58.5,
          cy: 52,
          width: 8.6,
          height: 14,
          ink: p.light,
          glint: true,
          glintInk: "#121318",
          glintOpacity: 0.35,
        },
        front: [
          pth("M40 73Q39 81 40 86M60 73Q61 81 60 86", {
            fill: "none",
            stroke: "#d4d8e2",
            strokeWidth: 2.2,
            strokeLinecap: "round",
          }),
          rct(38.2, 84, 3.6, 6, { rx: 1.6, fill: p.base }),
          rct(58.2, 84, 3.6, 6, { rx: 1.6, fill: p.base }),
        ],
      };
    },
  },
  lounge: {
    headOrigin: "50px 54px",
    eyeOrigin: "50px 45px",
    build: (uid, p, _bodyFill, flat) => {
      const skin = { light: "#f8d4bc", base: "#eab796", shadow: "#c68964" };
      const robe = mixHex(p.base, "#ff7ec2", 0.55);
      const robeShade = mixHex(robe, "#c22b78", 0.42);
      const skinFill = flat ? skin.base : `url(#char-skin-${uid})`;
      return {
        extraGradients: flat ? [] : [skinGradient(uid, skin, "36%")],
        body: [
          pth("M22 50C22 30 33 20 50 20C67 20 78 30 78 50C78 69 67 78 50 78C33 78 22 69 22 50Z", {
            fill: skinFill,
          }),
          pth(
            "M31 28C33 17 41 12 48 11C49 14 52 14 54 11C61 13 67 19 69 28C63 23 57 22 50 22C43 22 37 23 31 28Z",
            { fill: "#1d1a1f" },
          ),
          pth("M26 52C28 69 37 78 50 78C63 78 72 69 74 52C69 57 61 59 50 59C39 59 31 57 26 52Z", {
            fill: "#231e22",
          }),
          pth("M44 62Q50 66 56 62", {
            fill: "none",
            stroke: "#d99a78",
            strokeWidth: 2,
            strokeLinecap: "round",
          }),
        ],
        eyes: {
          lx: 40,
          rx: 60,
          cy: 45,
          width: 7.8,
          height: 11.5,
          ink: "#16141a",
          glint: true,
          glintInk: "#ffffff",
          glintOpacity: 0.45,
        },
        front: [
          grp([
            pth("M27 38H47V46C47 50 42 52 37 52C31 52 27 49 27 45Z", {
              fill: "#0f1117",
              fillOpacity: 0.52,
              stroke: "#18181f",
              strokeWidth: 2.2,
            }),
            pth("M53 38H73V45C73 49 69 52 63 52C58 52 53 50 53 46Z", {
              fill: "#0f1117",
              fillOpacity: 0.52,
              stroke: "#18181f",
              strokeWidth: 2.2,
            }),
            pth("M47 41H53", { stroke: "#18181f", strokeWidth: 2.2 }),
            pth("M30 41L36 47M56 41L62 47", {
              stroke: "#ffffff",
              strokeOpacity: 0.32,
              strokeWidth: 1.6,
              strokeLinecap: "round",
            }),
          ]),
          pth("M18 89C19 72 28 64 38 62L50 79L62 62C72 64 81 72 82 89Z", { fill: robe }),
          pth("M34 63L50 84L44 89L28 68Z", { fill: robeShade }),
          pth("M66 63L50 84L56 89L72 68Z", { fill: robeShade }),
          cir(29, 80, 2.6, { fill: "#ff4081" }),
          cir(71, 79, 2.6, { fill: "#ff4081" }),
          cir(37, 74, 1.8, { fill: "#fff2f8" }),
          cir(64, 84, 1.8, { fill: "#fff2f8" }),
          rct(26, 83, 48, 4.5, { rx: 2.2, fill: robeShade }),
        ],
      };
    },
  },
  prof: {
    headOrigin: "50px 54px",
    eyeOrigin: "50px 46px",
    build: (uid, p, _bodyFill, flat) => {
      const skin = { light: "#f6cfb5", base: "#e4ad8b", shadow: "#be805c" };
      const blazer = mixHex(p.base, "#c19a6b", 0.65);
      const blazerShade = mixHex(blazer, "#5e4327", 0.45);
      const skinFill = flat ? skin.base : `url(#char-skin-${uid})`;
      return {
        extraGradients: flat ? [] : [skinGradient(uid, skin, "32%")],
        body: [
          pth("M23 48C23 27 34 18 50 18C66 18 77 27 77 48C77 67 66 76 50 76C34 76 23 67 23 48Z", {
            fill: skinFill,
          }),
          pth(
            "M22 44C21 24 34 14 50 14C66 14 79 24 78 44C73 33 65 29 53 29C44 29 37 32 30 35C27 38 24 41 22 44Z",
            { fill: "#2b211c" },
          ),
          pth("M26 51C28 67 37 76 50 76C63 76 72 67 74 51C68 57 60 59 50 59C40 59 32 57 26 51Z", {
            fill: "#2b211c",
          }),
          pth("M45 62Q50 64 55 62", {
            fill: "none",
            stroke: "#d99c7a",
            strokeWidth: 1.8,
            strokeLinecap: "round",
          }),
        ],
        eyes: { lx: 40.5, rx: 59.5, cy: 46, width: 7.8, height: 12.5, ink: "#1a1412" },
        front: [
          pth("M18 89C19 72 28 64 38 62L50 86L62 62C72 64 81 72 82 89Z", { fill: blazer }),
          pth("M39 63L50 85L61 63Z", { fill: "#e5e7eb" }),
          pth("M47.5 67H52.5L54 84L50 88L46 84Z", { fill: "#2d3345" }),
          pth("M47 73L53 71M46.5 79L53.5 77", { stroke: "#9ca3af", strokeWidth: 1.5 }),
          pth("M38 62L46 79L35 76Z", { fill: blazerShade }),
          pth("M62 62L54 79L65 76Z", { fill: blazerShade }),
        ],
      };
    },
  },
  smiler: {
    headOrigin: "50px 54px",
    eyeOrigin: "50px 48px",
    build: (uid, p, _bodyFill, flat) => {
      const skin = { light: "#ffe0c8", base: "#f5c29e", shadow: "#cf926c" };
      const shirt = mixHex(p.base, "#f8fafc", 0.72);
      const skinFill = flat ? skin.base : `url(#char-skin-${uid})`;
      return {
        extraGradients: flat ? [] : [skinGradient(uid, skin, "34%")],
        body: [
          pth("M22 50C22 28 34 18 50 18C66 18 78 28 78 50C78 69 66 79 50 79C34 79 22 69 22 50Z", {
            fill: skinFill,
          }),
          pth(
            "M21 44C21 22 35 13 52 13C68 13 80 24 79 45C73 34 65 29 53 28C43 27 33 32 27 38C25 40 23 42 21 44Z",
            { fill: "#241c17" },
          ),
          ell(32, 56, 5, 2.8, { fill: "#ff7d8a", opacity: 0.32 }),
          ell(68, 56, 5, 2.8, { fill: "#ff7d8a", opacity: 0.32 }),
        ],
        eyes: { lx: 40, rx: 60, cy: 48, width: 8.4, height: 13.5, ink: "#191513" },
        eyeExtras: [
          pth("M41 60Q50 68 59 60", {
            fill: "none",
            stroke: "#8a4d3f",
            strokeWidth: 2.8,
            strokeLinecap: "round",
          }),
        ],
        front: [
          pth("M21 89C23 76 32 71 42 70L50 79L58 70C68 71 77 76 79 89Z", { fill: shirt }),
          pth("M40 70L50 81L44 83L35 73Z", { fill: "#ffffff" }),
          pth("M60 70L50 81L56 83L65 73Z", { fill: "#ffffff" }),
        ],
      };
    },
  },
  bandit: {
    headOrigin: "50px 54px",
    eyeOrigin: "50px 44px",
    build: (uid, p, _bodyFill, flat) => {
      const skin = { light: "#f2c6a8", base: "#dc9f7a", shadow: "#b4734f" };
      const badge = mixHex(p.base, "#ff781c", 0.55);
      const skinFill = flat ? skin.base : `url(#char-skin-${uid})`;
      return {
        extraGradients: flat ? [] : [skinGradient(uid, skin, "32%")],
        body: [
          pth("M23 49C23 28 34 18 50 18C66 18 77 28 77 49C77 67 66 77 50 77C34 77 23 67 23 49Z", {
            fill: skinFill,
          }),
          pth("M24 38C24 22 35 14 50 14C65 14 76 22 76 38C69 27 60 25 50 25C40 25 31 27 24 38Z", {
            fill: "#232226",
          }),
        ],
        eyes: {
          lx: 40,
          rx: 60,
          cy: 43.5,
          width: 7.8,
          height: 11,
          ink: p.light,
          glint: true,
          glintInk: "#121318",
          glintOpacity: 0.5,
        },
        front: [
          grp([
            rct(25, 36, 22, 14, {
              rx: 4.5,
              fill: "#090b10",
              fillOpacity: 0.6,
              stroke: "#181a22",
              strokeWidth: 2,
            }),
            rct(53, 36, 22, 14, {
              rx: 4.5,
              fill: "#090b10",
              fillOpacity: 0.6,
              stroke: "#181a22",
              strokeWidth: 2,
            }),
            rct(46, 38.5, 8, 3, { fill: "#181a22" }),
            pth("M29 39L35 46M57 39L63 46", {
              stroke: "#ffffff",
              strokeOpacity: 0.3,
              strokeWidth: 1.6,
              strokeLinecap: "round",
            }),
          ]),
          pth("M18 89C19 72 28 65 37 63L50 86L63 63C72 65 81 72 82 89Z", { fill: "#171920" }),
          pth("M33 63L45 81L31 79Z", { fill: "#272b36" }),
          pth("M67 63L55 81L69 79Z", { fill: "#272b36" }),
          pth("M24 53Q50 47 76 53L68 74L50 87L32 74Z", { fill: "#4b515e" }),
          cir(50, 65, 8.5, { fill: "#2b303a" }),
          pth("M41.5 65A8.5 8.5 0 0 1 58.5 65L55 65V61.5L50 66.5L45 61.5V65Z", { fill: badge }),
        ],
      };
    },
  },
  redhat: {
    headOrigin: "50px 56px",
    eyeOrigin: "50px 50px",
    build: (uid, p, _bodyFill, flat) => {
      const skin = { light: "#f7d1b7", base: "#e5ae8c", shadow: "#be815d" };
      const hat = mixHex(p.base, "#b91c2c", 0.55);
      const hatDark = mixHex(hat, "#4a0810", 0.55);
      const shirt = mixHex(p.base, "#dc2638", 0.55);
      const skinFill = flat ? skin.base : `url(#char-skin-${uid})`;
      return {
        extraGradients: flat ? [] : [skinGradient(uid, skin, "38%")],
        body: [
          pth("M23 51C23 33 34 25 50 25C66 25 77 33 77 51C77 69 66 78 50 78C34 78 23 69 23 51Z", {
            fill: skinFill,
          }),
          pth("M25 52C27 68 37 78 50 78C63 78 73 68 75 52C69 59 61 61 50 61C39 61 31 59 25 52Z", {
            fill: "#231814",
          }),
          pth("M44 65Q50 68 56 65", {
            fill: "none",
            stroke: "#e2a684",
            strokeWidth: 2,
            strokeLinecap: "round",
          }),
        ],
        eyes: { lx: 40.5, rx: 59.5, cy: 50, width: 8, height: 12.5, ink: "#191310" },
        eyeExtras: [
          pth("M34 40Q40 37 46 40M54 40Q60 37 66 40", {
            fill: "none",
            stroke: "#1d1411",
            strokeWidth: 3.6,
            strokeLinecap: "round",
          }),
        ],
        front: [
          pth("M21 89C22 76 31 70 42 69L50 78L58 69C69 70 78 76 79 89Z", { fill: shirt }),
          pth("M41 69L50 81L44 82L36 72Z", { fill: hat }),
          pth("M59 69L50 81L56 82L64 72Z", { fill: hat }),
          pth("M29 31L34 15Q42 12 50 15Q58 12 66 15L71 31Z", { fill: hat }),
          pth("M28 27H72V31H28Z", { fill: hatDark }),
          ell(50, 31, 34, 6.2, { fill: hat }),
          pth("M32 21C35 16 42 15 49 16", {
            fill: "none",
            stroke: "#ffffff",
            strokeOpacity: 0.22,
            strokeWidth: 2,
            strokeLinecap: "round",
          }),
        ],
      };
    },
  },

  // 6. Fun & Playful
  wizard: {
    bodyGradientCy: "44%",
    headOrigin: "50px 60px",
    eyeOrigin: "50px 61px",
    build: (uid, p, bodyFill) => ({
      body: [
        pth("M22 58C22 40 34 32 50 32C66 32 78 40 78 58C78 77 67 88 50 88C33 88 22 77 22 58Z", {
          fill: bodyFill,
        }),
        rim(uid, "M28 48C32 40 39 36 48 36"),
      ],
      eyes: { lx: 41, rx: 59, cy: 61, width: 9, height: 14.5 },
      front: [
        pth("M27 38L44 12Q51 11 58 18L73 38Z", { fill: p.deep }),
        pth("M29 34H71L73 38H27Z", { fill: "#fbbf24" }),
        ell(50, 38.5, 33, 6.2, { fill: p.deep }),
        cir(52, 24, 2.6, { fill: "#fde68a" }),
      ],
    }),
  },
  beats: {
    bodyGradientCy: "36%",
    headOrigin: "50px 56px",
    eyeOrigin: "50px 56px",
    build: (uid, p, bodyFill) => ({
      back: [
        pth("M21 54C21 28 33 17 50 17C67 17 79 28 79 54", {
          fill: "none",
          stroke: p.deep,
          strokeWidth: 6.5,
          strokeLinecap: "round",
        }),
      ],
      body: [
        pth("M50 26C69 26 78 38 78 56C78 75 67 86 50 86C33 86 22 75 22 56C22 38 31 26 50 26Z", {
          fill: bodyFill,
        }),
        rim(uid, "M29 40C33 32 41 29 49 29"),
      ],
      eyes: { lx: 41.5, rx: 58.5, cy: 56, width: 8.8, height: 14.5 },
      front: [
        rct(13, 44, 11, 23, { rx: 5.5, fill: p.deep }),
        rct(15.5, 48, 4, 15, { rx: 2, fill: p.light }),
        rct(76, 44, 11, 23, { rx: 5.5, fill: p.deep }),
        rct(80.5, 48, 4, 15, { rx: 2, fill: p.light }),
      ],
    }),
  },
  chef: {
    bodyGradientCy: "44%",
    headOrigin: "50px 60px",
    eyeOrigin: "50px 61px",
    build: (uid, _p, bodyFill) => ({
      body: [
        pth("M23 58C23 41 34 34 50 34C66 34 77 41 77 58C77 77 66 87 50 87C34 87 23 77 23 58Z", {
          fill: bodyFill,
        }),
        rim(uid, "M29 47C33 40 40 37 48 37"),
      ],
      eyes: { lx: 41, rx: 59, cy: 61, width: 9, height: 14.5 },
      front: [
        pth(
          "M31 38L29 29C22 28 20 19 27 16C31 11 39 11 43 14C47 10 53 10 57 14C61 11 69 11 73 16C80 19 78 28 71 29L69 38Z",
          { fill: "#f8fafc" },
        ),
        rct(30, 34, 40, 6, { rx: 3, fill: "#e2e8f0" }),
      ],
    }),
  },
  snooze: {
    bodyGradientCy: "44%",
    headOrigin: "50px 60px",
    eyeOrigin: "50px 62px",
    build: (uid, p, bodyFill) => ({
      body: [
        pth("M22 59C22 41 34 33 50 33C66 33 78 41 78 59C78 77 67 88 50 88C33 88 22 77 22 59Z", {
          fill: bodyFill,
        }),
        rim(uid, "M28 47C32 40 39 37 48 37"),
      ],
      eyes: { lx: 41, rx: 59, cy: 62, width: 9.2, height: 11 },
      front: [
        pth("M24 44C27 25 40 16 56 17C69 18 79 28 84 42C79 44 74 42 71 39C62 41 37 43 24 44Z", {
          fill: p.deep,
        }),
        ell(48, 41, 26, 5.5, { fill: p.rim, opacity: 0.88 }),
        cir(84, 44, 6, { fill: p.rim }),
      ],
    }),
  },
  crown: {
    bodyGradientCy: "40%",
    headOrigin: "50px 58px",
    eyeOrigin: "50px 58px",
    build: (uid, _p, bodyFill) => ({
      body: [
        pth("M50 31C70 31 80 42 80 59C80 77 69 88 50 88C31 88 20 77 20 59C20 42 30 31 50 31Z", {
          fill: bodyFill,
        }),
        rim(uid, "M28 44C32 37 39 34 48 34"),
      ],
      eyes: { lx: 41, rx: 59, cy: 58, width: 9.2, height: 15 },
      front: [
        grp(
          [
            pth("M31 32L28 16L41 24L50 13L59 24L72 16L69 32Z", {
              fill: "#fbbf24",
              stroke: "#d97706",
              strokeWidth: 1.4,
              strokeLinejoin: "round",
            }),
            cir(50, 25, 2.2, { fill: "#fffbeb" }),
          ],
          { transform: "rotate(-7 50 28)" },
        ),
      ],
    }),
  },
  specs: {
    bodyGradientCy: "34%",
    headOrigin: "50px 50px",
    eyeOrigin: "50px 47px",
    build: (uid, p, bodyFill) => {
      const bow = p.base === "#ffffff" ? "#a97efe" : p.deep;
      return {
        body: [
          pth("M50 17C70 17 80 29 80 48C80 67 68 78 50 78C32 78 20 67 20 48C20 29 30 17 50 17Z", {
            fill: bodyFill,
          }),
          rim(uid, "M27 32C32 23 40 20 49 20"),
        ],
        eyes: { lx: 38.5, rx: 61.5, cy: 47, width: 8.6, height: 14 },
        front: [
          grp(
            [
              cir(38.5, 47, 11.5, { fill: "#ffffff", fillOpacity: 0.12 }),
              cir(61.5, 47, 11.5, { fill: "#ffffff", fillOpacity: 0.12 }),
              pth("M49.5 47H50.5", { strokeLinecap: "round" }),
            ],
            { fill: "none", stroke: p.eyeInk, strokeWidth: 2.4 },
          ),
          pth("M50 78L40 72V84ZM50 78L60 72V84Z", { fill: bow }),
          cir(50, 78, 3, { fill: p.base === "#ffffff" ? "#7c3aed" : p.light }),
        ],
      };
    },
  },
};

export function characterAvatarArt(
  set: CharacterBotAvatarSet,
  color: string,
  idPrefix = "char",
  options: {
    page?: { background: string; foreground: string };
    flat?: boolean;
  } = {},
): CharacterAvatarArtwork {
  const palette = characterPalette(color, options.page);
  const spec = (Object.hasOwn(DESIGNS, set) ? DESIGNS[set] : undefined) ?? DESIGNS.beamo;
  const flat = options.flat ?? false;
  const bodyFill = flat ? palette.base : `url(#char-body-${idPrefix})`;
  const built = spec.build(idPrefix, palette, bodyFill, flat);
  const rimUrl = `url(#char-rim-${idPrefix})`;
  const flattenNode = (node: CharacterSvgNode): CharacterSvgNode => {
    if (node.kind === "g") {
      return {
        ...node,
        ...(node.stroke === rimUrl ? { stroke: palette.rim } : {}),
        children: node.children.map(flattenNode),
      };
    }
    if ("stroke" in node && node.stroke === rimUrl) {
      if (node.kind === "path" && node.strokeOpacity === undefined) {
        return { ...node, stroke: palette.rim, strokeOpacity: 0.3 };
      }
      return { ...node, stroke: palette.rim };
    }
    return node;
  };
  const normalizeNodes = (nodes: readonly CharacterSvgNode[]) =>
    flat ? nodes.map(flattenNode) : nodes;
  const gradients: CharacterGradient[] = flat
    ? []
    : [
        ...standardGradients(idPrefix, palette, spec.bodyGradientCy),
        ...(built.extraGradients ?? []),
      ];
  return {
    headOrigin: spec.headOrigin,
    eyeOrigin: spec.eyeOrigin,
    gradients,
    back: normalizeNodes(built.back ?? []),
    body: normalizeNodes(built.body),
    eyes: defaultEyes(palette, built.eyes),
    eyeExtras: normalizeNodes(built.eyeExtras ?? []),
    front: normalizeNodes(built.front ?? []),
    palette,
  };
}

function escapeXmlAttr(value: string | number): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function serializeAttrs(attrs: Record<string, string | number | undefined>): string {
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${escapeXmlAttr(v!)}"`)
    .join("");
}

function serializeNode(node: CharacterSvgNode): string {
  if (node.kind === "path") {
    return `<path${serializeAttrs({
      d: node.d,
      fill: node.fill,
      "fill-opacity": node.fillOpacity,
      stroke: node.stroke,
      "stroke-width": node.strokeWidth,
      "stroke-opacity": node.strokeOpacity,
      "stroke-linecap": node.strokeLinecap,
      "stroke-linejoin": node.strokeLinejoin,
      opacity: node.opacity,
      transform: node.transform,
    })}/>`;
  }
  if (node.kind === "rect") {
    return `<rect${serializeAttrs({
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      rx: node.rx,
      fill: node.fill,
      "fill-opacity": node.fillOpacity,
      stroke: node.stroke,
      "stroke-width": node.strokeWidth,
      opacity: node.opacity,
      transform: node.transform,
    })}/>`;
  }
  if (node.kind === "circle") {
    return `<circle${serializeAttrs({
      cx: node.cx,
      cy: node.cy,
      r: node.r,
      fill: node.fill,
      "fill-opacity": node.fillOpacity,
      stroke: node.stroke,
      "stroke-width": node.strokeWidth,
      opacity: node.opacity,
      transform: node.transform,
    })}/>`;
  }
  if (node.kind === "ellipse") {
    return `<ellipse${serializeAttrs({
      cx: node.cx,
      cy: node.cy,
      rx: node.rx,
      ry: node.ry,
      fill: node.fill,
      "fill-opacity": node.fillOpacity,
      opacity: node.opacity,
      transform: node.transform,
    })}/>`;
  }
  return `<g${serializeAttrs({
    fill: node.fill,
    stroke: node.stroke,
    "stroke-width": node.strokeWidth,
    "stroke-linecap": node.strokeLinecap,
    opacity: node.opacity,
    transform: node.transform,
  })}>${node.children.map(serializeNode).join("")}</g>`;
}

/** Static transparent-corner SVG portrait of a character set, for notifications and stills. */
export function characterAvatarSvg(set: CharacterBotAvatarSet, color: string, size = 96): string {
  const art = characterAvatarArt(set, color, "still", { flat: true });
  const { lx, rx, cy, width, height, ink } = art.eyes;
  const r = width / 2;
  const eyes = [lx, rx]
    .map(
      (cx) =>
        `<rect${serializeAttrs({
          x: cx - r,
          y: cy - height / 2,
          width,
          height,
          rx: r,
          fill: ink,
        })}/>`,
    )
    .join("");
  const content = [
    ...art.back.map(serializeNode),
    ...art.body.map(serializeNode),
    eyes,
    ...art.eyeExtras.map(serializeNode),
    ...art.front.map(serializeNode),
  ].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg"${serializeAttrs({
    width: size,
    height: size,
    viewBox: CHARACTER_AVATAR_VIEWBOX,
  })}>${content}</svg>`;
}
