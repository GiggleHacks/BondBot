import type { ThinkingLevel } from "@rakazo/contracts";
import { botModelKey, botModelPick, botModelState, newClientId } from "@rakazo/core";
import { localizeModelEntry } from "@rakazo/i18n/model-provider";
import { thinkingLevelLabel } from "@rakazo/i18n/thinking-level";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  OptionSelect,
  Progress,
  Textarea,
  Toggle,
  toast,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Notice } from "../../../components/Notice";
import { isBotAsleep } from "../../../lib/computers/bot-asleep";
import { useSpaceQueries } from "../../../lib/query/query";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import { ChatModelPicker } from "../chat/chat-model-picker";
import type { BulkBotTarget, BulkFailure } from "./bulk-bot-actions";
import { BULK_CONFIRM_THRESHOLD, runBulkBots } from "./bulk-bot-actions";

const ALL_THINKING_LEVELS: readonly ThinkingLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
];

export type BulkDialogState =
  | { kind: "model"; bots: BulkBotTarget[] }
  | { kind: "prompt"; bots: BulkBotTarget[] }
  | { kind: "archive"; bots: BulkBotTarget[] }
  | { kind: "delete"; bots: BulkBotTarget[] }
  | null;

function botLabel(count: number): string {
  return count === 1 ? "1 bot" : `${count} bots`;
}

function summarizeBotNames(bots: readonly BulkBotTarget[], limit = 4): string {
  const names = bots.map((bot) => bot.name);
  if (names.length <= limit) return names.join(", ");
  return `${names.slice(0, limit).join(", ")} +${names.length - limit} more`;
}

function BulkFailurePanel({
  failures,
  busy,
  onRetry,
}: {
  failures: readonly BulkFailure[];
  busy: boolean;
  onRetry: () => void;
}) {
  if (failures.length === 0) return null;
  return (
    <div
      role="alert"
      data-testid="bulk-failure-notice"
      className="space-y-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-body-sm"
    >
      <p className="font-medium text-destructive">{`${botLabel(failures.length)} failed:`}</p>
      <ul className="max-h-24 space-y-0.5 overflow-y-auto text-caption text-foreground">
        {failures.map(({ bot, reason }) => (
          <li key={bot.id} className="truncate">
            <span className="font-medium">{bot.name}:</span> {reason}
          </li>
        ))}
      </ul>
      <Button
        type="button"
        size="xs"
        variant="outline"
        disabled={busy}
        data-testid="bulk-retry-failed"
        onClick={onRetry}
      >
        Retry failed
      </Button>
    </div>
  );
}

