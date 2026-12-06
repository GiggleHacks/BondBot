import type { ProductEvent } from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import { expect, it, vi } from "vitest";
import type { ThreadFeedFrame } from "./thread-feed";
import { createThreadFeed } from "./thread-feed";

/** A shared stream the test feeds by hand, ending when its reader aborts. */
function streams() {
  const opened: { bots: unknown; send: (frame: ThreadFeedFrame) => void }[] = [];
  const open = vi.fn(async (bots: unknown, signal: AbortSignal) => {
    const queue: ThreadFeedFrame[] = [];
    let arrived = deferred<void>();
    opened.push({
      bots,
      send: (frame) => {
        queue.push(frame);
        arrived.resolve();
      },
    });
    signal.addEventListener("abort", () => arrived.resolve());
    return (async function* () {
      while (!signal.aborted) {
        const frame = queue.shift();
        if (frame) {
          yield frame;
          continue;
        }
        await arrived.promise;
        arrived = deferred<void>();
      }
    })();
  });
  return { open, opened };
}

const event = (seq: number) => ({ seq, type: "thread.message.created" }) as ProductEvent;

it("shares one stream, routes each chat's events and resumes from them when one leaves", async () => {
  vi.useFakeTimers();
  try {
    const { open, opened } = streams();
    const subscribe = createThreadFeed(open);
    const leaving = new AbortController();
    const [ada, bo] = (
      await Promise.all([
        subscribe("ada", 3, new AbortController().signal),
        subscribe("bo", 7, leaving.signal),
      ])
    ).map((events) => events[Symbol.asyncIterator]());
    await vi.advanceTimersByTimeAsync(60);
    expect(open).toHaveBeenCalledTimes(1);
    expect(opened[0]!.bots).toEqual([
      { botId: "ada", cursor: 3 },
      { botId: "bo", cursor: 7 },
    ]);

    opened[0]!.send({ botId: "ada", event: event(4) });
    await expect(ada!.next()).resolves.toMatchObject({ value: { seq: 4 } });

    leaving.abort();
    await expect(bo!.next()).resolves.toMatchObject({ done: true });
    await vi.advanceTimersByTimeAsync(60);
    expect(opened[1]!.bots).toEqual([{ botId: "ada", cursor: 4 }]);

    // A chat the server refuses ends, so its owner can find out why.
    opened[1]!.send({ botId: "ada" });
    await expect(ada!.next()).resolves.toMatchObject({ done: true });
  } finally {
    vi.useRealTimers();
  }
});

it("coalesces staggered tile mounts within the 50ms debounce window and bounds queue length", async () => {
  vi.useFakeTimers();
  try {
    const { open, opened } = streams();
    const subscribe = createThreadFeed(open, { maxQueueSize: 5 });
    const iterA = (await subscribe("a", 0, new AbortController().signal))[Symbol.asyncIterator]();
    await vi.advanceTimersByTimeAsync(20);
    await subscribe("b", 0, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(20);
    await subscribe("c", 0, new AbortController().signal);
    expect(open).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(55);
    expect(open).toHaveBeenCalledTimes(1);
    expect(opened[0]!.bots).toHaveLength(3);

    for (let seq = 1; seq <= 8; seq += 1) {
      opened[0]!.send({ botId: "a", event: event(seq) });
    }
    // Let the shared feed's async iterator drain all 8 frames into the member's bounded queue.
    for (let i = 0; i < 40; i += 1) await Promise.resolve();
    const received: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const item = await iterA.next();
      if (!item.done) received.push(item.value.seq);
    }
    expect(received).toEqual([4, 5, 6, 7, 8]);
  } finally {
    vi.useRealTimers();
  }
});
