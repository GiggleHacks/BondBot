import type { createSpaceRpc } from "../../../lib/query/rpc";
import { BulkChangeModelDialog } from "./bulk/bulk-change-model-dialog";
import { BulkConfirmDialog } from "./bulk/bulk-confirm-dialog";
import type { BulkCompletionOptions } from "./bulk/bulk-dialog-shared";
import { BulkSendPromptDialog } from "./bulk/bulk-send-prompt-dialog";
import type { BulkBotTarget } from "./bulk-bot-actions";

export type { BulkCompletionOptions };
export { BulkChangeModelDialog, BulkConfirmDialog, BulkSendPromptDialog };

export type BulkDialogState =
  | { kind: "model"; bots: BulkBotTarget[] }
  | { kind: "prompt"; bots: BulkBotTarget[] }
  | { kind: "archive"; bots: BulkBotTarget[] }
  | { kind: "delete"; bots: BulkBotTarget[] }
  | null;

/** Renders whichever bulk action dialog is open from the sidebar context menu. */
export function BulkDialogsHost({
  dialog,
  activeSpaceId,
  voiceTranscribe,
  rpc,
  onClose,
  onCompleted,
}: {
  dialog: BulkDialogState;
  activeSpaceId?: string;
  voiceTranscribe?: boolean;
  rpc: ReturnType<typeof createSpaceRpc>;
  onClose: () => void;
  onCompleted: (options?: BulkCompletionOptions) => Promise<void>;
}) {
  if (!dialog) return null;
  if (dialog.kind === "model") {
    return (
      <BulkChangeModelDialog
        bots={dialog.bots}
        activeSpaceId={activeSpaceId}
        rpc={rpc}
        onClose={onClose}
        onCompleted={onCompleted}
      />
    );
  }
  if (dialog.kind === "prompt") {
    return (
      <BulkSendPromptDialog
        bots={dialog.bots}
        rpc={rpc}
        voiceTranscribe={voiceTranscribe}
        onClose={onClose}
        onCompleted={onCompleted}
      />
    );
  }
  return (
    <BulkConfirmDialog
      kind={dialog.kind}
      bots={dialog.bots}
      rpc={rpc}
      onClose={onClose}
      onCompleted={onCompleted}
    />
  );
}
