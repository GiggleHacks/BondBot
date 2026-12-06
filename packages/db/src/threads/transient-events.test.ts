import type { RealtimeFanout } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { followThreadEvents } from "./event-stream.js";
import { appendEvent } from "./events.js";

describe("ephemeral transient streaming events", () => {
  it("broadcasts thread.progress directly over realtime without DB writes or thread locks", async () => {
    const listeners = new Map<string, Set<(payload: string) => void>>();
    const realtime: RealtimeFanout = {
      describe: () => ({
        id: "test",
        contractVersion: "1",
        adapterVersion: "1",
        capabilities: { distributed: true, push: true },
      }),
      publish: async (topic, payload) => {
        for (const fn of listeners.get(topic) ?? []) fn(payload);
      },
      subscribe: async (topic, fn) => {
        const set = listeners.get(topic) ?? new Set();
        set.add(fn);
        listeners.set(topic, set);
        return async () => {
          set.delete(fn);
        };
      },
      close: async () => {},
    };
    const queryRaw = vi.fn();
    const findMany = vi.fn(async () => []);
    const prisma = {
      $queryRaw: queryRaw,
      event: { findMany },
    } as unknown as PrismaClient;

    const ac = new AbortController();
    const stream = followThreadEvents(prisma, "thread-1", 5, realtime, ac.signal, 5_000);
    const nextPromise = stream.next();
    await new Promise((r) => setTimeout(r, 10));

    const emitted = await appendEvent(
      prisma,
      {
        spaceId: "space-1",
        threadId: "thread-1",
        botId: "bot-1",
        runId: "run-1",
        type: "thread.progress",
        ephemeral: true,
        payload: { delta: "Hello ", streaming: true },
      },
      realtime,
    );

    expect(queryRaw).not.toHaveBeenCalled();
    expect(emitted.ephemeral).toBe(true);
    expect(emitted.seq).toBe(0);

    const received = await nextPromise;
    expect(received.done).toBe(false);
    expect(received.value).toMatchObject({
      type: "thread.progress",
      ephemeral: true,
      payload: { delta: "Hello ", streaming: true },
    });
    // Initial DB poll happened once; the ephemeral push triggered zero additional DB queries.
    expect(findMany).toHaveBeenCalledTimes(1);

    ac.abort();
    await stream.return?.(undefined);
  });
});
