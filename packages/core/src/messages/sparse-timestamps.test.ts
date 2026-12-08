import { afterEach, describe, expect, it } from "vitest";
import {
  formatStampTime,
  replyStamp,
  SPARSE_STAMP_CALL_THRESHOLD_MS,
  toolActivityStamp,
  toolActivityTimes,
  toolCallStamp,
} from "./sparse-timestamps.js";

const START = Date.parse("2026-12-07T18:00:00.000Z");
const iso = (offsetMs: number) => new Date(START + offsetMs).toISOString();
const originalTz = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTz;
});

describe("toolActivityStamp", () => {
  it("shows the start while running and the end once terminal", () => {
    const timing = { startedAt: iso(0), finishedAt: iso(5_000) };
    expect(toolActivityStamp({ status: "running", startedAt: iso(0) })).toEqual({
      at: iso(0),
      kind: "started",
    });
    expect(toolActivityStamp({ status: "succeeded", ...timing })).toEqual({
      at: iso(5_000),
      kind: "finished",
    });
    expect(toolActivityStamp({ status: "failed", ...timing })).toEqual({
      at: iso(5_000),
      kind: "finished",
    });
    expect(toolActivityStamp({ status: "stopped", ...timing })).toEqual({
      at: iso(5_000),
      kind: "stopped",
    });
  });
  it("omits the stamp on legacy records instead of guessing from another time", () => {
    expect(toolActivityStamp({ status: "running" })).toBeNull();
    expect(toolActivityStamp({ status: "succeeded", startedAt: iso(0) })).toBeNull();
    expect(
      toolActivityStamp({ status: "stopped", startedAt: iso(0), finishedAt: null }),
    ).toBeNull();
    expect(toolActivityStamp({ status: "failed", finishedAt: "not a date" })).toBeNull();
  });
});

describe("toolCallStamp", () => {
  it("stamps at exactly the threshold and not a millisecond under", () => {
    expect(toolCallStamp({ startedAt: iso(0), finishedAt: iso(179_999) })).toBeNull();
    expect(toolCallStamp({ startedAt: iso(0), finishedAt: iso(180_000) })).toBe(iso(180_000));
  });
  it("judges each call of a repeat group by its own duration, never the total", () => {
    const calls = [
      ...Array.from({ length: 7 }, (_, index) => ({
        startedAt: iso(index * 60_000),
        finishedAt: iso(index * 60_000 + 59_000),
      })),
    ];
    expect(calls.map((call) => toolCallStamp(call))).toEqual(Array(7).fill(null));
    const mixed = [calls[0]!, { startedAt: iso(60_000), finishedAt: iso(60_000 + 188_000) }];
    expect(mixed.map((call) => toolCallStamp(call))).toEqual([null, iso(248_000)]);
  });
  it("shows a running call's start once it crosses the threshold", () => {
    const running = { startedAt: iso(0) };
    expect(toolCallStamp(running, START + SPARSE_STAMP_CALL_THRESHOLD_MS - 1)).toBeNull();
    expect(toolCallStamp(running, START + SPARSE_STAMP_CALL_THRESHOLD_MS)).toBe(iso(0));
    expect(toolCallStamp({ ...running, finishedAt: null }, START + 600_000)).toBe(iso(0));
  });
  it("has no stamp without the call's own start", () => {
    expect(toolCallStamp({ finishedAt: iso(600_000) })).toBeNull();
    expect(toolCallStamp({}, START + 600_000)).toBeNull();
  });
});

