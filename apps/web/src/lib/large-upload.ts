// Files too big to send as one message go to the server in pieces, and pick up where
// they stopped after a dropped connection.
import type { Me } from "@rakazo/contracts";
import { attachmentMaxBytes } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { canPrepareImage } from "./composer/prepare-image";
import { bondbotFeatures } from "./preferences/bondbot-features";
import { selectedSpaceId, withSpaceHeaders } from "./query/rpc";
import { xhrSend } from "./upload-progress";

const PIECE_TIMEOUT_MS = 10 * 60_000;
/** The server encrypts the whole file before it answers the last call. */
const FINISH_TIMEOUT_MS = 30 * 60_000;
const MAX_RESYNCS = 3;

type UploadLimits = Pick<Me, "maxUploadSizeBytes" | "maxLargeUploadSizeBytes">;

/** The Android app keeps the small limit; web/desktop use large uploads only when enabled in BondBot settings. */
function largeLimit(me: UploadLimits | null | undefined): number {
  if (typeof window !== "undefined" && "BondBotNative" in window) return 0;
  if (!bondbotFeatures.largeUploads.get()) return 0;
  return me?.maxLargeUploadSizeBytes ?? 0;
}

/** The largest file the composer accepts. */
export function composerUploadLimit(me: UploadLimits | null | undefined): number {
  return Math.max(attachmentMaxBytes(me), largeLimit(me));
}

/** Photos over the small limit are shrunk instead, as before. */
export function needsLargeUpload(file: File, me: UploadLimits | null | undefined): boolean {
  return file.size > attachmentMaxBytes(me) && largeLimit(me) > 0 && !canPrepareImage(file);
}

type Reply = {
  error?: string;
  offset?: number;
  artifactId?: string;
  uploadId?: string;
  chunkSize?: number;
};

async function parse(response: Response): Promise<Reply> {
  try {
    return (await response.json()) as Reply;
  } catch (error) {
    // A proxy's error page is not JSON; the status says enough.
    if (error instanceof SyntaxError) return {};
    throw error;
  }
}

function failure(status: number, reply: Reply) {
  return Object.assign(new Error(reply.error ?? `Upload failed (${status}).`), { status });
}

export async function uploadLargeFile(input: {
  target: { botId: string } | { groupId: string };
  spaceId: string | null;
  name: string;
  mimeType: string;
  blob: Blob;
  clientNonce: string;
  expectedThreadId?: string;
  signal?: AbortSignal;
  onProgress?: (loaded: number, total: number) => void;
  send?: typeof xhrSend;
}): Promise<string> {
  const { blob, signal, send = xhrSend } = input;
  const spaceId = input.spaceId ?? selectedSpaceId();
  const call = async (request: Parameters<typeof xhrSend>[0]) => {
    const response = await send({
      ...request,
      headers: withSpaceHeaders(request.headers, spaceId),
      signal: request.method === "DELETE" ? undefined : signal,
    });
    return { response, reply: await parse(response) };
  };

  const start = () =>
    call({
      url: "/api/uploads",
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...input.target,
        name: input.name,
        mimeType: input.mimeType,
        size: blob.size,
        clientNonce: input.clientNonce,
        ...(input.expectedThreadId ? { expectedThreadId: input.expectedThreadId } : {}),
      }),
    });
  const started = await start();
  if (!started.response.ok) throw failure(started.response.status, started.reply);
  if (started.reply.artifactId) return started.reply.artifactId;
  const { uploadId, chunkSize } = started.reply;
  if (!uploadId || !chunkSize) throw new Error("Upload failed.");
  const url = `/api/uploads/${uploadId}`;

  const isValidOffset = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= blob.size;
  if (started.reply.offset !== undefined && !isValidOffset(started.reply.offset))
    throw new Error("Upload failed.");

  try {
    let offset = started.reply.offset ?? 0;
    let resyncs = 0;
    while (offset < blob.size) {
      const at = offset;
      input.onProgress?.(at, blob.size);
      const { response, reply } = await call({
        url,
        method: "PATCH",
        headers: { "content-type": "application/octet-stream", "upload-offset": String(at) },
        body: blob.slice(at, at + chunkSize),
        timeoutMs: PIECE_TIMEOUT_MS,
        onProgress: (loaded) => input.onProgress?.(at + loaded, blob.size),
      });
      // The server holds more or less than expected: carry on from what it has.
      const nextOffset = reply.offset;
      if (!isValidOffset(nextOffset)) throw failure(response.status, reply);
      if (response.status === 409 && resyncs < MAX_RESYNCS) resyncs += 1;
      else if (!response.ok || nextOffset <= at) throw failure(response.status, reply);
      else resyncs = 0;
      offset = nextOffset;
    }
    input.onProgress?.(blob.size, blob.size);
    const finished = await call({
      url: `${url}/complete`,
      method: "POST",
      timeoutMs: FINISH_TIMEOUT_MS,
    });
    // An earlier attempt whose answer was lost may have finished the upload: starting again
    // then names the stored file.
    if (finished.response.status === 404) {
      const stored = (await start()).reply.artifactId;
      if (stored) return stored;
    }
    if (!finished.response.ok || !finished.reply.artifactId)
      throw failure(finished.response.status, finished.reply);
    return finished.reply.artifactId;
  } catch (error) {
    // Cancelled by the person: free the server's space now rather than in a day.
    if (signal?.aborted)
      await bestEffort("discard a cancelled upload", call({ url, method: "DELETE" }));
    throw error;
  }
}
