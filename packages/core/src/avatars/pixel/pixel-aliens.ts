import type { PixelAvatarDesign, PixelInk, PixelNode } from "./pixel-avatar.js";
import type { Cell, Step } from "./pixel-kit.js";
import {
  cells,
  group,
  head,
  ink,
  op,
  path,
  pathOf,
  poses,
  rect,
  repeat,
  shift,
  still,
  T,
  TERMINAL,
  TYPING,
  tr,
  walk,
} from "./pixel-kit.js";

const PIXEL = [-1, -1, 18, 18] as const;

// ---------- Monolith: a tall cranium with void eyes ----------
const MONO = [
  ".....hh####.....",
  "...hh########...",
  "..h##########d..",
  ".h############d.",
  ".#############d.",
  ".##ee######ee#d.",
  ".##eeee##eeee#d.",
  "..##eee##eee#d..",
  "..###e####e##d..",
  "...#########d...",
  "....#######d....",
  ".....#####d.....",
  "......###d......",
];
const monoEyes = cells(MONO, "e");
const pupil = (x: number, y: number, fill: PixelInk = "glow") => ({ ...tr(x, y), ...ink(fill) });
const monoGaze = poses(
  T(24000, [
    [0, pupil(0, 0)],
    [6200, pupil(-1, 0)],
    [6700, pupil(0, 0)],
    [16000, pupil(1, 1)],
    [16600, pupil(0, 0)],
  ]),
  T(6000, [
    [0, pupil(0, 0)],
    [500, pupil(-1, 0)],
    [1600, pupil(-1, 1)],
    [2300, pupil(0, 0)],
    [2800, pupil(1, 0)],
    [3900, pupil(1, 1)],
    [4600, pupil(0, 0)],
  ]),
  repeat(
    T(2000, [
      [0, pupil(-1, 1, "term")],
      [500, pupil(0, 2, "term")],
      [1000, pupil(1, 1, "term")],
      [1500, pupil(0, 2, "term")],
    ]),
    4,
  ),
);
const lidX = (x: number) => tr(x, 0);
const wipe = (t: number): Step[] => [
  [t, lidX(-2)],
  [t + 70, lidX(0)],
  [t + 230, lidX(2)],
  [t + 300, lidX(-4)],
];

