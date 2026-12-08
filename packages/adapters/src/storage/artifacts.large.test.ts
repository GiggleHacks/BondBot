import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SpaceKeyRecord, SpaceKeyStore } from "@rakazo/db";
import { ContentKeyRing, LocalKeyProvider } from "@rakazo/db";
import { afterEach, describe, expect, it } from "vitest";
import { ArtifactTooLargeError, LocalArtifactStore } from "./artifacts.js";

const dirs: string[] = [];
const context = { spaceId: "space-1", signal: new AbortController().signal } as never;

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function memoryKeys() {
  const rows: SpaceKeyRecord[] = [];
  const store: SpaceKeyStore = {
    forSpace: async (spaceId) => rows.filter((row) => row.spaceId === spaceId),
    byId: async (id) => rows.find((row) => row.id === id),
    insert: async (record) => {
      rows.push(record);
      return record;
    },
    rowContext: async () => undefined,
    sampleByMasterKey: async () => [],
  };
  const provider = new LocalKeyProvider([{ id: "a", key: randomBytes(32) }]);
  return Object.assign(new ContentKeyRing(provider, store), {
    withWrites: (encryptWrites: boolean) => new ContentKeyRing(provider, store, { encryptWrites }),
  });
}

async function root() {
  const dir = await mkdtemp(path.join(tmpdir(), "rakazo-large-"));
  dirs.push(dir);
  return dir;
}

async function* pieces(bytes: Buffer, size: number) {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}

async function collect(source: AsyncIterable<Uint8Array>) {
  const parts: Uint8Array[] = [];
  for await (const part of source) parts.push(part);
  return Buffer.concat(parts);
}

describe("LocalArtifactStore streaming", () => {
  it.each([
    ["plaintext", undefined],
    ["sealed", memoryKeys],
  ])("round trips a %s file through putStream and getStream", async (_name, keys) => {
    const dir = await root();
    const store = new LocalArtifactStore(dir, keys?.());
    const bytes = randomBytes(300_000);

    const { id } = await store.putStream(
      { name: "clip.mp4", mimeType: "video/mp4", bytes: pieces(bytes, 70_000) },
      context,
    );

    expect((await collect(store.getStream(id, context))).equals(bytes)).toBe(true);
    const onDisk = await readFile(path.join(dir, "artifacts", "space-1", id));
    expect(onDisk.equals(bytes)).toBe(!keys);
  });

  it("refuses to read a file over the memory cap whole", async () => {
    const store = new LocalArtifactStore(await root(), undefined, 1000);
    const { id } = await store.putStream(
      { name: "clip.mp4", mimeType: "video/mp4", bytes: pieces(randomBytes(5000), 1000) },
      context,
    );

    await expect(store.get(id, context)).rejects.toBeInstanceOf(ArtifactTooLargeError);
  });

  it("leaves no file behind when the source fails", async () => {
    const dir = await root();
    const store = new LocalArtifactStore(dir);
    async function* broken() {
      yield randomBytes(10);
      throw new Error("gone");
    }

    await expect(
      store.putStream({ name: "a.mp4", mimeType: "video/mp4", bytes: broken() }, context),
    ).rejects.toThrow("gone");
    expect(await readdir(path.join(dir, "artifacts", "space-1"))).toEqual([]);
  });
});
