import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readdir, readFile, rm, stat, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ArtifactStore } from "@rakazo/adapter-kit";
import { createAdapterContext } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import {
  ARTIFACT_NAME_MAX_LENGTH,
  attachmentSizeLabel,
  UPLOAD_CHUNK_BYTES,
} from "@rakazo/contracts";
import {
  attachmentStoredName,
  ClientError,
  inferAttachmentMimeType,
  validateAttachmentMimeType,
} from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { findReplayedArtifact, privateMemberFor, recordOwnedArtifact } from "./artifacts.js";

/** Unfinished uploads are dropped after this long without a new piece. */
const STALE_UPLOAD_MS = 24 * 60 * 60_000;
const UPLOAD_ID = /^[0-9a-f]{32}$/;

export type LargeUploadDeps = {
  prisma: PrismaClient;
  artifacts: ArtifactStore;
  dataDir: string;
  maxBytes: number;
  minFreeBytes: number;
  /** Free space where uploads are stored; the real disk unless a test says otherwise. */
  freeBytes?: () => Promise<number>;
};

type UploadMeta = {
  spaceId: string;
  userId: string;
  botId: string;
  groupId?: string;
  name: string;
  mimeType: string;
  size: number;
  clientNonce: string;
};

export type LargeUploadStart =
  | { artifactId: string }
  | { uploadId: string; offset: number; chunkSize: number };

/** A piece that does not start where the server's copy ends. */
export class UploadOffsetError extends ClientError {
  constructor(readonly offset: number) {
    super("CONFLICT", "The upload is out of step. Resume from the server's position.");
    this.name = "UploadOffsetError";
  }
}

const busy = new Map<string, Promise<unknown>>();

/** Runs work for one key at a time within this process. */
async function exclusive<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = busy.get(key) ?? Promise.resolve();
  const next = previous.then(work, work);
  busy.set(key, next);
  try {
    return await next;
  } finally {
    if (busy.get(key) === next) busy.delete(key);
  }
}

const uploadsDir = (deps: LargeUploadDeps) => path.join(deps.dataDir, "uploads");
const metaFile = (deps: LargeUploadDeps, id: string) => path.join(uploadsDir(deps), `${id}.json`);
const partFile = (deps: LargeUploadDeps, id: string) => path.join(uploadsDir(deps), `${id}.part`);

async function discard(deps: LargeUploadDeps, id: string) {
  await rm(metaFile(deps, id), { force: true });
  await rm(partFile(deps, id), { force: true });
}

async function readMeta(deps: LargeUploadDeps, id: string): Promise<UploadMeta | undefined> {
  try {
    return JSON.parse(await readFile(metaFile(deps, id), "utf8")) as UploadMeta;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError)
      return undefined;
    throw error;
  }
}

