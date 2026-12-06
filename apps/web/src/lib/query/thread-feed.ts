import type { ProductEvent } from "@rakazo/contracts";
import type { createSpaceRpc } from "./rpc";

/** No bot is a heartbeat; a bot with no event is a chat the server will not follow. */
export type ThreadFeedFrame = { botId?: string; event?: ProductEvent };

type Open = (
  bots: { botId: string; cursor: number }[],
  signal: AbortSignal,
) => Promise<AsyncIterable<ThreadFeedFrame>>;

type Member = {
  botId: string;
  cursor: number;
  queue: ProductEvent[];
  head: number;
  wake: (() => void) | null;
  ended: boolean;
  error?: unknown;
  heardAt: number;
};

/** After this long without a frame of its own, other chats' traffic stands in as its heartbeat. */
const QUIET_MS = 10_000;
/** Coalesce sequential tile mounts/unmounts into a single `subscribeMany` reopen. */
const DEFAULT_REOPEN_DEBOUNCE_MS = 50;
/** Bound per-member unread event buffers so slow consumers never leak unbounded memory. */
const DEFAULT_MAX_QUEUE_SIZE = 500;

function heartbeat(botId: string): ProductEvent {
  return {
    id: "heartbeat",
    spaceId: "",
    threadId: "",
    botId,
    seq: 0,
    type: "heartbeat",
    createdAt: new Date().toISOString(),
    payload: {},
  };
}

/**
 * Follows several bot chats over one stream, so showing more of them never takes more of the
 * browser's few connections. Each subscriber reads its own chat as if it had a stream to itself;
 * joining or leaving reopens the shared one from where every chat got to.
 */
export function createThreadFeed(
  open: Open,
  options?: {
    reopenDebounceMs?: number;
    maxQueueSize?: number;
  },
) {
  const reopenDebounceMs = options?.reopenDebounceMs ?? DEFAULT_REOPEN_DEBOUNCE_MS;
  const maxQueueSize = options?.maxQueueSize ?? DEFAULT_MAX_QUEUE_SIZE;
  const members = new Set<Member>();
  let current: AbortController | null = null;
  let reopenTimer: ReturnType<typeof setTimeout> | null = null;

  function compactQueue(member: Member) {
    if (member.head === 0) return;
    member.queue = member.queue.slice(member.head);
    member.head = 0;
  }

  function dequeue(member: Member): ProductEvent | undefined {
    if (member.head >= member.queue.length) {
      if (member.queue.length > 0) {
        member.queue = [];
        member.head = 0;
      }
      return undefined;
    }
    const next = member.queue[member.head++];
    if (member.head >= 64 && member.head * 2 >= member.queue.length) {
      compactQueue(member);
    }
    return next;
  }

  function push(member: Member, event: ProductEvent) {
    member.heardAt = Date.now();
    const pending = member.queue.length - member.head;
    if (pending >= maxQueueSize) {
      // Drop the oldest queued event(s) in O(1) via head advancement to keep queue bounded.
      member.head += pending - maxQueueSize + 1;
      if (member.head >= 64 && member.head * 2 >= member.queue.length) {
        compactQueue(member);
      }
    }
    member.queue.push(event);
    member.wake?.();
  }

  function end(member: Member, error?: unknown) {
    members.delete(member);
    member.ended = true;
    member.error = error;
    member.wake?.();
  }

  function deliver(frame: ThreadFeedFrame) {
    for (const member of members) {
      if (frame.botId === member.botId) {
        if (!frame.event) {
          end(member);
          continue;
        }
        member.cursor = Math.max(member.cursor, frame.event.seq);
        push(member, frame.event);
      } else if (frame.botId === undefined || Date.now() - member.heardAt >= QUIET_MS) {
        push(member, heartbeat(member.botId));
      }
    }
  }

  async function run(attempt: AbortController) {
    const cursors = new Map<string, number>();
    for (const { botId, cursor } of members) {
      cursors.set(botId, Math.min(cursor, cursors.get(botId) ?? cursor));
    }
    let failure: unknown;
    try {
      const frames = await open(
        [...cursors].map(([botId, cursor]) => ({ botId, cursor })),
        attempt.signal,
      );
      for await (const frame of frames) {
        if (attempt.signal.aborted) break;
        deliver(frame);
      }
    } catch (error) {
      failure = error;
    }
    if (attempt.signal.aborted) return;
    // The stream itself ended: every chat reconnects, or stops, the way it would on its own.
    current = null;
    for (const member of members) end(member, failure);
  }

  /** Joins and leaves within the debounce window share a single reopening. */
  function reopen() {
    if (reopenTimer !== null) clearTimeout(reopenTimer);
    reopenTimer = setTimeout(() => {
      reopenTimer = null;
      current?.abort();
      current = members.size ? new AbortController() : null;
      if (current) void run(current);
    }, reopenDebounceMs);
  }

  return function subscribe(
    botId: string,
    cursor: number,
    signal: AbortSignal,
  ): Promise<AsyncIterable<ProductEvent>> {
    const member: Member = {
      botId,
      cursor,
      queue: [],
      head: 0,
      wake: null,
      ended: false,
      heardAt: Date.now(),
    };
    const leave = () => {
      if (members.delete(member)) reopen();
      member.ended = true;
      member.wake?.();
    };
    if (!signal.aborted) {
      members.add(member);
      signal.addEventListener("abort", leave, { once: true });
      reopen();
    } else {
      member.ended = true;
    }
    return Promise.resolve(
      (async function* () {
        try {
          while (true) {
            const next = dequeue(member);
            if (next) {
              yield next;
              continue;
            }
            if (member.ended) {
              if (member.error) throw member.error;
              return;
            }
            await new Promise<void>((resolve) => {
              member.wake = resolve;
            });
            member.wake = null;
          }
        } finally {
          signal.removeEventListener("abort", leave);
          leave();
        }
      })(),
    );
  };
}

const feeds = new WeakMap<object, ReturnType<typeof createThreadFeed>>();

/** The one shared feed of a Space's client. */
export function threadFeed(rpc: ReturnType<typeof createSpaceRpc>) {
  let feed = feeds.get(rpc);
  if (!feed) {
    feed = createThreadFeed((bots, signal) => rpc.threads.subscribeMany({ bots }, { signal }));
    feeds.set(rpc, feed);
  }
  return feed;
}
