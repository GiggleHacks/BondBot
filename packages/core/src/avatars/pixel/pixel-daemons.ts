import type { PixelAvatarDesign } from "./pixel-avatar.js";
import type { Cell, Step } from "./pixel-kit.js";
import {
  cells,
  desk,
  group,
  head,
  onOff,
  op,
  path,
  pathOf,
  poses,
  rect,
  repeat,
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
