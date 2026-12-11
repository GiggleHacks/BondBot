import { describe, expect, it } from "vitest";
import { parseMacMemoryUsed } from "./macos-memory.js";

const snapshot = (
  pageSize: number,
) => `Mach Virtual Memory Statistics: (page size of ${pageSize} bytes)
Pages free:                               100.
Pages wired down:                         900.
Pages purgeable:                          200.
File-backed pages:                       8000.
Anonymous pages:                         1200.
Pages stored in compressor:               800.
Pages occupied by compressor:              100.
`;

describe("parseMacMemoryUsed", () => {
  it.each([4096, 16384])("excludes reclaimable cache with %i-byte pages", (pageSize) => {
    expect(parseMacMemoryUsed(snapshot(pageSize))).toBe(2000 * pageSize);
  });

  it("rejects an incomplete snapshot rather than treating missing counters as zero", () => {
    expect(parseMacMemoryUsed(snapshot(16384).replace(/Pages purgeable:.*\n/, ""))).toBeNull();
  });
});