/** Bulk Change Model dialog: change model + effort, reset to default model, or change effort only. */
export function BulkChangeModelDialog({
  bots,
  rpc,
  onClose,
  onCompleted,
}: {
  bots: BulkBotTarget[];
  rpc: ReturnType<typeof createSpaceRpc>;
  onClose: () => void;
  onCompleted: () => Promise<void>;
}) {
  const queries = useSpaceQueries();
  const credentials = useQuery(queries.models.credentials.queryOptions()).data ?? [];
  const rawCatalog = useQuery(queries.models.list.queryOptions()).data ?? [];
  const catalog = useMemo(() => rawCatalog.map(localizeModelEntry), [rawCatalog]);
  const me = useQuery(queries.me.queryOptions()).data ?? null;

  const [mode, setMode] = useState<"model" | "effort">("model");
  const [modelKey, setModelKey] = useState("");
  const [effort, setEffort] = useState<string>("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failures, setFailures] = useState<BulkFailure[]>([]);
  const [skippedNote, setSkippedNote] = useState<string | null>(null);

  useEffect(() => {
    setFailures([]);
    setProgress(null);
    setSkippedNote(null);
  }, [bots]);

  const modelState = useMemo(
    () =>
      botModelState({
        credentials,
        catalog,
        me,
        modelKey,
      }),
    [credentials, catalog, me, modelKey],
  );

  const busy = progress !== null;

  const availableEfforts = mode === "model" ? modelState.thinkingLevels : ALL_THINKING_LEVELS;

  const execute = async (targets: BulkBotTarget[]) => {
    setFailures([]);
    setSkippedNote(null);
    let runnable = targets;
    let skipped = 0;

    if (mode === "effort" && effort !== "") {
      const chosenLevel = effort as ThinkingLevel;
      const supported: BulkBotTarget[] = [];
      for (const bot of targets) {
        const state = botModelState({
          credentials,
          catalog,
          me,
          modelKey: botModelKey(bot),
        });
        if (state.thinkingLevels.includes(chosenLevel)) {
          supported.push(bot);
        } else {
          skipped += 1;
        }
      }
      runnable = supported;
      if (runnable.length === 0) {
        setSkippedNote(
          `None of the selected bots support ${thinkingLevelLabel(chosenLevel)} effort on their current model.`,
        );
        return;
      }
    }

    setProgress({ done: 0, total: runnable.length });
    const outcome = await runBulkBots(
      runnable,
      async (bot) => {
        if (mode === "model") {
          const savedKey = modelKey ? modelState.savedModelKey(modelKey) : "";
          const pick = botModelPick(savedKey);
          const thinkingLevel =
            effort && modelState.thinkingLevels.includes(effort as ThinkingLevel)
              ? modelState.savedThinkingLevel(effort as ThinkingLevel)
              : null;
          await rpc.bots.update(
            { botId: bot.id, ...pick, thinkingLevel },
            { context: { spaceId: bot.spaceId } },
          );
          return;
        }
        const thinkingLevel = effort === "" ? null : (effort as ThinkingLevel);
        await rpc.bots.update(
          { botId: bot.id, thinkingLevel },
          { context: { spaceId: bot.spaceId } },
        );
      },
      (done, total) => setProgress({ done, total }),
      "Could not update model",
    );
    setProgress(null);
    await onCompleted();

    if (outcome.failed.length > 0) {
      setFailures(outcome.failed);
      if (skipped > 0) {
        setSkippedNote(
          `${botLabel(skipped)} skipped because their current model does not support that effort level.`,
        );
      }
      return;
    }

    const updatedCount = outcome.succeeded.length;
    toast.success(
      skipped > 0
        ? `Updated ${botLabel(updatedCount)}; skipped ${skipped} without that effort level.`
        : `Updated ${botLabel(updatedCount)}.`,
    );
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => (!open && !busy ? onClose() : undefined)}>
      <DialogContent className="max-w-md" data-testid="bulk-change-model-dialog">
        <DialogHeader>
          <DialogTitle>{`Change model for ${botLabel(bots.length)}`}</DialogTitle>
          <DialogDescription>{summarizeBotNames(bots)}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <Toggle
              variant="outline"
              pressed={mode === "model"}
              disabled={busy}
              onPressedChange={(pressed) => {
                if (pressed) {
                  setMode("model");
                  setEffort("");
                  setSkippedNote(null);
                }
              }}
            >
              Model & effort
            </Toggle>
            <Toggle
              variant="outline"
              pressed={mode === "effort"}
              disabled={busy}
              onPressedChange={(pressed) => {
                if (pressed) {
                  setMode("effort");
                  setEffort("");
                  setSkippedNote(null);
                }
              }}
            >
              Effort only
            </Toggle>
          </div>

          {mode === "model" ? (
            <div className="space-y-2">
              <label
                htmlFor="bulk-model-picker"
                className="text-label font-medium text-muted-foreground"
              >
                Model
              </label>
              <ChatModelPicker
                id="bulk-model-picker"
                choices={modelState.choices}
                value={modelState.shownKey}
                disabled={busy}
                onChange={(key) => {
                  setModelKey(modelState.savedModelKey(key));
                  setEffort("");
                }}
              />
            </div>
          ) : (
            <p className="text-body-sm text-muted-foreground">
              Keeps each bot's current model and updates its effort level where supported.
            </p>
          )}

          {availableEfforts.length > 0 ? (
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="bulk-model-effort"
                className="text-body-sm font-medium text-foreground"
              >
                Effort level
              </label>
              <OptionSelect
                id="bulk-model-effort"
                className="w-fit max-w-2/3"
                disabled={busy}
                value={effort}
                onValueChange={setEffort}
                options={[
                  { value: "", label: "Model default" },
                  ...availableEfforts.map((level) => ({
                    value: level,
                    label: thinkingLevelLabel(level),
                  })),
                ]}
              />
            </div>
          ) : null}

          {skippedNote ? <Notice tone="warning">{skippedNote}</Notice> : null}

          {progress ? (
            <div className="space-y-1.5" data-testid="bulk-progress">
              <p className="text-label text-muted-foreground tabular-nums">
                {`Updating ${progress.done} of ${progress.total}…`}
              </p>
              <Progress value={(progress.done / Math.max(progress.total, 1)) * 100} />
            </div>
          ) : null}

          <BulkFailurePanel
            failures={failures}
            busy={busy}
            onRetry={() => void execute(failures.map((item) => item.bot))}
          />
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy}
            data-testid="bulk-change-model-submit"
            onClick={() => void execute(bots)}
          >
            {busy ? "Applying…" : `Apply to ${botLabel(bots.length)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Bulk Send Prompt dialog: sends the same prompt simultaneously, confirming when targeting 5+ bots. */
export function BulkSendPromptDialog({
  bots,
  rpc,
  onClose,
}: {
  bots: BulkBotTarget[];
  rpc: ReturnType<typeof createSpaceRpc>;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failures, setFailures] = useState<BulkFailure[]>([]);

  useEffect(() => {
    setFailures([]);
    setProgress(null);
    setConfirming(false);
  }, [bots]);

  const trimmed = text.trim();
  const busy = progress !== null;
  const needsConfirm = bots.length >= BULK_CONFIRM_THRESHOLD;
  const busyCount = bots.filter((bot) => bot.status !== "idle").length;
  const asleepCount = bots.filter((bot) => isBotAsleep(bot)).length;

  const execute = async (targets: BulkBotTarget[]) => {
    if (!trimmed) return;
    setFailures([]);
    setProgress({ done: 0, total: targets.length });
    const outcome = await runBulkBots(
      targets,
      (bot) =>
        rpc.threads.send(
          {
            botId: bot.id,
            text: trimmed,
            clientNonce: newClientId(),
          },
          { context: { spaceId: bot.spaceId } },
        ),
      (done, total) => setProgress({ done, total }),
      "Failed to send",
    );
    setProgress(null);
    setConfirming(false);
    if (outcome.failed.length > 0) {
      setFailures(outcome.failed);
      return;
    }
    toast.success(`Sent prompt to ${botLabel(outcome.succeeded.length)}.`);
    onClose();
  };

  const onSubmit = () => {
    if (!trimmed || busy) return;
    if (needsConfirm && !confirming) {
      setConfirming(true);
      return;
    }
    void execute(bots);
  };

  return (
    <Dialog open onOpenChange={(open) => (!open && !busy ? onClose() : undefined)}>
      <DialogContent className="max-w-lg" data-testid="bulk-send-prompt-dialog">
        <DialogHeader>
          <DialogTitle>
            {confirming
              ? `Confirm bulk send to ${botLabel(bots.length)}`
              : `Send prompt to ${botLabel(bots.length)}`}
          </DialogTitle>
          <DialogDescription>{summarizeBotNames(bots)}</DialogDescription>
        </DialogHeader>

        {confirming ? (
          <div className="space-y-3" data-testid="bulk-send-confirm-step">
            <Notice tone="warning">
              {`You are about to send the same prompt to all ${bots.length} selected bots at once.`}
            </Notice>
            <div className="max-h-36 overflow-y-auto rounded-lg border border-border bg-muted/40 p-3 text-body-sm whitespace-pre-wrap text-foreground">
              {trimmed}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {busyCount > 0 || asleepCount > 0 ? (
              <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-body-sm text-muted-foreground">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <span>
                  {[
                    busyCount > 0 ? `${busyCount} currently working (prompt will queue)` : null,
                    asleepCount > 0 ? `${asleepCount} asleep (will wake on send)` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            ) : null}
            <Textarea
              autoFocus
              rows={5}
              value={text}
              disabled={busy}
              data-testid="bulk-send-prompt-input"
              placeholder={`Write a prompt to send to all ${bots.length} selected bots…`}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                  event.preventDefault();
                  onSubmit();
                }
              }}
            />
          </div>
        )}

        {progress ? (
          <div className="space-y-1.5" data-testid="bulk-progress">
            <p className="text-label text-muted-foreground tabular-nums">
              {`Sending ${progress.done} of ${progress.total}…`}
            </p>
            <Progress value={(progress.done / Math.max(progress.total, 1)) * 100} />
          </div>
        ) : null}

        <BulkFailurePanel
          failures={failures}
          busy={busy}
          onRetry={() => void execute(failures.map((item) => item.bot))}
        />

        <DialogFooter>
          {confirming ? (
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                Back
              </Button>
              <Button
                type="button"
                disabled={busy}
                data-testid="bulk-send-confirm-button"
                onClick={() => void execute(bots)}
              >
                {busy ? "Sending…" : `Confirm & send to ${botLabel(bots.length)}`}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={!trimmed || busy}
                data-testid="bulk-send-prompt-submit"
                onClick={onSubmit}
              >
                {busy ? "Sending…" : `Send to ${botLabel(bots.length)}`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Confirmation dialog for destructive bulk actions (Archive or Delete). */
export function BulkConfirmDialog({
  kind,
  bots,
  rpc,
  onClose,
  onCompleted,
}: {
  kind: "archive" | "delete";
  bots: BulkBotTarget[];
  rpc: ReturnType<typeof createSpaceRpc>;
  onClose: () => void;
  onCompleted: () => Promise<void>;
}) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failures, setFailures] = useState<BulkFailure[]>([]);
  const busy = progress !== null;

  const execute = async (targets: BulkBotTarget[]) => {
    setFailures([]);
    setProgress({ done: 0, total: targets.length });
    const outcome = await runBulkBots(
      targets,
      (bot) =>
        kind === "delete"
          ? rpc.bots.remove(
              { botId: bot.id, deleteMemories: false },
              { context: { spaceId: bot.spaceId } },
            )
          : rpc.bots.archive({ botId: bot.id }, { context: { spaceId: bot.spaceId } }),
      (done, total) => setProgress({ done, total }),
      kind === "delete" ? "Could not delete bot" : "Could not archive bot",
    );
    setProgress(null);
    await onCompleted();
    if (outcome.failed.length > 0) {
      setFailures(outcome.failed);
      return;
    }
    toast.success(
      kind === "delete"
        ? `Deleted ${botLabel(outcome.succeeded.length)}.`
        : `Archived ${botLabel(outcome.succeeded.length)}.`,
    );
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => (!open && !busy ? onClose() : undefined)}>
      <DialogContent className="max-w-md" data-testid={`bulk-${kind}-dialog`}>
        <DialogHeader>
          <DialogTitle>
            {kind === "delete"
              ? `Delete ${botLabel(bots.length)}?`
              : `Archive ${botLabel(bots.length)}?`}
          </DialogTitle>
          <DialogDescription>
            {kind === "delete"
              ? `This permanently removes ${summarizeBotNames(bots)} and their conversations.`
              : `This moves ${summarizeBotNames(bots)} to Archived. You can restore them later.`}
          </DialogDescription>
        </DialogHeader>

        {progress ? (
          <div className="space-y-1.5" data-testid="bulk-progress">
            <p className="text-label text-muted-foreground tabular-nums">
              {`${progress.done} of ${progress.total}…`}
            </p>
            <Progress value={(progress.done / Math.max(progress.total, 1)) * 100} />
          </div>
        ) : null}

        <BulkFailurePanel
          failures={failures}
          busy={busy}
          onRetry={() => void execute(failures.map((item) => item.bot))}
        />

        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={kind === "delete" ? "destructive" : "default"}
            disabled={busy}
            data-testid={`bulk-${kind}-confirm`}
            onClick={() => void execute(bots)}
          >
            {busy
              ? kind === "delete"
                ? "Deleting…"
                : "Archiving…"
              : kind === "delete"
                ? `Delete ${botLabel(bots.length)}`
                : `Archive ${botLabel(bots.length)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Renders whichever bulk action dialog is open from the sidebar bar or context menu. */
export function BulkDialogsHost({
  dialog,
  rpc,
  onClose,
  onCompleted,
}: {
  dialog: BulkDialogState;
  rpc: ReturnType<typeof createSpaceRpc>;
  onClose: () => void;
  onCompleted: (includeArchived?: boolean) => Promise<void>;
}) {
  if (!dialog) return null;
  if (dialog.kind === "model") {
    return (
      <BulkChangeModelDialog
        bots={dialog.bots}
        rpc={rpc}
        onClose={onClose}
        onCompleted={() => onCompleted(false)}
      />
    );
  }
  if (dialog.kind === "prompt") {
    return <BulkSendPromptDialog bots={dialog.bots} rpc={rpc} onClose={onClose} />;
  }
  return (
    <BulkConfirmDialog
      kind={dialog.kind}
      bots={dialog.bots}
      rpc={rpc}
      onClose={onClose}
      onCompleted={() => onCompleted(dialog.kind === "archive")}
    />
  );
}
