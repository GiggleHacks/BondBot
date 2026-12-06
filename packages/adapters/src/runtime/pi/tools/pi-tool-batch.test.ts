import { describe, expect, it } from "vitest";
import { executePartialParallelBatch, partitionToolBatch } from "./pi-tool-batch.js";

describe("partial-parallel tool batch execution", () => {
  const sequential = new Set(["remember", "browser_act", "schedule_create"]);

  it("partitions mixed batches into parallel-safe segments and ordered sequential calls", () => {
    const segments = partitionToolBatch(
      [
        { id: "1", name: "web_search", arguments: {} },
        { id: "2", name: "web_fetch", arguments: {} },
        { id: "3", name: "remember", arguments: {} },
        { id: "4", name: "read_file", arguments: {} },
        { id: "5", name: "list_files", arguments: {} },
      ],
      (name) => sequential.has(name),
    );
    expect(segments.map((s) => (s.mode === "parallel" ? s.calls.map((c) => c.id) : s.call.id))).toEqual([
      ["1", "2"],
      "3",
      ["4", "5"],
    ]);
  });

  it("runs parallel-safe calls concurrently while keeping sequential calls ordered", async () => {
    const active = new Set<string>();
    let maxParallel = 0;
    const order: string[] = [];

    const results = await executePartialParallelBatch(
      [
        { id: "p1", name: "web_search", arguments: {} },
        { id: "p2", name: "web_fetch", arguments: {} },
        { id: "s1", name: "remember", arguments: {} },
        { id: "p3", name: "read_file", arguments: {} },
      ],
      (name) => sequential.has(name),
      async (call) => {
        active.add(call.id);
        maxParallel = Math.max(maxParallel, active.size);
        order.push(`start:${call.id}`);
        await new Promise((resolve) => setTimeout(resolve, call.id === "p1" ? 20 : 5));
        order.push(`end:${call.id}`);
        active.delete(call.id);
        return call.id;
      },
    );

    expect(results).toEqual(["p1", "p2", "s1", "p3"]);
    expect(maxParallel).toBe(2);
    // Sequential call starts only after both earlier parallel calls finished.
    expect(order.indexOf("start:s1")).toBeGreaterThan(order.indexOf("end:p1"));
    expect(order.indexOf("start:s1")).toBeGreaterThan(order.indexOf("end:p2"));
    // Trailing call starts only after sequential call finished.
    expect(order.indexOf("start:p3")).toBeGreaterThan(order.indexOf("end:s1"));
  });
});
