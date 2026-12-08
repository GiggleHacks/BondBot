import type { AttachmentMimeType, Me } from "@rakazo/contracts";
import { attachmentMaxBytes, attachmentMaxCount, attachmentSizeLabel } from "@rakazo/contracts";
import { inferAttachmentMimeType, newClientId } from "@rakazo/core";
import { composerUploadLimit, needsLargeUpload, uploadLargeFile } from "../large-upload";
import type { createSpaceRpc } from "../query/rpc";
import { selectedSpaceId } from "../query/rpc";
import type { QueuedFile } from "../send-queue";
import { readFileAsBase64 } from "./pending-attachments";
import { canPrepareImage, prepareImage } from "./prepare-image";

export type UploadLimits = Pick<
  Me,
  "maxAttachmentsPerMessage" | "maxUploadSizeBytes" | "maxLargeUploadSizeBytes"
>;

export type ValidatedAttachment = {
  id: string;
  file: File;
  mimeType: AttachmentMimeType;
};

export type AttachmentSkipLabels = {
  tooMany: (fileName: string, maxCount: number) => string;
  tooLarge: (fileName: string, sizeLabel: string) => string;
  unsupported: (fileName: string) => string;
};

/** Validates dropped or picked files against count, size, and supported MIME rules. */
export function validateAttachmentFiles({
  files,
  existingCount = 0,
  limits,
  labels,
}: {
  files: FileList | readonly File[];
  existingCount?: number;
  limits: UploadLimits | null | undefined;
  labels: AttachmentSkipLabels;
}): { accepted: ValidatedAttachment[]; skipped: string[] } {
  const maxCount = attachmentMaxCount(limits);
  const maxBytes = composerUploadLimit(limits);
  const accepted: ValidatedAttachment[] = [];
  const skipped: string[] = [];
  for (const file of Array.from(files)) {
    if (existingCount + accepted.length >= maxCount) {
      skipped.push(labels.tooMany(file.name, maxCount));
      continue;
    }
    // Raster photos get a chance to shrink before server-side size validation.
    if (file.size > maxBytes && !canPrepareImage(file)) {
      skipped.push(labels.tooLarge(file.name, attachmentSizeLabel(maxBytes)));
      continue;
    }
    const mimeType = inferAttachmentMimeType(file.name, file.type);
    if (!mimeType) {
      skipped.push(labels.unsupported(file.name));
      continue;
    }
    accepted.push({ id: newClientId(), file, mimeType });
  }
  return { accepted, skipped };
}

/** Formats validated attachment entries for the persistent outbox send queue. */
export function toQueuedFiles(
  attachments: readonly { id: string; file: File; mimeType?: AttachmentMimeType }[],
  targetId: string,
  limits: UploadLimits | null | undefined,
  unsupportedError: (fileName: string) => Error,
): QueuedFile[] {
  return attachments.map((pending) => {
    const mimeType =
      pending.mimeType ?? inferAttachmentMimeType(pending.file.name, pending.file.type);
    if (!mimeType) throw unsupportedError(pending.file.name);
    return {
      id: pending.id,
      name: pending.file.name,
      mimeType,
      blob: pending.file,
      uploadNonce: `attachment:${targetId}:${pending.id}`,
      large: needsLargeUpload(pending.file, limits) ? true : undefined,
    };
  });
}

/** Uploads one attachment file via chunked large upload or inline base64 artifact creation. */
export async function uploadAttachmentFile({
  rpc,
  target,
  targetId,
  spaceId,
  pending,
  limits,
  expectedThreadId,
  unsupportedError,
}: {
  rpc: ReturnType<typeof createSpaceRpc>;
  target: { botId: string } | { groupId: string };
  targetId: string;
  spaceId?: string | null;
  pending: { id: string; file: File; mimeType?: AttachmentMimeType };
  limits: UploadLimits | null | undefined;
  expectedThreadId?: string;
  unsupportedError: (fileName: string) => Error;
}): Promise<string> {
  const mimeType =
    pending.mimeType ?? inferAttachmentMimeType(pending.file.name, pending.file.type);
  if (!mimeType) throw unsupportedError(pending.file.name);
  const uploadNonce = `attachment:${targetId}:${pending.id}`;
  if (needsLargeUpload(pending.file, limits)) {
    return uploadLargeFile({
      target,
      spaceId: spaceId ?? selectedSpaceId(),
      name: pending.file.name,
      mimeType,
      blob: pending.file,
      clientNonce: uploadNonce,
      expectedThreadId,
    });
  }
  const prepared = await prepareImage(pending.file);
  if (
    prepared.size > attachmentMaxBytes(limits) &&
    composerUploadLimit(limits) > attachmentMaxBytes(limits)
  ) {
    return uploadLargeFile({
      target,
      spaceId: spaceId ?? selectedSpaceId(),
      name: pending.file.name,
      mimeType: prepared.type || mimeType,
      blob: prepared,
      clientNonce: uploadNonce,
      expectedThreadId,
    });
  }
  const contentBase64 = await readFileAsBase64(prepared);
  const input = {
    ...target,
    name: pending.file.name,
    mimeType,
    contentBase64,
    clientNonce: uploadNonce,
    ...(expectedThreadId ? { expectedThreadId } : {}),
  };
  const artifact = spaceId
    ? await rpc.artifacts.create(input, { context: { spaceId } })
    : await rpc.artifacts.create(input);
  return artifact.id;
}
