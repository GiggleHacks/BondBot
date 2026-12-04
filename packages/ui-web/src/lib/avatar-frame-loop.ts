/** One display callback drives every canvas avatar on the page, each at its own rate. */
type Painter = { interval: number; due?: number; paint: () => void };

const painters = new Set<Painter>();
let request = 0;
/** Display frames arrive a little early or late; this much early still counts as due. */
const SLACK_MS = 4;
/** Below this width a figure's detail cannot be seen, so it redraws half as often. */
const LARGE_AVATAR_SIZE = 48;

/** Milliseconds between redraws: up to 60 a second while busy, half that at rest. */
export function avatarFrameInterval(size: number, busy: boolean): number {
  const full = size >= LARGE_AVATAR_SIZE ? 60 : 30;
  return 1000 / (busy ? full : full / 2);
}

function tick(now: number) {
  request = requestAnimationFrame(tick);
  for (const painter of painters) {
    // Whoever starts watching has just painted, so the first frame only sets the clock.
    if (painter.due === undefined) {
      painter.due = now + painter.interval;
      continue;
    }
    if (now < painter.due - SLACK_MS) continue;
    // Stepping from the last due time keeps the average rate, without catching up after a pause.
    painter.due = Math.max(painter.due + painter.interval, now);
    painter.paint();
  }
}

/** Calls `paint` every `interval` milliseconds until the returned function runs. */
export function watchAvatarFrames(interval: number, paint: () => void): () => void {
  const painter: Painter = { interval, paint };
  painters.add(painter);
  if (painters.size === 1) request = requestAnimationFrame(tick);
  return () => {
    if (painters.delete(painter) && painters.size === 0) cancelAnimationFrame(request);
  };
}
