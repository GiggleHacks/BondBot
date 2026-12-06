import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import type {
  AdapterContext,
  ArtifactPut,
  ArtifactStore,
  ArtifactStreamPut,
  ObjectStorage,
} from "@rakazo/adapter-kit";
import { ATTACHMENT_IN_MEMORY_MAX_BYTES } from "@rakazo/contracts";
import { uploadSizeFromEnv } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  ContentDecryptionError,
  contentEncryptionOf,
  openArtifact,
  sealArtifact,
} from "@rakazo/db";
import {
  MEETING_TRANSCRIPT_STORAGE_PREFIX,
  meetingTranscriptText,
  readMeetingTurns,
} from "../meetings/meeting-transcript.js";
import type { ArtifactKeys } from "./artifacts.js";
import { ArtifactTooLargeError, LocalArtifactStore } from "./artifacts.js";
import { createObjectStorage } from "./create-object-storage.js";

const OBJECT_ID = /^object:([0-9a-f-]{36})$/;

/** Object contents are always sealed, even when plaintext database writes are enabled. */
export class ObjectArtifactStore implements ArtifactStore {
  constructor(
    private readonly storage: ObjectStorage,
    private readonly keys: ArtifactKeys,
    private readonly maxReadBytes = ATTACHMENT_IN_MEMORY_MAX_BYTES,
  ) {}

  describe() {
    return {
      id: "object-artifacts",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { stream: true },
    };
  }

  private key(id: string, spaceId: string) {
    const match = OBJECT_ID.exec(id);
    if (!match || !spaceId || spaceId.includes("/") || spaceId.includes("\\"))
      throw new Error("Invalid artifact storage key");
    return `artifacts/${spaceId}/${match[1]}`;
  }

  async put(artifact: ArtifactPut, context: AdapterContext) {
    context.signal.throwIfAborted();
    const id = `object:${randomUUID()}`;
    const key = await this.keys.current(context.spaceId);
    await this.storage.put(
      this.key(id, context.spaceId),
      sealArtifact(key, id, Readable.from([artifact.bytes])),
    );
    return { id, hash: String(artifact.bytes.byteLength) };
  }

  async putStream(artifact: ArtifactStreamPut, context: AdapterContext) {
    context.signal.throwIfAborted();
    const id = `object:${randomUUID()}`;
    const key = await this.keys.current(context.spaceId);
    await this.storage.put(this.key(id, context.spaceId), sealArtifact(key, id, artifact.content));
    return { id };
  }

  getStream(id: string, context: AdapterContext) {
    context.signal.throwIfAborted();
    return openArtifact(
      async (keyId) => {
        const key = await this.keys.byId(keyId);
        if (key.spaceId !== context.spaceId)
          throw new ContentDecryptionError("Encrypted artifact belongs to another space");
        return key;
      },
      id,
      this.storage.get(this.key(id, context.spaceId)),
    );
  }

  async get(id: string, context: AdapterContext) {
    const limit = this.maxReadBytes;
    let size = 0;
    async function* bounded(source: AsyncIterable<Uint8Array>) {
      for await (const chunk of source) {
        size += chunk.byteLength;
        if (size > limit) throw new ArtifactTooLargeError();
        yield chunk;
      }
    }
    const bytes = await buffer(bounded(this.getStream(id, context)));
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  async remove(id: string, context: AdapterContext) {
    await this.storage.delete([this.key(id, context.spaceId)]);
  }
}

/** Explicit storage keys preserve access to pre-existing local files during migration. */
export class DeploymentArtifactStore implements ArtifactStore {
  constructor(
    private readonly local: ArtifactStore,
    private readonly object?: ArtifactStore,
    private readonly prisma?: Pick<PrismaClient, "meetingSession">,
  ) {}
  describe() {
    return (this.object ?? this.local).describe();
  }
  put(artifact: ArtifactPut, context: AdapterContext) {
    return (this.object ?? this.local).put(artifact, context);
  }
  private forId(id: string): ArtifactStore {
    if (!id.startsWith("object:")) return this.local;
    if (!this.object) throw new Error("This artifact requires the configured object storage");
    return this.object;
  }
  putStream(artifact: ArtifactStreamPut, context: AdapterContext) {
    const store = this.object ?? this.local;
    if (!store.putStream) throw new Error("This artifact store cannot stream");
    return store.putStream(artifact, context);
  }
  async *getStream(id: string, context: AdapterContext): AsyncGenerator<Uint8Array> {
    // A meeting transcript is rendered from the database, so it is already whole.
    if (id.startsWith(MEETING_TRANSCRIPT_STORAGE_PREFIX)) {
      yield await this.get(id, context);
      return;
    }
    const store = this.forId(id);
    if (!store.getStream) throw new Error("This artifact store cannot stream");
    yield* store.getStream(id, context);
  }
  async get(id: string, context: AdapterContext) {
    if (id.startsWith(MEETING_TRANSCRIPT_STORAGE_PREFIX)) {
      context.signal.throwIfAborted();
      const meeting = await this.prisma?.meetingSession.findFirst({
        where: {
          id: id.slice(MEETING_TRANSCRIPT_STORAGE_PREFIX.length),
          spaceId: context.spaceId,
          shareTranscript: true,
          status: "ready",
          sharedArtifact: { isNot: null },
        },
        select: { id: true, transcript: true },
      });
      if (meeting?.transcript == null) throw new Error("Meeting transcript is unavailable");
      return Buffer.from(meetingTranscriptText(readMeetingTurns(meeting.id, meeting.transcript)));
    }
    return this.forId(id).get(id, context);
  }
  async getBounded(id: string, context: AdapterContext, maxBytes: number) {
    context.signal.throwIfAborted();
    if (id.startsWith(MEETING_TRANSCRIPT_STORAGE_PREFIX))
      throw new Error("Derived artifacts do not support bounded original reads");
    const store = this.forId(id);
    if (!store.getBounded) throw new Error("Artifact backend does not support bounded reads");
    return store.getBounded(id, context, maxBytes);
  }
  async remove(id: string, context: AdapterContext) {
    // This file is a view of the meeting's transcript, with no separate storage object.
    if (id.startsWith(MEETING_TRANSCRIPT_STORAGE_PREFIX)) return;
    return this.forId(id).remove(id, context);
  }
}

export function createArtifactStore(
  dataDir: string,
  prisma: PrismaClient,
  env: NodeJS.ProcessEnv = process.env,
): ArtifactStore {
  const keys = contentEncryptionOf(prisma)?.ring;
  // An operator may allow bigger in-memory uploads than the default read cap.
  const maxRead = Math.max(ATTACHMENT_IN_MEMORY_MAX_BYTES, uploadSizeFromEnv(env));
  const local = new LocalArtifactStore(dataDir, keys, maxRead);
  const storage = createObjectStorage(env);
  if (!storage) return new DeploymentArtifactStore(local, undefined, prisma);
  if (!keys) throw new Error("Storing artifacts in object storage needs content encryption keys");
  return new DeploymentArtifactStore(
    local,
    new ObjectArtifactStore(storage, keys, maxRead),
    prisma,
  );
}
