import type { PixelAvatarDesign, PixelPart } from "./pixel-avatar.js";
import type { Cell, Step } from "./pixel-kit.js";
import {
  cells,
  desk,
  frames,
  group,
  lag,
  onOff,
  op,
  path,
  pathOf,
  poses,
  rect,
  repeat,
  still,
  T,
  TERMINAL,
  TYPING,
  tr,
} from "./pixel-kit.js";

const PIXEL = [-1, -1, 18, 18] as const;
const at = (offset: number, rows: readonly string[]) =>
  cells([...Array<string>(offset).fill(""), ...rows], "#");
const bob = (dur: number, low: number) =>
  T(dur, [
    [0, tr(0, low)],
    [dur / 2, tr(0, low - 1)],
  ]);

// ---------- Sheet: a draped sheet with a restless hem ----------
const SHEET = [
  "......####......",
  "....########....",
  "...h#########...",
  "..h##########d..",
  "..h##########d..",
  "..h##########d..",
  "..###########d..",
  ".############dd.",
  ".############dd.",
  ".############dd.",
  ".############dd.",
];
const HEMS = [
  [".###.####.#####.", ".#....##....##.."],
  [".####.####.###..", "..##...#...#...."],
  ["..#####.######..", "...#..##...##..."],
];
const lids = (dur: number, times: readonly number[], first: boolean) =>
  T(dur, [
    [0, op(0)],
    ...times.flatMap((t): Step[] =>
      first
        ? [
            [t, op(1)],
            [t + 240, op(0)],
          ]
        : [
            [t + 60, op(1)],
            [t + 180, op(0)],
          ],
    ),
  ]);

