import type { MessageBlock } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { messageExactTime, visibleReplyStamp } from "./sparse-stamps";

const at = (minutes: number, seconds = 0) =>
  new Date(Date.UTC(2026, 11, 7, 18, minutes, seconds)).toISOString();

function reply(publishedAt: string | undefined, finishedAt?: string) {
  const blocks = [
    ...(finishedAt ? [{ kind: "steps", steps: [{ label: "Shell", count: 1 }], finishedAt }] : []),
    { kind: "text", text: "Done." },
  ] as MessageBlock[];
  return { role: "bot", createdAt: at(30), publishedAt, blocks };
}

describe("visibleReplyStamp", () => {
  it("shows a reply landing in a later minute than its tools", () => {
    expect(visibleReplyStamp(reply(at(46), at(45)), undefined, false)).toBe(at(46));
  });
  it("skips same-minute, legacy and user messages", () => {
    expect(visibleReplyStamp(reply(at(45, 40), at(45)), undefined, false)).toBeNull();
    expect(visibleReplyStamp(reply(undefined, at(45)), undefined, false)).toBeNull();
    expect(
      visibleReplyStamp({ ...reply(at(46), at(45)), role: "user" }, undefined, false),
    ).toBeNull();
  });
  it("shows a delayed plain reply unless the separator already shows the minute", () => {
    expect(visibleReplyStamp(reply(at(40)), at(30), false)).toBe(at(40));
    expect(visibleReplyStamp(reply(at(32, 59)), at(30), false)).toBeNull();
    expect(visibleReplyStamp(reply(at(30, 10)), at(5), true)).toBeNull();
  });
});

describe("messageExactTime", () => {
  it("gives touch users the exact publish time, falling back to creation", () => {
    const published = messageExactTime(reply(at(46)), "en-US");
    expect(published?.text).toMatch(/\d{1,2}:46/);
    expect(published?.full).toContain("2026");
    expect(messageExactTime(reply(undefined), "en-US")?.text).toMatch(/:30/);
  });
  it("omits an unreadable time", () => {
    expect(messageExactTime({ role: "bot", createdAt: "bad", blocks: [] }, "en-US")).toBeNull();
  });
});