async function partInfo(deps: LargeUploadDeps, id: string) {
  try {
    return await stat(partFile(deps, id));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** The upload this member started, or not found: another member's upload looks the same. */
async function ownedUpload(deps: LargeUploadDeps, actor: Actor, id: string) {
  const meta = UPLOAD_ID.test(id) ? await readMeta(deps, id) : undefined;
  if (!meta || meta.spaceId !== actor.spaceId || meta.userId !== actor.userId)
    throw new ClientError("NOT_FOUND", "Upload not found");
  return meta;
}

/**
 * Space still to be taken by other unfinished uploads, dropping abandoned ones. A file takes
 * twice its size once it lands: the stored copy and the copy on the bot's computer.
 */
async function reservedBytes(deps: LargeUploadDeps, except: string): Promise<number> {
  let reserved = 0;
  for (const entry of await readdir(uploadsDir(deps))) {
    const id = entry.endsWith(".json") ? entry.slice(0, -".json".length) : "";
    if (!UPLOAD_ID.test(id) || id === except) continue;
    const meta = await readMeta(deps, id);
    const info = await partInfo(deps, id);
    if (!meta || !info || Date.now() - info.mtimeMs > STALE_UPLOAD_MS) {
      // Lock order is always "start" -> uploadId so we never delete an upload mid-append or seal.
      const stillActive = await exclusive(id, async () => {
        const currentMeta = await readMeta(deps, id);
        const currentInfo = await partInfo(deps, id);
        if (!currentMeta || !currentInfo || Date.now() - currentInfo.mtimeMs > STALE_UPLOAD_MS) {
          await discard(deps, id);
          return null;
        }
        return currentMeta.size * 2 - currentInfo.size;
      });
      if (stillActive !== null) reserved += stillActive;
      continue;
    }
    reserved += meta.size * 2 - info.size;
  }
  return reserved;
}

/**
 * Drops uploads nobody came back to. Without it they wait for someone to start another upload,
 * and a staging file whose details were already removed is never looked at.
 */
export function sweepLargeUploads(deps: LargeUploadDeps): Promise<void> {
  return exclusive("start", async () => {
    await mkdir(uploadsDir(deps), { recursive: true });
    await reservedBytes(deps, "");
    for (const entry of await readdir(uploadsDir(deps))) {
      const id = entry.endsWith(".part") ? entry.slice(0, -".part".length) : "";
      if (!UPLOAD_ID.test(id) || (await readMeta(deps, id))) continue;
      await exclusive(id, async () => {
        if (await readMeta(deps, id)) return;
        const info = await partInfo(deps, id);
        if (info && Date.now() - info.mtimeMs > STALE_UPLOAD_MS) {
          await rm(partFile(deps, id), { force: true });
        }
      });
    }
  });
}

/**
 * Free bytes, and the floor an upload must leave: the configured floor, but never more than a
 * tenth of the disk, so a small server can still take large files.
 */
async function diskSpace(deps: LargeUploadDeps): Promise<{ free: number; floor: number }> {
  if (deps.freeBytes) return { free: await deps.freeBytes(), floor: deps.minFreeBytes };
  const disk = await statfs(uploadsDir(deps));
  return {
    free: disk.bavail * disk.bsize,
    floor: Math.min(deps.minFreeBytes, (disk.blocks * disk.bsize) / 10),
  };
}

export async function startLargeUpload(
  deps: LargeUploadDeps,
  actor: Actor,
  input: {
    botId: string;
    groupId?: string;
    name: string;
    mimeType: string;
    size: number;
    clientNonce: string;
  },
): Promise<LargeUploadStart> {
  const replayed = await findReplayedArtifact(deps.prisma, actor, input, () =>
    privateMemberFor(deps.prisma, actor, input.botId),
  );
  if (replayed) return { artifactId: replayed.id };
  if (!input.name || !input.clientNonce || input.clientNonce.length > 200)
    throw new ClientError("BAD_REQUEST", "Upload details are missing");
  if (!Number.isSafeInteger(input.size) || input.size <= 0)
    throw new ClientError("BAD_REQUEST", "Attachment content is empty");
  if (input.size > deps.maxBytes)
    throw new ClientError(
      "BAD_REQUEST",
      `Attachment exceeds the ${attachmentSizeLabel(deps.maxBytes)} limit`,
    );
  const mimeType = inferAttachmentMimeType(input.name, input.mimeType) ?? input.mimeType;
  try {
    validateAttachmentMimeType(mimeType);
  } catch (error) {
    throw new ClientError("BAD_REQUEST", (error as Error).message);
  }
  const meta: UploadMeta = {
    spaceId: actor.spaceId,
    userId: actor.userId,
    botId: input.botId,
    ...(input.groupId ? { groupId: input.groupId } : {}),
    name: attachmentStoredName(input.name.slice(0, ARTIFACT_NAME_MAX_LENGTH), mimeType),
    mimeType,
    size: input.size,
    clientNonce: input.clientNonce,
  };
  // The same member, chat and nonce always name the same upload, so a retry resumes it.
  const uploadId = createHash("sha256")
    .update(
      JSON.stringify([
        actor.spaceId,
        actor.userId,
        input.groupId ?? input.botId,
        input.clientNonce,
      ]),
    )
    .digest("hex")
    .slice(0, 32);
  await mkdir(uploadsDir(deps), { recursive: true });
  // One at a time, so two uploads cannot both claim the same free space.
  return exclusive("start", async () => {
    const existing = await readMeta(deps, uploadId);
    const info = await partInfo(deps, uploadId);
    // An upload with nothing received yet is still one to resume: creating its files again here,
    // outside its own lock, could empty the file under a piece that is being written.
    const resumable = existing?.size === meta.size && info !== undefined;
    const offset = resumable ? info.size : 0;
    const reserved = await reservedBytes(deps, uploadId);
    const { free, floor } = await diskSpace(deps);
    if (free - reserved - (meta.size * 2 - offset) < floor)
      throw new ClientError("BAD_REQUEST", "Not enough free space on the server for this file.");
    if (!resumable) {
      const finalOffset = await exclusive(uploadId, async () => {
        const existingNow = await readMeta(deps, uploadId);
        const infoNow = await partInfo(deps, uploadId);
        if (existingNow?.size === meta.size && infoNow !== undefined) return infoNow.size;
        await writeFile(partFile(deps, uploadId), new Uint8Array(), { mode: 0o600 });
        await writeFile(metaFile(deps, uploadId), JSON.stringify(meta), { mode: 0o600 });
        return 0;
      });
      return { uploadId, offset: finalOffset, chunkSize: UPLOAD_CHUNK_BYTES };
    }
    return { uploadId, offset, chunkSize: UPLOAD_CHUNK_BYTES };
  });
}

export function appendLargeUpload(
  deps: LargeUploadDeps,
  actor: Actor,
  uploadId: string,
  offset: number,
  body: AsyncIterable<Uint8Array>,
): Promise<{ offset: number }> {
  return exclusive(uploadId, async () => {
    const meta = await ownedUpload(deps, actor, uploadId);
    let handle: Awaited<ReturnType<typeof open>>;
    try {
      handle = await open(partFile(deps, uploadId), "r+");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        await discard(deps, uploadId);
        throw new ClientError("NOT_FOUND", "Upload not found");
      }
      throw error;
    }
    try {
      const received = (await handle.stat()).size;
      if (offset !== received) throw new UploadOffsetError(received);
      let at = offset;
      for await (const chunk of body) {
        if (
          at + chunk.byteLength > meta.size ||
          at + chunk.byteLength - offset > UPLOAD_CHUNK_BYTES
        ) {
          await handle.truncate(offset);
          throw new ClientError("BAD_REQUEST", "The upload sent more than it said it would");
        }
        for (let done = 0; done < chunk.byteLength; ) {
          const { bytesWritten } = await handle.write(chunk, done, chunk.byteLength - done, at);
          if (bytesWritten <= 0) throw new Error("Upload write made no progress");
          done += bytesWritten;
          at += bytesWritten;
        }
      }
      return { offset: at };
    } finally {
      await handle.close();
    }
  });
}

/** Uploads being sealed. A second request for one joins it instead of failing once it is gone. */
const completing = new Map<string, Promise<{ artifactId: string }>>();

export function completeLargeUpload(
  deps: LargeUploadDeps,
  actor: Actor,
  uploadId: string,
): Promise<{ artifactId: string }> {
  const key = JSON.stringify([actor.spaceId, actor.userId, uploadId]);
  const running = completing.get(key);
  if (running) return running;
  const work = sealLargeUpload(deps, actor, uploadId).finally(() => completing.delete(key));
  completing.set(key, work);
  return work;
}

function sealLargeUpload(
  deps: LargeUploadDeps,
  actor: Actor,
  uploadId: string,
): Promise<{ artifactId: string }> {
  return exclusive(uploadId, async () => {
    const meta = await ownedUpload(deps, actor, uploadId);
    if ((await partInfo(deps, uploadId))?.size !== meta.size)
      throw new ClientError("BAD_REQUEST", "The upload is incomplete");
    const replayed = await findReplayedArtifact(deps.prisma, actor, meta, () =>
      privateMemberFor(deps.prisma, actor, meta.botId),
    );
    if (replayed) {
      await discard(deps, uploadId);
      return { artifactId: replayed.id };
    }
    if (!deps.artifacts.putStream) throw new Error("This artifact store cannot stream");
    const hash = createHash("sha256");
    async function* hashed() {
      const source = createReadStream(partFile(deps, uploadId), { highWaterMark: 1024 * 1024 });
      for await (const chunk of source) {
        hash.update(chunk as Buffer);
        yield chunk as Buffer;
      }
    }
    const stored = await deps.artifacts.putStream(
      { name: meta.name, mimeType: meta.mimeType, bytes: hashed() },
      createAdapterContext(actor, meta.botId, `artifact-create:${meta.botId}`),
    );
    const artifact = await recordOwnedArtifact(deps, actor, {
      botId: meta.botId,
      groupId: meta.groupId,
      name: meta.name,
      mimeType: meta.mimeType,
      clientNonce: meta.clientNonce,
      size: meta.size,
      hash: hash.digest("hex"),
      storageKey: stored.id,
    });
    await discard(deps, uploadId);
    return { artifactId: artifact.id };
  });
}

export function cancelLargeUpload(deps: LargeUploadDeps, actor: Actor, uploadId: string) {
  return exclusive(uploadId, async () => {
    await ownedUpload(deps, actor, uploadId);
    await discard(deps, uploadId);
  });
}