export const sheet: PixelAvatarDesign = {
  id: "sheet",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(SHEET, "#"), "ghost"),
        path(cells(SHEET, "h"), "ghostHi"),
        path(cells(SHEET, "d"), "ghostLo"),
        ...HEMS.map((hem, i) => path(at(11, hem), "ghost", { part: `h${i}` })),
        group(
          [
            group([rect(4, 5, 2, 2), rect(10, 5, 2, 2)], { ink: "void" }),
            group([rect(4, 5, 2, 1), rect(10, 5, 2, 1)], { ink: "ghost", part: "l1" }),
            group([rect(4, 6, 2, 1), rect(10, 6, 2, 1)], { ink: "ghost", part: "l2" }),
          ],
          { part: "gz" },
        ),
      ],
      { part: "head" },
    ),
    desk("term", "ghostLo"),
  ],
  parts: {
    head: poses(bob(2400, 1), bob(2400, 1), bob(2400, 2)),
    gz: poses(
      T(24000, [
        [0, tr(0)],
        [6500, tr(-1)],
        [7300, tr(0)],
        [16000, tr(1, 1)],
        [16800, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [500, tr(-1)],
        [1600, tr(-1, -1)],
        [2300, tr(0)],
        [2900, tr(1)],
        [4000, tr(1, -1)],
        [4600, tr(0)],
      ]),
      repeat(
        T(2400, [
          [0, tr(0, 1)],
          [800, tr(-1, 1)],
          [1600, tr(1, 1)],
        ]),
        3,
      ),
    ),
    l1: poses(lids(24000, [3200, 13000], true), lids(6000, [5200], true), lids(7200, [6000], true)),
    l2: poses(
      lids(24000, [3200, 13000], false),
      lids(6000, [5200], false),
      lids(7200, [6000], false),
    ),
    h0: { all: frames(3, 300, 0) },
    h1: { all: frames(3, 300, 1) },
    h2: { all: frames(3, 300, 2) },
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Wisp: a flame-shaped spirit ----------
const WISP = [
  "................",
  "................",
  "................",
  ".....######.....",
  "....########....",
  "...##########...",
  "..############..",
  "..############..",
  "..############..",
  "...##########...",
  "....#########...",
  ".......######...",
  "..........###...",
  "............#...",
];
const TIPS = [
  ["........#.......", ".......##.......", "......####......"],
  [".......#........", "......###.......", "......####......"],
  ["................", "........#.......", ".....#####......"],
];
const wispMask = cells(WISP, "#");
const around = (x: number, y: number, inside: (a: number, b: number) => boolean) =>
  [-1, 0, 1].every((dx) => [-1, 0, 1].every((dy) => inside(x + dx, y + dy)));
const inWisp = (x: number, y: number) => (WISP[y] ?? "")[x] === "#";
const wispInner = wispMask.filter(([x, y]) => around(x, y, inWisp));
const innerSet = new Set(wispInner.map(([x, y]) => `${x},${y}`));
const wispCore = wispInner.filter(([x, y]) => around(x, y, (a, b) => innerSet.has(`${a},${b}`)));
const wispLook = T(6000, [
  [0, tr(0)],
  [600, tr(-1)],
  [1800, tr(1)],
  [3000, tr(0, -1)],
  [4000, tr(0)],
]);
const wispWork = T(1800, [
  [0, tr(-1, 1)],
  [600, tr(0, 1)],
  [1200, tr(1, 1)],
]);

export const wisp: PixelAvatarDesign = {
  id: "wisp",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(wispMask, "bot"),
        path(wispInner, "glow"),
        path(wispCore, "ghostHi"),
        ...TIPS.map((tip, i) => path(cells(tip, "#"), "bot", { part: `t${i}` })),
        group([rect(5, 6, 1, 2, { part: "wl" }), rect(9, 6, 1, 2, { part: "wr" })], {
          part: "eon",
          ink: "void",
        }),
      ],
      { part: "head" },
    ),
    desk("term", "botLo"),
  ],
  parts: {
    head: poses(bob(3000, 1), bob(3000, 1), bob(3000, 2)),
    // Only the left eye wanders off now and then.
    wl: poses(
      T(24000, [
        [0, tr(0)],
        [10000, tr(-1)],
        [10900, tr(0)],
        [18000, tr(0, 1)],
        [18600, tr(0)],
      ]),
      wispLook,
      wispWork,
    ),
    wr: poses(
      T(24000, [
        [0, tr(0)],
        [18000, tr(0, 1)],
        [18600, tr(0)],
      ]),
      wispLook,
      wispWork,
    ),
    eon: poses(
      onOff(24000, [4600, 15000], 120),
      onOff(6000, [5200], 120),
      onOff(5400, [4500], 120),
    ),
    t0: { all: frames(3, 150, 0) },
    t1: { all: frames(3, 150, 1) },
    t2: { all: frames(3, 150, 2) },
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Wraith: a hooded robe around an empty face ----------
const WRAITH = [
  ".......##.......",
  "......####......",
  ".....h#####.....",
  "....h#vvvv#d....",
  "...h#vvvvvv#d...",
  "...#vvvvvvvv#...",
  "..h#vvvvvvvv#d..",
  "..##vvvvvvvv#d..",
  "..###vvvvvv##d..",
  ".h####vvvv####d.",
  ".#############d.",
  ".#############d.",
];
const ROBES = [
  [".##.####.###.##.", ".#...##...#...#."],
  [".###.###.####...", "..#...#...##...."],
  ["..####.###.####.", "...#...##....#.."],
];
const pinpoint = (x: number, part: string) =>
  group([rect(x, 6, 1, 1), rect(x, 7, 1, 1, { opacity: 0.3 })], { part });
const comeBack = (length: number): PixelPart =>
  poses(
    onOff(24000, [3000, 17000], length),
    onOff(6000, [5000], length),
    onOff(6000, [5000], length),
  );

export const wraith: PixelAvatarDesign = {
  id: "wraith",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(WRAITH, "#"), "ghostDk"),
        path(cells(WRAITH, "h"), "ghostLo"),
        path(cells(WRAITH, "d"), "ghostXd"),
        path(cells(WRAITH, "v"), "void"),
        ...ROBES.map((robe, i) => path(at(12, robe), "ghostDk", { part: `r${i}` })),
        group([group([pinpoint(6, "ql"), pinpoint(9, "qr")], { part: "gz", ink: "glow" })], {
          clip: pathOf(cells(WRAITH, "v")),
        }),
      ],
      { part: "head" },
    ),
    desk("term", "ghostXd"),
  ],
  parts: {
    head: poses(bob(3600, 1), bob(3600, 1), bob(3600, 2)),
    gz: poses(
      T(24000, [
        [0, tr(0)],
        [5000, tr(-1)],
        [5800, tr(0)],
        [13000, tr(1, 1)],
        [13800, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [400, tr(-1)],
        [500, tr(-2)],
        [1700, tr(-1, -1)],
        [2300, tr(0)],
        [2400, tr(1)],
        [2500, tr(2)],
        [3600, tr(1, 1)],
        [4400, tr(0)],
      ]),
      repeat(
        T(2000, [
          [0, tr(-1, 1)],
          [700, tr(0, 1)],
          [1300, tr(1, 1)],
        ]),
        3,
      ),
    ),
    // After going out, the left eye comes back first.
    ql: comeBack(160),
    qr: comeBack(420),
    r0: { all: frames(3, 360, 0) },
    r1: { all: frames(3, 360, 1) },
    r2: { all: frames(3, 360, 2) },
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Echo: a ghost trailed by fading copies of itself ----------
const ECHO = [
  "......####......",
  "....########....",
  "...##########...",
  "..############..",
  "..############..",
  "..############..",
  "..############..",
  "..############..",
  "..############..",
  "...##########...",
  "....########....",
  ".....######.....",
  "......####......",
  ".......##.......",
];
const inEcho = (x: number, y: number) => (ECHO[y] ?? "")[x] === "#";
const echoMask = cells(ECHO, "#");
const echoHi: Cell[] = echoMask.filter(([x, y]) => !inEcho(x - 1, y) && y < 9);
const echoLo: Cell[] = echoMask.filter(([x, y]) => !inEcho(x + 1, y) || !inEcho(x, y + 1));
const echoBody = poses(
  T(4800, [
    [0, tr(0, 0)],
    [1200, tr(0, 1)],
    [2400, tr(0, 0)],
    [3600, tr(0, -1)],
  ]),
  T(6000, [
    [0, tr(0, 0)],
    [500, tr(-1, 0)],
    [1700, tr(1, 0)],
    [2900, tr(0, 0)],
    [3500, tr(0, -1)],
    [4300, tr(0, 0)],
  ]),
  T(2400, [
    [0, tr(0, 1)],
    [1200, tr(0, 2)],
  ]),
);
const echoGaze = poses(
  T(24000, [
    [0, tr(0)],
    [7000, tr(-1)],
    [7800, tr(0)],
    [17000, tr(1)],
    [17600, tr(0)],
  ]),
  T(6000, [
    [0, tr(0)],
    [500, tr(-1)],
    [1700, tr(1)],
    [2900, tr(0, -1)],
    [3700, tr(0)],
  ]),
  still(tr(0, 1)),
);
const echoLayer = (k: number) =>
  group(
    [
      path(echoMask, "ghost"),
      path(echoHi, "ghostHi"),
      path(echoLo, "ghostLo"),
      group(
        [
          group([rect(5, 5, 1, 2), rect(10, 5, 1, 2)], {
            ink: "void",
            ...(k === 0 ? { part: "eo" } : {}),
          }),
        ],
        {
          part: `g${k}`,
        },
      ),
    ],
    { part: `b${k}`, opacity: [1, 0.34, 0.14][k] },
  );

export const echo: PixelAvatarDesign = {
  id: "echo",
  box: PIXEL,
  rx: 3.6,
  // The copies sit behind; only the front one blinks.
  nodes: [echoLayer(2), echoLayer(1), echoLayer(0), desk("term", "ghostLo")],
  parts: {
    b0: echoBody,
    b1: lag(echoBody, 160),
    b2: lag(echoBody, 320),
    g0: echoGaze,
    g1: lag(echoGaze, 160),
    g2: lag(echoGaze, 320),
    eo: poses(onOff(24000, [3600, 14200], 130), onOff(6000, [5200], 130), onOff(7200, [6000], 130)),
    term: TERMINAL,
    ...TYPING,
  },
};
