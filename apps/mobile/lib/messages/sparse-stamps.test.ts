import { describe, expect, it } from "vitest";
import { messageExactTime } from "./sparse-stamps";

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 7, 18, minutes)).toISOString();

describe("messageExactTime", () => {
  it("gives touch users the exact publish time", () => {
    const exact = messageExactTime({ createdAt: at(46) }, "en-US");
    expect(exact?.text).toMatch(/\d{1,2}:46/);
    expect(exact?.full).toContain("2026");
  });
  it("omits an unreadable time", () => {
    expect(messageExactTime({ createdAt: "bad" }, "en-US")).toBeNull();
  });
});
