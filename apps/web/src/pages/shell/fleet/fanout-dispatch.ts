import { abortableDelay, newClientId } from "@rakazo/core";
import type { UploadLimits, ValidatedAttachment } from "../../../lib/composer/attachment-upload";
import { uploadAttachmentFile } from "../../../lib/composer/attachment-upload";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import { errorText } from "../../../lib/query/user-error";
import type { BulkBotTarget, BulkFailure } from "../sidebar/bulk-bot-actions";
import type { BroadcastMatrixRow } from "./fanout-parser";

export type FanoutAssignment = {
  bot: BulkBotTarget;
  prompt: string;
};

/**
 * Dispatches personalized per-bot prompts with configurable stagger delay (ms) and optional
 * file attachments, returning live-ready BroadcastMatrixRow entries plus any send failures.
 */
export async function dispatchFanoutBroadcast({
  assignments,
  attachments,
  staggerMs,
  rpc,
  limits,
  onProgress,
}: {
  assignments: readonly FanoutAssignment[];
  attachments: readonly ValidatedAttachment[];
  staggerMs: number;
  rpc: ReturnType<typeof createSpaceRpc>;
  limits?: UploadLimits | null;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ rows: BroadcastMatrixRow[]; failed: BulkFailure[] }> {
  const rows: BroadcastMatrixRow[] = [];
  const failed: BulkFailure[] = [];
  const total = assignments.length;
  const delay = Math.max(0, Math.min(30_000, Math.round(staggerMs)));

  for (let i = 0; i < total; i += 1) {
    const item = assignments[i]!;
    if (i > 0 && delay > 0) {
      await abortableDelay(delay);
    }
    try {
      const artifactIds: string[] = [];
      for (const pending of attachments) {
        const artifactId = await uploadAttachmentFile({
          rpc,
          target: { botId: item.bot.id },
          targetId: item.bot.id,
          spaceId: item.bot.spaceId,
          pending,
          limits,
          unsupportedError: (fileName) => new Error(`Unsupported file type: ${fileName}`),
        });
        artifactIds.push(artifactId);
      }
      const sent = await rpc.threads.send(
        {
          botId: item.bot.id,
          text: item.prompt,
          clientNonce: newClientId(),
          ...(artifactIds.length > 0 ? { artifactIds } : {}),
        },
        { context: { spaceId: item.bot.spaceId } },
      );
      rows.push({
        botId: item.bot.id,
        botName: item.bot.name,
        spaceId: item.bot.spaceId,
        prompt: item.prompt,
        status: "queued",
        reply: "",
        dispatchedSeq: sent.seq,
        runId: sent.runId,
      });
    } catch (error) {
      const reason = errorText(error, "Failed to send");
      failed.push({ bot: item.bot, reason });
      rows.push({
        botId: item.bot.id,
        botName: item.bot.name,
        spaceId: item.bot.spaceId,
        prompt: item.prompt,
        status: "error",
        reply: "",
        error: reason,
      });
    } finally {
      onProgress?.(i + 1, total);
    }
  }

  return { rows, failed };
}
