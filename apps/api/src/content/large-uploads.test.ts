import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { LocalArtifactStore } from "@rakazo/adapters";
import { UPLOAD_CHUNK_BYTES } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { afterEach, describe, expect, it } from "vitest";
import type { LargeUploadDeps } from "./large-uploads.js";
import {
  appendLargeUpload,
  completeLargeUpload,
  startLargeUpload,
  sweepLargeUploads,
  UploadOffsetError,
} from "./large-uploads.js";

const dirs: string[] = [];
const actor = { userId: "user-1", spaceId: "space-1" } as never;
const other = { userId: "user-2", spaceId: "space-1" } as never;

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

type Row = Record<string, unknown> & { id: string };

async function setup(options: Partial<LargeUploadDeps> = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), "rakazo-upload-"));
  dirs.push(dataDir);
  const rows: Row[] = [];
  const artifact = {
    findFirst: async ({ where }: { where: { clientNonce?: string } }) =>
      where.clientNonce
        ? (rows.find((row) => row.clientNonce === where.clientNonce) ?? null)
        : null,
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        ...data,
        groupId: data.groupId ?? null,
        id: `artifact-${rows.length + 1}`,
        createdAt: new Date(),
      };
      rows.push(row);
      return row;
    },
  };
  const bot = {
    findFirst: async () => ({ conversationMode: "shared" }),
  };
  const prisma = {
    artifact,
    bot,
    $transaction: async (work: (tx: unknown) => unknown) =>
      work({ artifact, bot, $queryRaw: async () => [] }),
  } as unknown as PrismaClient;
  const artifacts = new LocalArtifactStore(dataDir);
  const deps: LargeUploadDeps = {
    prisma,
    artifacts,
    dataDir,
    maxBytes: 1_000_000,
    minFreeBytes: 0,
    freeBytes: async () => 10_000_000,
    ...options,
  };
  return { deps, rows, artifacts, dataDir };
}

const file = (size: number, clientNonce = "nonce-1") => ({
  botId: "bot-1",
  name: "clip.mp4",
  mimeType: "video/mp4",
  size,
  clientNonce,
});

async function* once(bytes: Uint8Array) {
  yield bytes;
}

async function started(deps: LargeUploadDeps, size: number) {
  const reply = await startLargeUpload(deps, actor, file(size));
  if (!("uploadId" in reply)) throw new Error("expected a new upload");
  return reply;
}

describe("large uploads", () => {
  it("stores the pieces as one file and leaves no staging files", async () => {
    const { deps, rows, artifacts, dataDir } = await setup();
    const bytes = randomBytes(5000);
    const { uploadId, offset, chunkSize } = await started(deps, bytes.length);
    expect({ offset, chunkSize }).toEqual({ offset: 0, chunkSize: UPLOAD_CHUNK_BYTES });

    await appendLargeUpload(deps, actor, uploadId, 0, once(bytes.subarray(0, 3000)));
    await appendLargeUpload(deps, actor, uploadId, 3000, once(bytes.subarray(3000)));
    const { artifactId } = await completeLargeUpload(deps, actor, uploadId);

    expect(rows[0]).toMatchObject({
      id: artifactId,
      size: bytes.length,
      hash: createHash("sha256").update(bytes).digest("hex"),
      mimeType: "video/mp4",
    });
    const stored = await artifacts.get(String(rows[0]!.storageKey), {
      spaceId: "space-1",
    } as never);
    expect(Buffer.from(stored).equals(bytes)).toBe(true);
    expect(await readdir(path.join(dataDir, "uploads"))).toEqual([]);
  });

  it("resumes from what arrived and corrects a piece sent at the wrong place", async () => {
    const { deps } = await setup();
    const { uploadId } = await started(deps, 100);
    await appendLargeUpload(deps, actor, uploadId, 0, once(randomBytes(40)));

    expect(await startLargeUpload(deps, actor, file(100))).toMatchObject({ uploadId, offset: 40 });
    const retry = appendLargeUpload(deps, actor, uploadId, 0, once(randomBytes(40)));
    await expect(retry).rejects.toMatchObject({ offset: 40 });
    await expect(retry).rejects.toBeInstanceOf(UploadOffsetError);
  });

  it("refuses more bytes than declared, and finishing with fewer", async () => {
    const { deps } = await setup();
    const { uploadId } = await started(deps, 100);

    await expect(
      appendLargeUpload(deps, actor, uploadId, 0, once(randomBytes(101))),
    ).rejects.toThrow("more than it said");
    await expect(completeLargeUpload(deps, actor, uploadId)).rejects.toThrow("incomplete");
  });

  it("hides one member's upload from another", async () => {
    const { deps } = await setup();
    const { uploadId } = await started(deps, 100);

    await expect(
      appendLargeUpload(deps, other, uploadId, 0, once(randomBytes(10))),
    ).rejects.toThrow("Upload not found");
  });

  it("answers a repeated start after success with the same file", async () => {
    const { deps, rows } = await setup();
    const { uploadId } = await started(deps, 10);
    await appendLargeUpload(deps, actor, uploadId, 0, once(randomBytes(10)));
    const { artifactId } = await completeLargeUpload(deps, actor, uploadId);

    expect(await startLargeUpload(deps, actor, file(10))).toEqual({ artifactId });
    expect(rows).toHaveLength(1);
  });

  it("answers a finish repeated while the first is still storing the file", async () => {
    const { deps, rows } = await setup();
    const { uploadId } = await started(deps, 10);
    await appendLargeUpload(deps, actor, uploadId, 0, once(randomBytes(10)));

    const [first, again] = await Promise.all([
      completeLargeUpload(deps, actor, uploadId),
      completeLargeUpload(deps, actor, uploadId),
    ]);
    expect(again).toEqual(first);
    expect(rows).toHaveLength(1);
  });

  it("keeps a piece that lands while the same upload is started again", async () => {
    const { deps } = await setup();
    const { uploadId } = await started(deps, 100);
    const restart = startLargeUpload(deps, actor, file(100));
    await appendLargeUpload(deps, actor, uploadId, 0, once(randomBytes(40)));
    await restart;

    expect(await startLargeUpload(deps, actor, file(100))).toMatchObject({ offset: 40 });
  });

  it("drops an upload nobody came back to for a day", async () => {
    const { deps, dataDir } = await setup();
    const { uploadId } = await started(deps, 100);
    const dayAgo = new Date(Date.now() - 25 * 60 * 60_000);
    await utimes(path.join(dataDir, "uploads", `${uploadId}.part`), dayAgo, dayAgo);

    await sweepLargeUploads(deps);
    expect(await readdir(path.join(dataDir, "uploads"))).toEqual([]);
  });

  it("counts both copies, and other unfinished uploads, against the free space", async () => {
    const { deps } = await setup({ minFreeBytes: 1000, freeBytes: async () => 5000 });

    await expect(startLargeUpload(deps, actor, file(2001, "a"))).rejects.toThrow("free space");
    await startLargeUpload(deps, actor, file(1500, "b"));
    await expect(startLargeUpload(deps, actor, file(501, "c"))).rejects.toThrow("free space");
    await startLargeUpload(deps, actor, file(500, "d"));
  });

  it("refuses a file over the limit or of a type chat does not take", async () => {
    const { deps } = await setup({ maxBytes: 100 });

    await expect(startLargeUpload(deps, actor, file(101))).rejects.toThrow("limit");
    await expect(
      startLargeUpload(deps, actor, { ...file(10), name: "a.exe", mimeType: "application/x-exe" }),
    ).rejects.toThrow("Unsupported attachment type");
  });
});
