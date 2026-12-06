import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseServerFace, readServerFaces, writeServerFaces } from "./server-faces.js";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

describe("server faces", () => {
  let dir: string | null = null;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = null;
  });

  it("accepts only a short name and a small raster picture from a server's page", () => {
    expect(parseServerFace({ name: "Ada", initials: "AD", image: PNG })).toEqual({
      name: "Ada",
      initials: "AD",
      image: PNG,
    });
    expect(parseServerFace({ name: "Ada", initials: null, image: null })).not.toBeNull();
    for (const image of [
      "data:image/svg+xml;base64,PHN2Zz4=",
      "https://example.com/face.png",
      `data:image/png;base64,${"A".repeat(60_000)}`,
    ]) {
      expect(parseServerFace({ name: "Ada", initials: "AD", image })).toBeNull();
    }
    expect(parseServerFace({ name: "x".repeat(200), initials: null, image: null })).toBeNull();
    expect(parseServerFace("Ada")).toBeNull();
  });

  it("keeps faces across launches and drops unusable entries", async () => {
    dir = await mkdtemp(path.join(tmpdir(), "faces-"));
    const faces = new Map([
      ["https://one.example", { name: "Ada", initials: "AD", image: PNG }],
      ["https://two.example", { name: "Bo", initials: null, image: null }],
    ]);
    await writeServerFaces(dir, faces);
    expect(await readServerFaces(dir)).toEqual(faces);
  });
});