export const monolith: PixelAvatarDesign = {
  id: "monolith",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(MONO, "#"), "bot"),
        path(cells(MONO, "h"), "botHi"),
        path(cells(MONO, "d"), "botLo"),
        path(monoEyes, "void", { part: "eyes" }),
        rect(5, 6, 1, 1, { part: "pl" }),
        rect(10, 6, 1, 1, { part: "pr" }),
        group([rect(3, 5, 4, 4, { ink: "botLo", part: "lid" })], {
          clip: pathOf(monoEyes.filter(([x]) => x < 8)),
        }),
        group([rect(9, 5, 4, 4, { ink: "botLo", part: "lid" })], {
          clip: pathOf(monoEyes.filter(([x]) => x >= 8)),
        }),
      ],
      { part: "head" },
    ),
    group(
      [
        rect(3, 14, 10, 1, { ink: "screen" }),
        rect(2, 15, 12, 1, { ink: "botLo" }),
        path(
          [
            [4, 14],
            [5, 14],
            [7, 14],
            [10, 14],
          ],
          "term",
          { part: "ba" },
        ),
        path(
          [
            [4, 14],
            [6, 14],
            [8, 14],
            [9, 14],
            [11, 14],
          ],
          "term",
          { part: "bb" },
        ),
      ],
      { part: "term" },
    ),
  ],
  parts: {
    head: head(1),
    pl: monoGaze,
    pr: poses(shift(monoGaze.idle, 140), shift(monoGaze.look, 140), shift(monoGaze.work, 140)),
    lid: poses(
      T(24000, [[0, lidX(-4)], ...wipe(3000), ...wipe(13800), ...wipe(21000), ...wipe(21450)]),
      T(6000, [[0, lidX(-4)], ...wipe(5200)]),
      T(8000, [[0, lidX(-4)], ...wipe(6100)]),
    ),
    eyes: {
      all: T(4000, [
        [0, ink("void")],
        [1000, ink("void2")],
        [2000, ink("void3")],
        [3000, ink("void2")],
      ]),
    },
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Glyph: plain ASCII art ----------
const CW = 14;
const CH = 21;
const GLYPH = [
  "   _____   ",
  "  /.:.:.\\  ",
  " /:.:.:.:\\ ",
  "|: E . E :|",
  " \\.:.:.:./ ",
  "  \\:.:.:/  ",
  "   \\___/   ",
];
const EYE_FRAMES = ["◉", "◐", "◑", "◒", "◓", "─", "◡"];
const GLITCH: Cell = [4, 2];
const GLITCH_FRAMES = [".", "@", "¥"];
const cx = (c: number) => c * CW + CW / 2;
const baseline = (r: number) => r * CH + 15;
const glyphText = (text: string, c: number, r: number, fill: PixelInk): PixelNode => ({
  kind: "text",
  x: cx(c),
  y: baseline(r),
  text,
  ink: fill,
});
const strip = (list: readonly string[], c: number, r: number, fill: PixelInk) =>
  list.map((ch, i) => glyphText(ch, c + i, r, fill));
const cellClip = (c: number, r: number) => `M${c * CW} ${r * CH}h${CW}v${CH}h-${CW}z`;
const X = (i: number) => tr(-CW * i, 0);
const glyphHead: PixelNode[] = GLYPH.flatMap((row, r) =>
  [...row].flatMap((ch, c) =>
    ch === " " || ch === "E" || (c === GLITCH[0] && r === GLITCH[1])
      ? []
      : [glyphText(ch, c, r, /[.:]/.test(ch) ? "botLo" : "bot")],
  ),
);

export const glyph: PixelAvatarDesign = {
  id: "glyph",
  box: [-12, -14, 178, 178],
  rx: 34,
  nodes: [
    group(
      [
        ...glyphHead,
        group([group(strip(GLITCH_FRAMES, GLITCH[0], GLITCH[1], "botHi"), { part: "gl" })], {
          clip: cellClip(GLITCH[0], GLITCH[1]),
        }),
        group([group(strip(EYE_FRAMES, 3, 3, "glow"), { part: "ey" })], { clip: cellClip(3, 3) }),
        group([group(strip(EYE_FRAMES, 7, 3, "glow"), { part: "ey" })], { clip: cellClip(7, 3) }),
      ],
      { part: "head", font: { size: 22, weight: 600 } },
    ),
    group(
      [
        glyphText(">", 2, 7, "term"),
        group(
          [
            ...[..."λ01f"].map((ch, i) => glyphText(ch, 3 + i, 7, "term")),
            rect(3 * CW, 7 * CH, 6 * CW, CH, { ink: "plate", part: "cv" }),
            group([group([glyphText("_", 3, 7, "term")], { part: "cb" })], { part: "cv" }),
          ],
          { clip: `M${3 * CW} ${7 * CH}h${6 * CW}v${CH}h-${6 * CW}z` },
        ),
      ],
      { part: "term", font: { size: 20, weight: 600 } },
    ),
  ],
  parts: {
    head: poses(still(tr(0, 0)), still(tr(0, 0)), still(tr(0, 5))),
    ey: poses(
      T(24000, [
        [0, X(0)],
        [3000, X(5)],
        [3110, X(0)],
        [3260, X(5)],
        [3360, X(0)],
        [14500, X(6)],
        [14700, X(5)],
        [14800, X(0)],
      ]),
      T(6000, [
        [0, X(0)],
        [700, X(1)],
        [2000, X(0)],
        [2600, X(4)],
        [3700, X(2)],
        [4800, X(0)],
        [5300, X(5)],
        [5420, X(0)],
      ]),
      T(6400, [
        [0, X(3)],
        [5000, X(5)],
        [5100, X(3)],
      ]),
    ),
    gl: {
      all: T(11000, [
        [0, X(0)],
        [4200, X(1)],
        [4280, X(2)],
        [4340, X(0)],
        [9100, X(1)],
        [9160, X(0)],
      ]),
    },
    term: TERMINAL,
    cv: {
      all: T(1600, [
        [0, tr(0)],
        [200, tr(CW)],
        [400, tr(CW * 2)],
        [650, tr(CW * 3)],
        [800, tr(CW * 4)],
        [1350, tr(0)],
      ]),
    },
    cb: {
      all: T(500, [
        [0, op(1)],
        [250, op(0)],
      ]),
    },
  },
};

// ---------- Sentinel: a faceless helmet with one roaming light ----------
const SENT = [
  "................",
  ".....hh####.k...",
  "...hh#######d...",
  "..h#########dd..",
  ".h###########dd.",
  ".############dd.",
  ".#vvvvvvvvvvvvd.",
  ".#vvvvvvvvvvvvd.",
  ".############dd.",
  "..##########dd..",
  "...#########d...",
  "....#######d....",
  "......kkkk......",
];
const readLine = T(2400, [
  ...walk(0, -4, 4, 110, (v) => tr(v, 0)),
  ...walk(1100, -4, 4, 110, (v) => tr(v, 1)),
  [2200, tr(-4, 0)],
]);
const holo: Cell[] = [];
for (let x = 0; x < 20; x++) if ([0, 1, 3, 4, 5, 7, 8].includes(x % 10)) holo.push([x, 14]);

export const sentinel: PixelAvatarDesign = {
  id: "sentinel",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(SENT, "#"), "bot"),
        path(cells(SENT, "h"), "botHi"),
        path(cells(SENT, "dk"), "botLo"),
        path(cells(SENT, "v"), "void"),
        rect(13, 0, 1, 1, { ink: "glow", part: "ant" }),
        group(
          [
            group(
              [
                rect(5, 6, 6, 1, { ink: "bot", part: "stare" }),
                rect(6, 6, 1, 1, { ink: "bot", opacity: 0.5 }),
                rect(9, 6, 1, 1, { ink: "bot", opacity: 0.5 }),
                rect(7, 6, 2, 1, { ink: "glow" }),
              ],
              { part: "on" },
            ),
          ],
          { part: "eye" },
        ),
      ],
      { part: "head" },
    ),
    group(
      [
        rect(3, 14, 10, 2, { ink: "term", opacity: 0.14 }),
        group(
          [
            path(holo, "term", { part: "scroll" }),
            rect(3, 15, 6, 1, { ink: "term", opacity: 0.45 }),
          ],
          {
            clip: "M3 14h10v2h-10z",
          },
        ),
      ],
      { part: "term" },
    ),
  ],
  parts: {
    head: head(1),
    eye: poses(
      T(24000, [
        [0, tr(0)],
        [9000, tr(-1)],
        [15000, tr(0)],
        [19000, tr(1)],
        [22000, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        ...walk(300, -1, -4, 100, tr),
        ...walk(1900, -3, 4, 100, tr),
        ...walk(3900, 3, 0, 100, tr),
      ]),
      repeat(readLine, 3),
    ),
    on: poses(
      T(24000, [
        [0, op(1)],
        [4200, op(0)],
        [4320, op(1)],
        [17000, op(0)],
        [17100, op(1)],
        [17220, op(0)],
        [17320, op(1)],
      ]),
      T(6000, [
        [0, op(1)],
        [5400, op(0)],
        [5520, op(1)],
      ]),
      T(7200, [
        [0, op(1)],
        [6650, op(0)],
        [6750, op(1)],
      ]),
    ),
    stare: poses(
      still(op(0)),
      T(6000, [
        [0, op(0)],
        [4300, op(0.35)],
        [4420, op(0.6)],
        [5000, op(0)],
      ]),
      still(op(0)),
    ),
    ant: poses(
      T(2400, [
        [0, op(1)],
        [1200, op(0.25)],
      ]),
      T(800, [
        [0, op(1)],
        [400, op(0.25)],
      ]),
      T(400, [
        [0, op(1)],
        [200, op(0.25)],
      ]),
    ),
    term: TERMINAL,
    scroll: {
      all: T(
        1500,
        Array.from({ length: 10 }, (_, i): Step => [i * 150, tr(-i)]),
      ),
    },
  },
};