describe("replyStamp", () => {
  it("shows the reply when its minute differs from the tools' finish", () => {
    const reply = { publishedAt: "2026-12-07T18:01:05.000Z" };
    expect(replyStamp(reply, { toolFinishedAt: "2026-12-07T18:00:59.000Z" })).toBe(
      reply.publishedAt,
    );
    expect(replyStamp(reply, { toolFinishedAt: "2026-12-07T18:01:00.000Z" })).toBeNull();
  });
  it("uses the tool finish as the anchor even after a long gap from the previous item", () => {
    expect(
      replyStamp(
        { publishedAt: iso(30_000) },
        { toolFinishedAt: iso(1_000), previousItemAt: iso(-3_600_000) },
      ),
    ).toBeNull();
  });
  it("shows a tools-free reply from three minutes after the previous item", () => {
    expect(replyStamp({ publishedAt: iso(179_999) }, { previousItemAt: iso(0) })).toBeNull();
    expect(replyStamp({ publishedAt: iso(180_000) }, { previousItemAt: iso(0) })).toBe(
      iso(180_000),
    );
  });
  it("has nothing to show without the reply's own time or a reference", () => {
    expect(replyStamp({}, { toolFinishedAt: iso(0) })).toBeNull();
    expect(replyStamp({ publishedAt: null }, { previousItemAt: iso(0) })).toBeNull();
    expect(replyStamp({ publishedAt: iso(600_000) }, {})).toBeNull();
  });
  it("compares minutes in the viewer's zone, including half and quarter hour offsets", () => {
    for (const zone of ["America/Chicago", "Asia/Kolkata", "Australia/Eucla", "UTC"]) {
      process.env.TZ = zone;
      expect(
        replyStamp(
          { publishedAt: "2026-12-07T18:00:59.999Z" },
          { toolFinishedAt: "2026-12-07T18:00:00.000Z" },
        ),
      ).toBeNull();
      expect(
        replyStamp(
          { publishedAt: "2026-12-07T18:01:00.000Z" },
          { toolFinishedAt: "2026-12-07T18:00:59.999Z" },
        ),
      ).toBe("2026-12-07T18:01:00.000Z");
    }
  });
  it("treats the same clock minute on different days as different across midnight", () => {
    process.env.TZ = "America/Chicago";
    expect(
      replyStamp(
        { publishedAt: "2026-12-08T06:00:30.000Z" },
        { toolFinishedAt: "2026-12-08T05:59:50.000Z" },
      ),
    ).toBe("2026-12-08T06:00:30.000Z");
  });
});

describe("formatStampTime", () => {
  const at = "2026-12-08T05:59:00.000Z";
  it("formats a short local time in the locale's hour cycle", () => {
    expect(formatStampTime(at, "en-US", "America/Chicago")).toBe("11:59 PM");
    expect(formatStampTime(at, "en-GB", "America/Chicago")).toBe("23:59");
    expect(formatStampTime(at, "de-DE", "Europe/Berlin")).toBe("6:59");
  });
  it("shows the viewer's zone across midnight", () => {
    expect(formatStampTime(at, "en-US", "Asia/Kolkata")).toBe("11:29 AM");
    expect(formatStampTime("2026-12-08T06:00:00.000Z", "en-US", "America/Chicago")).toBe(
      "12:00 AM",
    );
  });
  it("returns nothing for an unreadable time", () => {
    expect(formatStampTime("nope", "en-US")).toBe("");
  });
});

describe("toolActivityTimes", () => {
  it("spans the first call's start to the latest call's end", () => {
    expect(
      toolActivityTimes([
        { callTimes: [{ startedAt: iso(0), finishedAt: iso(5_000) }] },
        {
          callTimes: [
            { startedAt: iso(1_000), finishedAt: iso(9_000) },
            { startedAt: iso(2_000), finishedAt: iso(4_000) },
          ],
        },
      ]),
    ).toEqual({ startedAt: iso(0), finishedAt: iso(9_000) });
  });
  it("has no end while any call is unfinished or unrecorded", () => {
    expect(
      toolActivityTimes([
        { callTimes: [{ startedAt: iso(0), finishedAt: iso(5_000) }, { startedAt: iso(6_000) }] },
      ]),
    ).toEqual({ startedAt: iso(0), finishedAt: null });
    expect(
      toolActivityTimes([{ callTimes: [{ startedAt: iso(0), finishedAt: iso(1) }] }, {}]),
    ).toEqual({ startedAt: iso(0), finishedAt: null });
    expect(toolActivityTimes([{}])).toEqual({ startedAt: null, finishedAt: null });
  });
});
