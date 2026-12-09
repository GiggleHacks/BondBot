import { Suspense, useState } from "react";
import type { UploadLimits } from "../../../lib/composer/attachment-upload";
import { lazyComponent } from "../../../lib/platform/preload-recovery";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import type { BroadcastMatrixRow } from "../fleet/fanout-parser";
import type { BulkCompletionOptions } from "./bulk/bulk-dialog-shared";
import type { BulkBotTarget } from "./bulk-bot-actions";

const BroadcastResultsMatrix = lazyComponent(() =>
  import("../fleet/BroadcastResultsMatrix").then((module) => module.BroadcastResultsMatrix),
);
const BulkChangeModelDialog = lazyComponent(() =>
  import("./bulk/bulk-change-model-dialog").then((module) => module.BulkChangeModelDialog),
);
const BulkConfirmDialog = lazyComponent(() =>
  import("./bulk/bulk-confirm-dialog").then((module) => module.BulkConfirmDialog),
);
const BulkSendPromptDialog = lazyComponent(() =>
  import("./bulk/bulk-send-prompt-dialog").then((module) => module.BulkSendPromptDialog),
);

export type { BulkCompletionOptions };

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
  uploadLimits,
  rpc,
  onOpenBot,
  onClose,
  onCompleted,
}: {
  dialog: BulkDialogState;
  activeSpaceId?: string;
  voiceTranscribe?: boolean;
  uploadLimits?: UploadLimits | null;
  rpc: ReturnType<typeof createSpaceRpc>;
  onOpenBot?: (botId: string) => void;
  onClose: () => void;
  onCompleted: (options?: BulkCompletionOptions) => Promise<void>;
}) {
  const [matrixRows, setMatrixRows] = useState<BroadcastMatrixRow[] | null>(null);

  return (
    <Suspense fallback={null}>
      {dialog?.kind === "model" ? (
        <BulkChangeModelDialog
          bots={dialog.bots}
          activeSpaceId={activeSpaceId}
          rpc={rpc}
          onClose={onClose}
          onCompleted={onCompleted}
        />
      ) : dialog?.kind === "prompt" ? (
        <BulkSendPromptDialog
          bots={dialog.bots}
          rpc={rpc}
          voiceTranscribe={voiceTranscribe}
          uploadLimits={uploadLimits}
          onClose={onClose}
          onCompleted={onCompleted}
          onOpenBroadcastMatrix={(rows) => setMatrixRows(rows)}
        />
      ) : dialog ? (
        <BulkConfirmDialog
          kind={dialog.kind}
          bots={dialog.bots}
          rpc={rpc}
          onClose={onClose}
          onCompleted={onCompleted}
        />
      ) : null}
      {matrixRows ? (
        <BroadcastResultsMatrix
          open
          onOpenChange={(open) => {
            if (!open) setMatrixRows(null);
          }}
          initialRows={matrixRows}
          rpc={rpc}
          onOpenBot={onOpenBot}
        />
      ) : null}
    </Suspense>
  );
}
