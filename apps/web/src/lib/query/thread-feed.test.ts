import type { ProductEvent } from "@rakazo/contracts";
import { deferred, flush } from "@rakazo/core/test-async";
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
  const { open, opened } = streams();
  const subscribe = createThreadFeed(open);
  const leaving = new AbortController();
  const [ada, bo] = (
    await Promise.all([
      subscribe("ada", 3, new AbortController().signal),
      subscribe("bo", 7, leaving.signal),
    ])
  ).map((events) => events[Symbol.asyncIterator]());
  await flush();
  expect(open).toHaveBeenCalledTimes(1);
  expect(opened[0]!.bots).toEqual([
    { botId: "ada", cursor: 3 },
    { botId: "bo", cursor: 7 },
  ]);

  opened[0]!.send({ botId: "ada", event: event(4) });
  await expect(ada!.next()).resolves.toMatchObject({ value: { seq: 4 } });

  leaving.abort();
  await expect(bo!.next()).resolves.toMatchObject({ done: true });
  await flush();
  expect(opened[1]!.bots).toEqual([{ botId: "ada", cursor: 4 }]);

  // A chat the server refuses ends, so its owner can find out why.
  opened[1]!.send({ botId: "ada" });
  await expect(ada!.next()).resolves.toMatchObject({ done: true });
});
