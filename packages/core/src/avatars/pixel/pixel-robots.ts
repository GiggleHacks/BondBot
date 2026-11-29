import type { PixelAvatarDesign, PixelInk, PixelPart } from "./pixel-avatar.js";
import type { Cell } from "./pixel-kit.js";
import {
  cells,
  desk,
  group,
  head,
  ink,
  mirrorX,
  onOff,
  op,
  path,
  poses,
  rect,
  still,
  T,
  TERMINAL,
  TYPING,
  tr,
} from "./pixel-kit.js";

const PIXEL = [-1, -1, 18, 18] as const;

// ---------- Warden: a riot-helmet jaw under a heavy V brow ----------
const WARD = [
  "..############..",
  ".hhhhhhhhhhhhhd.",
  ".#############d.",
  ".#bb#######bb#d.",
  ".##bbb###bbb##d.",
  ".####bbbbbb###d.",
  ".##rrr####rrr#d.",
  ".#o#########o#d.",
  ".##g#g#g#g#g##d.",
  ".##g#g#g#g#g##d.",
  "..###########d..",
  "...#########d...",
  "....kkkkkkkk....",
];

export const warden: PixelAvatarDesign = {
  id: "warden",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(WARD, "#brg"), "metal"),
        path(cells(WARD, "ho"), "metalHi"),
        path(cells(WARD, "dgk"), "metalLo"),
        group(
          [
            path(cells(WARD, "r"), "red", { part: "slit" }),
            group([rect(4, 6, 1, 1), rect(11, 6, 1, 1)], { part: "core", ink: "redHot" }),
          ],
          { part: "eon" },
        ),
        path(cells(WARD, "b"), "void", { part: "brow" }),
      ],
      { part: "head" },
    ),
    desk("red", "metalLo"),
  ],
  parts: {
    head: head(1),
    brow: poses(
      T(24000, [
        [0, tr(0)],
        [11000, tr(0, 1)],
        [12600, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [2400, tr(0, 1)],
        [3700, tr(0)],
      ]),
      still(tr(0, 1)),
    ),
    core: poses(
      T(24000, [
        [0, tr(0)],
        [7000, tr(-1)],
        [7600, tr(0)],
        [17000, tr(1)],
        [17500, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [400, tr(-1)],
        [1800, tr(1)],
        [3200, tr(0)],
      ]),
      T(1200, [
        [0, tr(-1)],
        [400, tr(0)],
        [800, tr(1)],
      ]),
    ),
    eon: poses(onOff(24000, [4000, 4220], 90), onOff(6000, [5300], 90), onOff(4800, [4000], 90)),
    slit: {
      all: T(2400, [
        [0, ink("red")],
        [1200, ink("redMid")],
      ]),
    },
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Reaper: a chrome skull ----------
const REAP = [
  "....########....",
  "..h##########d..",
  ".h############d.",
  ".#############d.",
  ".##vvvv##vvvv##.",
  ".#vvvvv##vvvvv#.",
  ".#vvvvv##vvvvv#.",
  ".##vvv####vvv##.",
  "..#####vv#####..",
  "..####vvvv####..",
  "...##########...",
  "...JwJwJwJwJw...",
  "....JJJJJJJJ....",
];
const halo: Cell[] = [
  [3, 5],
  [5, 5],
  [10, 5],
  [12, 5],
  [4, 4],
  [11, 4],
];

export const reaper: PixelAvatarDesign = {
  id: "reaper",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(REAP, "#"), "metalHi"),
        path(cells(REAP, "h"), "ghostHi"),
        path(cells(REAP, "d"), "metal"),
        path(cells(REAP, "v"), "void"),
        path(cells(REAP, "J"), "metalHi", { part: "jaw" }),
        group(
          [
            group(
              [
                path(halo, "red", { part: "halo", opacity: 0.4 }),
                rect(4, 5, 1, 1, { ink: "red" }),
                rect(11, 5, 1, 1, { ink: "red" }),
              ],
              { part: "pon" },
            ),
          ],
          { part: "pup" },
        ),
      ],
      { part: "head" },
    ),
    group(
      [
        rect(2, 15, 12, 1, { ink: "screen" }),
        path(
          [
            [3, 15],
            [4, 15],
            [6, 15],
            [9, 15],
            [10, 15],
            [12, 15],
          ],
          "red",
          { part: "ba" },
        ),
        path(
          [
            [3, 15],
            [5, 15],
            [7, 15],
            [8, 15],
            [11, 15],
          ],
          "red",
          { part: "bb" },
        ),
      ],
      { part: "term" },
    ),
  ],
  parts: {
    head: head(0),
    pup: poses(
      T(24000, [
        [0, tr(0)],
        [5000, tr(1)],
        [5600, tr(0)],
        [14000, tr(-1, 1)],
        [14700, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [500, tr(-1, -1)],
        [1500, tr(-1)],
        [2300, tr(0)],
        [2900, tr(1, -1)],
        [3900, tr(1)],
        [4600, tr(0)],
      ]),
      T(1600, [
        [0, tr(-1, 2)],
        [400, tr(0, 2)],
        [800, tr(1, 2)],
        [1200, tr(0, 2)],
      ]),
    ),
    halo: poses(
      T(24000, [
        [0, op(0)],
        [9000, op(0.4)],
        [9800, op(0)],
      ]),
      T(6000, [
        [0, op(0)],
        [4700, op(0.4)],
        [5500, op(0)],
      ]),
      still(op(0)),
    ),
    pon: poses(
      onOff(24000, [2600, 18000], 140),
      onOff(6000, [5700], 120),
      onOff(6400, [5200], 120),
    ),
    jaw: poses(
      T(24000, [
        [0, tr(0)],
        [12000, tr(0, 1)],
        [12200, tr(0)],
        [12400, tr(0, 1)],
        [12600, tr(0)],
      ]),
      still(tr(0)),
      T(800, [
        [0, tr(0)],
        [400, tr(0, 1)],
      ]),
    ),
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Hex: horned, with a V visor and a fanged grin ----------
const HEX = [
  "...#........#...",
  "...##......##...",
  "....##hhhh##....",
  "...h########d...",
  "..h##########d..",
  ".#vv########vvd.",
  ".##vvvv##vvvv#d.",
  ".####vvvvvv###d.",
  ".#############d.",
  "..###########d..",
  "...#mmmmmmmm#...",
  "....#m####m#....",
  ".....######.....",
  "......####......",
];
const hexEye = (inward: number): PixelPart =>
  poses(
    T(24000, [
      [0, tr(0)],
      [6000, tr(-1)],
      [6800, tr(0)],
      [15000, tr(1)],
      [15600, tr(0)],
    ]),
    T(6000, [
      [0, tr(0)],
      [500, tr(-1)],
      [1700, tr(1)],
      [2900, tr(0)],
      [3800, tr(inward, 1)],
      [4800, tr(0)],
    ]),
    still(tr(inward, 1)),
  );

export const hex: PixelAvatarDesign = {
  id: "hex",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(HEX, "#"), "metal"),
        path(cells(HEX, "h"), "metalHi"),
        path(cells(HEX, "d"), "metalLo"),
        path(cells(HEX, "v"), "void"),
        path(cells(HEX, "m"), "void", { part: "grin" }),
        group([rect(4, 6, 2, 1, { part: "el" }), rect(10, 6, 2, 1, { part: "er" })], {
          part: "eon",
          ink: "red",
        }),
      ],
      { part: "head" },
    ),
    desk("red", "metalLo"),
  ],
  parts: {
    head: head(0),
    el: hexEye(1),
    er: hexEye(-1),
    eon: poses(onOff(24000, [3800, 3960], 70), onOff(6000, [5400], 90), onOff(4800, [4100], 90)),
    grin: poses(
      still(ink("void")),
      T(6000, [
        [0, ink("void")],
        [3800, ink("redMid")],
        [4800, ink("void")],
      ]),
      T(1000, [
        [0, ink("red")],
        [500, ink("redMid")],
      ]),
    ),
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Mandible: an insect machine with six eyes ----------
const MAND = [
  "................",
  ".....hhh###.....",
  "...hh#######d...",
  "..h#########dd..",
  ".h###########dd.",
  ".############dd.",
  ".############dd.",
  "..##########dd..",
  "...#########d...",
  "....########....",
  "......####......",
];
const MANDIBLE: Cell[] = [
  [5, 10],
  [4, 11],
  [4, 12],
  [5, 13],
];
const MAND_EYES: readonly (readonly [number, number, number, number, PixelInk])[] = [
  [4, 4, 2, 2, "red"],
  [10, 4, 2, 2, "red"],
  [3, 3, 1, 1, "redMid"],
  [12, 3, 1, 1, "redMid"],
  [3, 6, 1, 1, "redMid"],
  [12, 6, 1, 1, "redMid"],
];
const BLINKS = [[3000], [3150], [7000, 19000], [11000], [15500], [21000]];
const SCAN_ORDER = [2, 3, 0, 5, 1, 4];
const mandEye = (i: number): PixelPart =>
  poses(
    onOff(24000, BLINKS[i]!, 140),
    onOff(6000, [4200 + SCAN_ORDER[i]! * 90], 380),
    i < 2
      ? onOff(4800, [3900], 120)
      : T(800, [
          [0, op(i % 2 ? 1 : 0.3)],
          [400, op(i % 2 ? 0.3 : 1)],
        ]),
  );
const chew = (dx: number): PixelPart =>
  poses(
    T(24000, [
      [0, tr(0)],
      [9000, tr(dx)],
      [9300, tr(0)],
      [9600, tr(dx)],
      [9900, tr(0)],
    ]),
    still(tr(0)),
    T(600, [
      [0, tr(0)],
      [300, tr(dx)],
    ]),
  );

export const mandible: PixelAvatarDesign = {
  id: "mandible",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(MAND, "#"), "metal"),
        path(cells(MAND, "h"), "metalHi"),
        path(cells(MAND, "d"), "metalLo"),
        path(MANDIBLE, "metalHi", { part: "ml" }),
        path(mirrorX(MANDIBLE), "metalHi", { part: "mr" }),
        ...MAND_EYES.map(([x, y, w, h, fill], i) => rect(x, y, w, h, { ink: fill, part: `x${i}` })),
      ],
      { part: "head" },
    ),
    desk("red", "metalLo"),
  ],
  parts: {
    head: poses(
      still(tr(0)),
      T(6000, [
        [0, tr(0)],
        [600, tr(-1)],
        [2000, tr(1)],
        [3400, tr(0)],
      ]),
      still(tr(0, 1)),
    ),
    ml: chew(-1),
    mr: chew(1),
    ...Object.fromEntries(MAND_EYES.map((_, i) => [`x${i}`, mandEye(i)])),
    term: TERMINAL,
    ...TYPING,
  },
};