// ---------- Lattice: a hologram still resolving ----------
const LAT = [
  "......####......",
  "....########....",
  "...##########...",
  "..############..",
  "..############..",
  "..############..",
  "..############..",
  "...##########...",
  "...##########...",
  "....########....",
  ".....######.....",
  "......####......",
  ".......##.......",
];
const inLat = (x: number, y: number) => (LAT[y] ?? "")[x] === "#";
const latMask = cells(LAT, "#");
const DRIFT: Cell[] = [
  [2, 4],
  [13, 6],
  [6, 0],
  [7, 12],
];
const isDrift = (x: number, y: number) => DRIFT.some(([a, b]) => a === x && b === y);
const isEdge = (x: number, y: number) =>
  !inLat(x - 1, y) || !inLat(x + 1, y) || !inLat(x, y - 1) || !inLat(x, y + 1);
const slits = (y: number, h: number) => [rect(5, y, 1, h), rect(10, y, 1, h)];
type Slit = "o" | "m" | "c";
const slitTrack = (dur: number, states: readonly (readonly [number, Slit])[], which: Slit) =>
  T(
    dur,
    states.map(([t, s]): Step => [t, op(s === which ? 1 : 0)]),
  );
const LAT_STATES = {
  idle: [
    24000,
    [
      [0, "o"],
      [3400, "m"],
      [3480, "c"],
      [3600, "m"],
      [3680, "o"],
      [15200, "m"],
      [15280, "c"],
      [15400, "m"],
      [15480, "o"],
    ],
  ],
  look: [
    6000,
    [
      [0, "o"],
      [5000, "m"],
      [5080, "c"],
      [5200, "m"],
      [5280, "o"],
    ],
  ],
  work: [
    5600,
    [
      [0, "m"],
      [4300, "c"],
      [4450, "m"],
    ],
  ],
} as const;
const slitPart = (which: Slit) =>
  poses(
    slitTrack(LAT_STATES.idle[0], LAT_STATES.idle[1], which),
    slitTrack(LAT_STATES.look[0], LAT_STATES.look[1], which),
    slitTrack(LAT_STATES.work[0], LAT_STATES.work[1], which),
  );

