import type { PixelAvatarDesign, PixelPart, PixelTrack } from "./pixel-avatar.js";
import type { Cell, Step } from "./pixel-kit.js";
import {
  cells,
  desk,
  group,
  head,
  lag,
  mirrorX,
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

const blinkOpen = (dur: number, times: readonly number[], length: number) =>
  onOff(dur, times, length);

const blinkClosed = (dur: number, times: readonly number[], length: number) =>
  T(dur, [
    [0, op(0)],
    ...times.flatMap((t): Step[] => [
      [t, op(1)],
      [t + length, op(0)],
    ]),
  ]);

// ---------- Prism: a faceted crystal octahedron with floating wing-shards ----------
const PRISM = [
  "................",
  ".......h#.......",
  "......hh##......",
  ".....hhh###.....",
  "....hhhvv###....",
  "...hhhvvvv###...",
  "..hhhvvvvvv###..",
  "..###vvvvvvddd..",
  "...###vvvvddd...",
  "....###vvddd....",
  ".....###ddd.....",
  "......##dd......",
  ".......#d.......",
];
const PRISM_WING_HI: Cell[] = [
  [0, 3],
  [1, 4],
];
const PRISM_WING_MID: Cell[] = [
  [0, 4],
  [1, 5],
];
const prismWing = (dx: number): PixelPart =>
  poses(
    T(4800, [
      [0, tr(0, 0)],
      [2400, tr(0, -1)],
    ]),
    T(6000, [
      [0, tr(0, 0)],
      [700, tr(dx, -1)],
      [2500, tr(0, 0)],
      [3400, tr(dx, 0)],
      [4800, tr(0, 0)],
    ]),
    T(1600, [
      [0, tr(0, 1)],
      [800, tr(-dx, 1)],
    ]),
  );

export const prism: PixelAvatarDesign = {
  id: "prism",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(PRISM, "#"), "bot"),
        path(cells(PRISM, "h"), "botHi"),
        path(cells(PRISM, "d"), "botLo"),
        path(cells(PRISM, "v"), "void"),
        group([path(PRISM_WING_HI, "botHi"), path(PRISM_WING_MID, "bot")], { part: "wl" }),
        group([path(mirrorX(PRISM_WING_HI), "bot"), path(mirrorX(PRISM_WING_MID), "botLo")], {
          part: "wr",
        }),
        group(
          [
            group(
              [
                group([rect(7, 5, 2, 3, { ink: "glow" }), rect(7, 4, 2, 1, { ink: "botHi" })], {
                  part: "eo",
                }),
                rect(6, 6, 4, 1, { ink: "botHi", part: "ec" }),
              ],
              { part: "gz" },
            ),
          ],
          { clip: pathOf(cells(PRISM, "v")) },
        ),
      ],
      { part: "head" },
    ),
    desk("term", "botLo"),
  ],
  parts: {
    head: head(0),
    wl: prismWing(-1),
    wr: prismWing(1),
    gz: poses(
      T(24000, [
        [0, tr(0)],
        [7200, tr(-1)],
        [7900, tr(0)],
        [16800, tr(1)],
        [17400, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [450, tr(-1)],
        [1450, tr(-1, -1)],
        [2200, tr(0)],
        [2850, tr(1)],
        [3900, tr(1, -1)],
        [4650, tr(0)],
      ]),
      repeat(
        T(2400, [
          [0, tr(-1, 1)],
          [800, tr(0, 2)],
          [1600, tr(1, 1)],
        ]),
        3,
      ),
    ),
    eo: poses(
      blinkOpen(24000, [3400, 14600], 110),
      blinkOpen(6000, [5200], 110),
      blinkOpen(7200, [6100], 100),
    ),
    ec: poses(
      blinkClosed(24000, [3400, 14600], 110),
      blinkClosed(6000, [5200], 110),
      blinkClosed(7200, [6100], 100),
    ),
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Oracle: a crowned ceremonial mask with three sensor eyes ----------
const ORACLE = [
  ".......hh.......",
  "......h##d......",
  "....hh####dd....",
  "..hhh######ddd..",
  "..h##hvvvv#d#d..",
  "..h##vvvvvv##d..",
  "..d#vvvvvvvv#d..",
  "...##vvvvvv##...",
  "...h#vvvvvv#d...",
  "....##vvvv##....",
  "...h###vv###d...",
  ".....##vv##.....",
  "......dddd......",
];

export const oracle: PixelAvatarDesign = {
  id: "oracle",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(ORACLE, "#"), "bot"),
        path(cells(ORACLE, "h"), "botHi"),
        path(cells(ORACLE, "d"), "botLo"),
        path(cells(ORACLE, "v"), "void"),
        group(
          [
            rect(7, 4, 2, 1, { ink: "glow", part: "p3" }),
            group(
              [
                group([rect(5, 6, 2, 1, { ink: "glow" }), rect(9, 6, 2, 1, { ink: "glow" })], {
                  part: "eo",
                }),
              ],
              { part: "gz" },
            ),
          ],
          { clip: pathOf(cells(ORACLE, "v")) },
        ),
      ],
      { part: "head" },
    ),
    desk("term", "botLo"),
  ],
  parts: {
    head: head(0),
    p3: poses(
      T(24000, [
        [0, op(1)],
        [9600, op(0.25)],
        [10200, op(1)],
        [19200, op(0.25)],
        [19600, op(1)],
      ]),
      T(6000, [
        [0, op(1)],
        [2400, op(0.25)],
        [2650, op(1)],
        [5200, op(0.25)],
        [5450, op(1)],
      ]),
      T(1200, [
        [0, op(1)],
        [600, op(0.35)],
      ]),
    ),
    gz: poses(
      T(24000, [
        [0, tr(0)],
        [6400, tr(-1)],
        [7100, tr(0)],
        [15200, tr(1)],
        [15800, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [500, tr(-1)],
        [1600, tr(0, -1)],
        [2500, tr(1)],
        [3700, tr(0)],
      ]),
      repeat(
        T(2400, [
          [0, tr(-1, 1)],
          [800, tr(0, 1)],
          [1600, tr(1, 1)],
        ]),
        3,
      ),
    ),
    eo: poses(
      blinkOpen(24000, [3800, 14000], 120),
      blinkOpen(6000, [5100], 120),
      blinkOpen(7200, [6200], 120),
    ),
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Cortex: a chamfered CRT vessel with pixel-bracket eyes ----------
const CORTEX = [
  "................",
  ".....hhhhdd.....",
  "..hhhhhhhhhhdd..",
  ".hhvvvvvvvvvvdd.",
  ".h#vvvvvvvvvv#d.",
  ".h#vvvvvvvvvv#d.",
  ".h#vvvvvvvvvv#d.",
  ".d#vvvvvvvvvv#d.",
  ".d#vvvvvvvvvv#d.",
  "..d#vvvvvvvv#d..",
  "..####vvvv####..",
  "...dddddddddd...",
];
const BRACKETS: Cell[] = [
  [4, 4],
  [5, 4],
  [4, 5],
  [4, 6],
  [4, 7],
  [4, 8],
  [5, 8],
  [10, 4],
  [11, 4],
  [11, 5],
  [11, 6],
  [11, 7],
  [10, 8],
  [11, 8],
];

export const cortex: PixelAvatarDesign = {
  id: "cortex",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(CORTEX, "#"), "bot"),
        path(cells(CORTEX, "h"), "botHi"),
        path(cells(CORTEX, "d"), "botLo"),
        path(cells(CORTEX, "v"), "void"),
        rect(0, 5, 1, 2, { ink: "glow", part: "al" }),
        rect(15, 5, 1, 2, { ink: "glow", part: "ar" }),
        group(
          [
            path(BRACKETS, "botHi", { part: "brk" }),
            group(
              [
                group([rect(6, 5, 1, 2, { ink: "glow" }), rect(9, 5, 1, 2, { ink: "glow" })], {
                  part: "eo",
                }),
                group([rect(6, 6, 1, 1, { ink: "botHi" }), rect(9, 6, 1, 1, { ink: "botHi" })], {
                  part: "ec",
                }),
              ],
              { part: "gz" },
            ),
          ],
          { clip: pathOf(cells(CORTEX, "v")) },
        ),
        rect(6, 10, 1, 1, { ink: "term", part: "cur" }),
      ],
      { part: "head" },
    ),
    desk("term", "botLo"),
  ],
  parts: {
    head: head(1),
    al: poses(
      T(3200, [
        [0, op(1)],
        [1600, op(0.3)],
      ]),
      T(1200, [
        [0, op(1)],
        [600, op(0.25)],
      ]),
      T(600, [
        [0, op(1)],
        [300, op(0.2)],
      ]),
    ),
    ar: poses(
      T(3200, [
        [0, op(0.3)],
        [1600, op(1)],
      ]),
      T(1200, [
        [0, op(0.25)],
        [600, op(1)],
      ]),
      T(600, [
        [0, op(0.2)],
        [300, op(1)],
      ]),
    ),
    brk: poses(still(tr(0, 0)), still(tr(0, 0)), still(tr(0, 1))),
    gz: poses(
      T(24000, [
        [0, tr(0)],
        [6800, tr(-1)],
        [7500, tr(0)],
        [17600, tr(1)],
        [18200, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [400, tr(-1)],
        [1500, tr(-1, -1)],
        [2300, tr(0)],
        [2900, tr(1)],
        [4000, tr(1, -1)],
        [4700, tr(0)],
      ]),
      repeat(
        T(2400, [
          [0, tr(-1, 1)],
          [800, tr(0, 1)],
          [1600, tr(1, 1)],
        ]),
        3,
      ),
    ),
    eo: poses(
      blinkOpen(24000, [4100, 4280, 15400], 90),
      blinkOpen(6000, [5300], 110),
      blinkOpen(7200, [6300], 100),
    ),
    ec: poses(
      blinkClosed(24000, [4100, 4280, 15400], 90),
      blinkClosed(6000, [5300], 110),
      blinkClosed(7200, [6300], 100),
    ),
    cur: poses(
      still(op(0)),
      T(1000, [
        [0, op(0.8)],
        [500, op(0)],
      ]),
      T(800, [
        [0, { ...tr(0), o: 1 }],
        [200, { ...tr(1), o: 1 }],
        [400, { ...tr(2), o: 1 }],
        [600, { ...tr(3), o: 1 }],
      ]),
    ),
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Orrery: a ringed orbital sphere with a snapping satellite ----------
const ORRERY = [
  "................",
  "......####......",
  "....hh####dd....",
  "...hh######dd...",
  "...#vvvvvvvv#...",
  "...#vvvvvvvv#...",
  "...#vvvvvvvv#...",
  "...#vvvvvvvv#...",
  "...###d##dddd...",
  "....###dddddd...",
  "......dddddd....",
  "................",
];
const ORRERY_RING_BACK: Cell[] = [
  [10, 1],
  [11, 0],
  [12, 0],
  [13, 0],
  [14, 1],
  [14, 2],
  [1, 8],
  [1, 9],
  [1, 10],
  [2, 11],
  [3, 11],
];
const ORRERY_RING_FRONT: Cell[] = [
  [4, 10],
  [5, 10],
  [6, 9],
  [7, 9],
  [8, 8],
  [9, 8],
  [10, 7],
  [11, 6],
  [12, 5],
  [13, 4],
  [14, 3],
];
const ORRERY_IRIS: Cell[] = [
  [7, 4],
  [8, 4],
  [6, 5],
  [9, 5],
  [7, 6],
  [8, 6],
];
const orbitTrack = (stepMs: number): PixelTrack => {
  const pathPts: readonly (readonly [number, number, number])[] = [
    [0, 0, 1],
    [-1, -2, 1],
    [-3, -1, 1],
    [-5, 0, 0],
    [-12, 7, 1],
    [-10, 9, 1],
    [-8, 8, 1],
    [-5, 6, 1],
    [-2, 4, 1],
    [0, 2, 1],
  ];
  return T(
    pathPts.length * stepMs,
    pathPts.map(([x, y, o], i): Step => [i * stepMs, { x, y, o }]),
  );
};
const satIdle = orbitTrack(400);
const satLook = orbitTrack(240);
const satWork = orbitTrack(140);

export const orrery: PixelAvatarDesign = {
  id: "orrery",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(ORRERY_RING_BACK, "botLo"),
        path(cells(ORRERY, "#"), "bot"),
        path(cells(ORRERY, "h"), "botHi"),
        path(cells(ORRERY, "d"), "botLo"),
        path(cells(ORRERY, "v"), "void"),
        path(ORRERY_RING_FRONT, "botHi"),
        group(
          [
            group(
              [
                path(ORRERY_IRIS, "glow", { part: "eo" }),
                rect(6, 6, 4, 1, { ink: "glow", part: "ec" }),
              ],
              { part: "gz" },
            ),
          ],
          { clip: pathOf(cells(ORRERY, "v")) },
        ),
        rect(13, 2, 1, 1, { ink: "glow", part: "sat" }),
        rect(13, 2, 1, 1, { ink: "botHi", part: "sat2" }),
      ],
      { part: "head" },
    ),
    desk("term", "botLo"),
  ],
  parts: {
    head: head(0),
    gz: poses(
      T(24000, [
        [0, tr(0)],
        [7500, tr(-1)],
        [8200, tr(0)],
        [17000, tr(1)],
        [17600, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [450, tr(-1)],
        [1600, tr(1)],
        [2800, tr(0)],
        [3700, tr(1, -1)],
        [4600, tr(0)],
      ]),
      repeat(
        T(2400, [
          [0, tr(-1, 1)],
          [800, tr(0, 1)],
          [1600, tr(1, 1)],
        ]),
        3,
      ),
    ),
    eo: poses(
      blinkOpen(24000, [3600, 14800], 110),
      blinkOpen(6000, [5200], 110),
      blinkOpen(7200, [6100], 110),
    ),
    ec: poses(
      blinkClosed(24000, [3600, 14800], 110),
      blinkClosed(6000, [5200], 110),
      blinkClosed(7200, [6100], 110),
    ),
    sat: poses(satIdle, satLook, satWork),
    sat2: lag(poses(satIdle, satLook, satWork), 140),
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Glitch: classic BondBot ghost with pixel-slice shear & sparks ----------
const GLITCH_TOP = [
  "................",
  "......hhhh......",
  "....hh####dd....",
  "...h########d...",
  "...h########d...",
  "...h########d...",
  "...h########d...",
  "...h########d...",
];
const GLITCH_SLICE = [
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "...h########d...",
  "..h##########d..",
];
const GLITCH_BASE = [
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  ".h############d.",
  ".##############.",
  "..dddddddddddd..",
];
const GLITCH_MASK = [
  ...GLITCH_TOP.slice(0, 8),
  ...GLITCH_SLICE.slice(8, 10),
  ...GLITCH_BASE.slice(10, 13),
];

export const glitch: PixelAvatarDesign = {
  id: "glitch",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(GLITCH_TOP, "#"), "bot"),
        path(cells(GLITCH_TOP, "h"), "botHi"),
        path(cells(GLITCH_TOP, "d"), "botLo"),
        path(cells(GLITCH_BASE, "#"), "bot"),
        path(cells(GLITCH_BASE, "h"), "botHi"),
        path(cells(GLITCH_BASE, "d"), "botLo"),
        group(
          [
            path(cells(GLITCH_SLICE, "#"), "bot"),
            path(cells(GLITCH_SLICE, "h"), "botHi"),
            path(cells(GLITCH_SLICE, "d"), "botLo"),
          ],
          { part: "slice" },
        ),
        rect(1, 7, 1, 1, { ink: "botHi", part: "sp1" }),
        rect(14, 9, 1, 1, { ink: "term", part: "sp2" }),
        group(
          [
            group(
              [
                group([rect(5, 4, 2, 3, { ink: "void" }), rect(9, 4, 2, 3, { ink: "void" })], {
                  part: "eo",
                }),
                group([rect(5, 5, 2, 1, { ink: "void" }), rect(9, 5, 2, 1, { ink: "void" })], {
                  part: "ec",
                }),
              ],
              { part: "gz" },
            ),
          ],
          { clip: pathOf(cells(GLITCH_MASK, "#hd")) },
        ),
      ],
      { part: "head" },
    ),
    desk("term", "botLo"),
  ],
  parts: {
    head: head(0),
    slice: poses(
      T(24000, [
        [0, tr(0)],
        [4800, tr(1)],
        [4960, tr(0)],
        [13200, tr(-1)],
        [13320, tr(1)],
        [13440, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [1200, tr(1)],
        [1350, tr(0)],
        [3600, tr(-1)],
        [3750, tr(0)],
      ]),
      T(1600, [
        [0, tr(0)],
        [500, tr(1)],
        [640, tr(0)],
        [1200, tr(-1)],
        [1300, tr(0)],
      ]),
    ),
    sp1: poses(
      T(24000, [
        [0, { ...tr(0, 0), o: 0.7 }],
        [4800, { ...tr(-1, 0), o: 1 }],
        [5200, { ...tr(0, 0), o: 0.7 }],
        [13200, { ...tr(0, -1), o: 1 }],
        [13600, { ...tr(0, 0), o: 0.7 }],
      ]),
      T(3000, [
        [0, { ...tr(0, 0), o: 0.8 }],
        [1200, { ...tr(-1, -1), o: 1 }],
        [1800, { ...tr(0, 0), o: 0.8 }],
      ]),
      T(800, [
        [0, { ...tr(0, 0), o: 1 }],
        [400, { ...tr(-1, 1), o: 0.4 }],
      ]),
    ),
    sp2: poses(
      T(24000, [
        [0, { ...tr(0, 0), o: 0.9 }],
        [4800, { ...tr(1, 0), o: 1 }],
        [5100, { ...tr(0, 0), o: 0.3 }],
        [13200, { ...tr(1, -1), o: 1 }],
        [13550, { ...tr(0, 0), o: 0.9 }],
      ]),
      T(2400, [
        [0, { ...tr(0, 0), o: 1 }],
        [900, { ...tr(1, 0), o: 0.4 }],
        [1600, { ...tr(0, -1), o: 1 }],
      ]),
      T(600, [
        [0, { ...tr(0, 0), o: 1 }],
        [300, { ...tr(1, 0), o: 0.35 }],
      ]),
    ),
    gz: poses(
      T(24000, [
        [0, tr(0)],
        [7000, tr(-1)],
        [7700, tr(0)],
        [16400, tr(1)],
        [17000, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [500, tr(-1)],
        [1600, tr(-1, -1)],
        [2300, tr(0)],
        [2900, tr(1)],
        [4000, tr(1, -1)],
        [4700, tr(0)],
      ]),
      repeat(
        T(2400, [
          [0, tr(-1, 2)],
          [800, tr(0, 2)],
          [1600, tr(1, 2)],
        ]),
        3,
      ),
    ),
    eo: poses(
      blinkOpen(24000, [3200, 14400], 110),
      blinkOpen(6000, [5200], 110),
      blinkOpen(7200, [6100], 100),
    ),
    ec: poses(
      blinkClosed(24000, [3200, 14400], 110),
      blinkClosed(6000, [5200], 110),
      blinkClosed(7200, [6100], 100),
    ),
    term: TERMINAL,
    ...TYPING,
  },
};

// ---------- Daemon: dark-terminal classic BondBot ghost with > < eyes ----------
const DAEMON = [
  "................",
  "......hhhh......",
  "....hhvvvvdd....",
  "...hvvvvvvvv#...",
  "...hvvvvvvvv#...",
  "...hvvvvvvvv#...",
  "...hvvvvvvvv#...",
  "...hvvvvvvvv#...",
  "...hvvvvvvvv#...",
  "..h#vvvvvvvv#d..",
  ".h#vvvvvvvvvv#d.",
  ".#dddvvvvvvddd#.",
  ".....dddddd.....",
];
const DAEMON_EYES: Cell[] = [
  [5, 4],
  [6, 5],
  [5, 6],
  [10, 4],
  [9, 5],
  [10, 6],
];

export const daemon: PixelAvatarDesign = {
  id: "daemon",
  box: PIXEL,
  rx: 3.6,
  nodes: [
    group(
      [
        path(cells(DAEMON, "#"), "bot"),
        path(cells(DAEMON, "h"), "botHi"),
        path(cells(DAEMON, "d"), "botLo"),
        path(cells(DAEMON, "v"), "void"),
        rect(5, 9, 1, 1, { ink: "term", part: "m1" }),
        rect(8, 8, 1, 1, { ink: "botHi", part: "m2" }),
        rect(10, 10, 1, 1, { ink: "term", part: "m3" }),
        group(
          [
            group(
              [
                path(DAEMON_EYES, "term", { part: "eo" }),
                group([rect(5, 5, 2, 1, { ink: "term" }), rect(9, 5, 2, 1, { ink: "term" })], {
                  part: "ec",
                }),
              ],
              { part: "gz" },
            ),
          ],
          { clip: pathOf(cells(DAEMON, "v")) },
        ),
      ],
      { part: "head" },
    ),
    desk("term", "botLo"),
  ],
  parts: {
    head: head(0),
    m1: poses(
      T(4800, [
        [0, op(0.35)],
        [1600, op(0.85)],
        [3200, op(0.2)],
      ]),
      T(1800, [
        [0, op(0.9)],
        [900, op(0.2)],
      ]),
      T(800, [
        [0, op(1)],
        [400, op(0.25)],
      ]),
    ),
    m2: poses(
      T(6400, [
        [0, op(0.2)],
        [2400, op(0.75)],
        [4800, op(0.35)],
      ]),
      T(1400, [
        [0, op(0.25)],
        [700, op(0.85)],
      ]),
      T(600, [
        [0, op(0.25)],
        [300, op(0.9)],
      ]),
    ),
    m3: poses(
      T(5200, [
        [0, op(0.6)],
        [2000, op(0.15)],
        [3800, op(0.8)],
      ]),
      T(2000, [
        [0, op(0.8)],
        [1000, op(0.2)],
      ]),
      T(700, [
        [0, op(0.9)],
        [350, op(0.2)],
      ]),
    ),
    gz: poses(
      T(24000, [
        [0, tr(0)],
        [6800, tr(-1)],
        [7500, tr(0)],
        [17000, tr(1)],
        [17600, tr(0)],
      ]),
      T(6000, [
        [0, tr(0)],
        [450, tr(-1)],
        [1500, tr(-1, -1)],
        [2300, tr(0)],
        [2900, tr(1)],
        [4000, tr(1, -1)],
        [4700, tr(0)],
      ]),
      repeat(
        T(2400, [
          [0, tr(-1, 2)],
          [800, tr(0, 2)],
          [1600, tr(1, 2)],
        ]),
        3,
      ),
    ),
    eo: poses(
      blinkOpen(24000, [3600, 14800], 110),
      blinkOpen(6000, [5200], 110),
      blinkOpen(7200, [6100], 100),
    ),
    ec: poses(
      blinkClosed(24000, [3600, 14800], 110),
      blinkClosed(6000, [5200], 110),
      blinkClosed(7200, [6100], 100),
    ),
    term: TERMINAL,
    ...TYPING,
  },
};
