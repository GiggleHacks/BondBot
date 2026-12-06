// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { createSquadPreset, deleteSquadPreset, readSquadPresets } from "./fleet-presets";

describe("fleet-presets", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("saves, updates by name, and deletes per-Space squad presets", () => {
    const first = createSquadPreset("space-a", {
      name: "Trading Squad",
      tileBotIds: ["b1", "b2", "b3", "b4"],
      gridMode: 4,
      layout: "screens",
    });
    expect(first).toHaveLength(1);
    expect(readSquadPresets("space-a")[0]?.name).toBe("Trading Squad");
    expect(readSquadPresets("space-b")).toEqual([]);

    const second = createSquadPreset("space-a", {
      name: "Fleet 16",
      tileBotIds: ["b1"],
      gridMode: 16,
      layout: "text",
    });
    expect(second).toHaveLength(2);
    expect(second[1]?.gridMode).toBe(16);

    const afterDelete = deleteSquadPreset("space-a", first[0]!.id);
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0]?.name).toBe("Fleet 16");
  });
});