export const lattice: PixelAvatarDesign = {
  id: "lattice",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(
          latMask.filter(([x, y]) => isEdge(x, y) && !isDrift(x, y)),
          "bot",
        ),
        path(
          latMask.filter(([x, y]) => !isEdge(x, y) && y % 2 === 0 && (x + y) % 2 === 0),
          "bot",
          { opacity: 0.42 },
        ),
        ...DRIFT.map(([x, y], i) => rect(x, y, 1, 1, { ink: "bot", part: `d${i + 1}` })),
        group(
          [
            rect(0, 0, 16, 1, { ink: "glow", part: "scan" }),
            rect(0, 8, 16, 5, { ink: "term", part: "up" }),
          ],
          {
            clip: pathOf(latMask),
          },
        ),
        group(
          [
            group(slits(4, 4), { part: "so" }),
            group(slits(5, 2), { part: "sm" }),
            group(slits(6, 1), { part: "sc" }),
          ],
          { part: "gz", ink: "glow" },
        ),
      ],
      { part: "head" },
    ),
    group([rect(4, 14, 8, 1, { ink: "term" }), rect(5, 15, 6, 1, { ink: "term", part: "tk" })], {
      part: "term",
    }),
  ],
  parts: {
    head: head(1),
    gz: poses(
      T(24000, [
        [0, tr(0)],
        [8000, tr(1)],
        [8600, tr(0)],
        [19000, tr(0, -1)],
        [19500, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [600, tr(-1)],
        [1500, tr(-1, -1)],
        [2300, tr(0)],
        [2900, tr(1)],
        [3800, tr(1, -1)],
        [4500, tr(0)],
      ]),
      T(5600, [
        [0, tr(0, 1)],
        [1400, tr(-1, 1)],
        [2100, tr(0, 1)],
        [3500, tr(1, 1)],
        [4200, tr(0, 1)],
      ]),
    ),
    so: slitPart("o"),
    sm: slitPart("m"),
    sc: slitPart("c"),
    d1: {
      all: T(7000, [
        [0, tr(0)],
        [2100, tr(-1)],
        [2250, tr(-2)],
        [2400, tr(-1)],
        [2550, tr(0)],
      ]),
    },
    d2: {
      all: T(9100, [
        [0, tr(0)],
        [5200, tr(1)],
        [5400, tr(2)],
        [5650, tr(0)],
      ]),
    },
    d3: {
      all: T(11300, [
        [0, tr(0)],
        [800, tr(0, -1)],
        [1000, tr(0)],
      ]),
    },
    d4: {
      all: T(13700, [
        [0, tr(0)],
        [9000, tr(0, 1)],
        [9150, tr(0, 2)],
        [9400, tr(0)],
      ]),
    },
    scan: {
      all: T(5200, [
        ...Array.from({ length: 13 }, (_, y): Step => [y * 90, { ...tr(0, y), o: 0.22 }]),
        [1170, { ...tr(0, 0), o: 0 }],
      ]),
    },
    up: poses(
      still(op(0)),
      still(op(0)),
      T(1400, [
        [0, op(0.22)],
        [350, op(0.32)],
        [700, op(0.18)],
        [1050, op(0.3)],
      ]),
    ),
    term: TERMINAL,
    tk: {
      all: T(700, [
        [0, op(1)],
        [350, op(0.4)],
      ]),
    },
  },
};
