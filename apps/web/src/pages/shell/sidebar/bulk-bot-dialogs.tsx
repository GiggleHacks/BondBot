import { useListSearch, useNow } from "@rakazo/chat-ui/hooks";
import type { ThinkingLevel } from "@rakazo/contracts";
import type { ChatModelChoice } from "@rakazo/core";
import {
  botModelKey,
  botModelPick,
  botModelState,
  collapseOlderModels,
  groupModelChoices,
  modelChoiceSearchText,
  modelMark,
  newClientId,
} from "@rakazo/core";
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
  ListSearchInput,
  Progress,
  Textarea,
  Toggle,
  toast,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowUp, Check, Mic, Square, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { IconTooltip } from "../../../components/IconTooltip";
import { ModelBrandIcon, modelBrandKey } from "../../../components/ModelBrandIcon";
import { ModelMarkIcon } from "../../../components/models/ModelMarkIcon";
import { TextOnlyMark } from "../../../components/models/TextOnlyMark";
import { Notice } from "../../../components/Notice";
import type { DictationSnapshot } from "../../../lib/calls/dictation";
import { dictation } from "../../../lib/calls/dictation";
import { isBotAsleep } from "../../../lib/computers/bot-asleep";
import { useSpaceQueries } from "../../../lib/query/query";
import type { createSpaceRpc } from "../../../lib/query/rpc";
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

function ModelChoiceLogo({
  choice,
  className = "size-4",
}: {
  choice: ChatModelChoice;
  className?: string;
}) {
  if (modelBrandKey(choice.provider, choice.modelId)) {
    return (
      <ModelBrandIcon
        modelProvider={choice.provider}
        modelId={choice.modelId}
        className={className}
      />
    );
  }
  return (
    <ModelMarkIcon
      mark={modelMark(choice)}
      className={`${className} shrink-0 text-muted-foreground`}
    />
  );
}

function sectionMark(models: readonly ChatModelChoice[]) {
  const first = models[0] ? modelMark(models[0]) : undefined;
  return first && models.every((model) => modelMark(model) === first) ? first : undefined;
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
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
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

  const { query, setQuery, showSearch, visible } = useListSearch(modelState.choices, {
    text: modelChoiceSearchText,
  });
  const sections = useMemo(
    () => collapseOlderModels(groupModelChoices(visible, ""), modelState.shownKey, expanded),
    [visible, modelState.shownKey, expanded],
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
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
        data-testid="bulk-change-model-dialog"
      >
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
              <div className="flex items-center justify-between gap-2">
                <span className="text-label font-medium text-muted-foreground">Model</span>
                {modelState.selectedName ? (
                  <span className="truncate text-caption text-foreground">
                    Selected: <span className="font-medium">{modelState.selectedName}</span>
                  </span>
                ) : null}
              </div>
              {showSearch ? (
                <ListSearchInput
                  query={query}
                  setQuery={setQuery}
                  label="Search models"
                  placeholder="Search models…"
                />
              ) : null}
              <div
                role="listbox"
                aria-label="Choose a model"
                data-testid="bulk-model-list"
                className="rk-scroll max-h-64 space-y-2 overflow-y-auto rounded-xl border border-border bg-muted/20 p-1.5"
              >
                {sections.length === 0 ? (
                  <p className="px-3 py-6 text-center text-body-sm text-muted-foreground">
                    No matching models
                  </p>
                ) : (
                  sections.map((section) => {
                    const mark = sectionMark(section.data);
                    return (
                      <div key={section.key} className="space-y-0.5">
                        {section.heading ? (
                          <div className="flex items-center gap-1.5 px-2.5 pt-1.5 pb-1 text-caption font-medium text-muted-foreground">
                            {mark ? <ModelMarkIcon mark={mark} className="size-3.5" /> : null}
                            <span>{section.heading}</span>
                          </div>
                        ) : null}
                        {section.data.map((choice) => {
                          const isSelected = choice.key === modelState.shownKey;
                          return (
                            <button
                              key={choice.key}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              disabled={busy}
                              data-testid={`bulk-model-option-${choice.key || "default"}`}
                              onClick={() => {
                                setModelKey(modelState.savedModelKey(choice.key));
                                setEffort("");
                              }}
                              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-body-sm transition-colors ${
                                isSelected
                                  ? "bg-primary/14 font-medium text-foreground ring-1 ring-inset ring-primary/60"
                                  : "text-foreground hover:bg-accent"
                              } disabled:opacity-50`}
                            >
                              <ModelChoiceLogo choice={choice} className="size-4 shrink-0" />
                              <span className="min-w-0 flex-1 truncate">
                                {choice.title ?? choice.label}
                              </span>
                              {choice.detail ? (
                                <span className="shrink-0 text-caption text-muted-foreground">
                                  {choice.detail}
                                </span>
                              ) : null}
                              {choice.images === false ? (
                                <span className="shrink-0 text-muted-foreground">
                                  <TextOnlyMark />
                                </span>
                              ) : null}
                              {isSelected ? (
                                <Check
                                  className="size-4 shrink-0 text-primary"
                                  aria-hidden="true"
                                />
                              ) : null}
                            </button>
                          );
                        })}
                        {section.collapsed ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setExpanded((prev) => new Set(prev).add(section.key))}
                            className="w-full rounded-lg px-2.5 py-1.5 text-start text-caption text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                          >
                            Show more
                          </button>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <p className="text-body-sm text-muted-foreground">
              Keeps each bot's current model and updates its effort level where supported.
            </p>
          )}

          {availableEfforts.length > 0 ? (
            <div className="space-y-2">
              <span className="text-label font-medium text-muted-foreground">Effort level</span>
              <div data-testid="bulk-effort-options" className="flex flex-wrap gap-1.5">
                {[
                  { value: "", label: "Model default" },
                  ...availableEfforts.map((level) => ({
                    value: level,
                    label: thinkingLevelLabel(level),
                  })),
                ].map((option) => {
                  const active = effort === option.value;
                  return (
                    <button
                      key={option.value || "default"}
                      type="button"
                      aria-pressed={active}
                      disabled={busy}
                      data-testid={`bulk-effort-option-${option.value || "default"}`}
                      onClick={() => setEffort(option.value)}
                      className={`rounded-lg border px-2.5 py-1.5 text-caption font-medium transition-colors ${
                        active
                          ? "border-primary bg-primary/14 text-foreground"
                          : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
                      } disabled:opacity-50`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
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
  const [voiceSnap, setVoiceSnap] = useState<DictationSnapshot>(dictation.state);
  const [recordingStartedAt, setRecordingStartedAt] = useState<number | null>(null);
  const autoSubmitOnVoiceRef = useRef(false);
  const botsRef = useRef(bots);
  botsRef.current = bots;

  const isListening = voiceSnap.status === "listening";
  const isTranscribing = voiceSnap.status === "transcribing";
  const voiceActive = isListening || isTranscribing;
  const now = useNow(isListening ? 500 : null);
  const elapsedSec = recordingStartedAt
    ? Math.max(0, Math.floor((now - recordingStartedAt) / 1000))
    : 0;

  useEffect(() => dictation.subscribe(setVoiceSnap), []);

  useEffect(() => {
    setFailures([]);
    setProgress(null);
    setConfirming(false);
  }, [bots]);

  useEffect(() => {
    return () => {
      autoSubmitOnVoiceRef.current = false;
      dictation.stop("cancel");
    };
  }, []);

  const trimmed = text.trim();
  const busy = progress !== null;
  const needsConfirm = bots.length >= BULK_CONFIRM_THRESHOLD;
  const busyCount = bots.filter((bot) => bot.status !== "idle").length;
  const asleepCount = bots.filter((bot) => isBotAsleep(bot)).length;

  const execute = async (targets: BulkBotTarget[], overrideText?: string) => {
    const payload = (overrideText ?? text).trim();
    if (!payload) return;
    setFailures([]);
    setProgress({ done: 0, total: targets.length });
    const outcome = await runBulkBots(
      targets,
      (bot) =>
        rpc.threads.send(
          {
            botId: bot.id,
            text: payload,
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

  const submitPrompt = (overrideText?: string) => {
    const payload = (overrideText ?? text).trim();
    if (!payload || busy) return;
    if (needsConfirm && !confirming) {
      setConfirming(true);
      return;
    }
    void execute(botsRef.current, payload);
  };

  const onSubmit = () => {
    submitPrompt();
  };

  const startVoiceRecording = () => {
    if (busy || confirming || voiceActive) return;
    autoSubmitOnVoiceRef.current = false;
    setRecordingStartedAt(Date.now());
    void dictation.listen({
      mode: "hold",
      transcribe: true,
      onFinal: (spoken) => {
        const cleaned = spoken.trim();
        setRecordingStartedAt(null);
        const shouldSubmit = autoSubmitOnVoiceRef.current;
        autoSubmitOnVoiceRef.current = false;
        if (!cleaned) return;
        setText((current) => {
          const next = current.trim() ? `${current.trimEnd()} ${cleaned}` : cleaned;
          if (shouldSubmit) {
            queueMicrotask(() => submitPrompt(next));
          }
          return next;
        });
      },
    });
  };

  const stopVoiceRecording = (andSubmit: boolean) => {
    if (!isListening) return;
    autoSubmitOnVoiceRef.current = andSubmit;
    setRecordingStartedAt(null);
    dictation.submitHold();
  };

  const discardVoiceRecording = () => {
    autoSubmitOnVoiceRef.current = false;
    setRecordingStartedAt(null);
    dictation.stop("cancel");
  };

  const handleDialogClose = () => {
    if (busy) return;
    discardVoiceRecording();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => (!open ? handleDialogClose() : undefined)}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl"
        data-testid="bulk-send-prompt-dialog"
      >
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
            <div className="max-h-60 overflow-y-auto rounded-lg border border-border bg-muted/40 p-3.5 text-body-sm whitespace-pre-wrap text-foreground">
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
            {voiceActive ? (
              <div
                data-testid="bulk-voice-strip"
                className="flex min-h-7 items-center gap-2.5 rounded-lg border border-border bg-muted/40 px-3 py-1.5 text-body-sm"
              >
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 animate-pulse rounded-full bg-destructive"
                />
                {isListening ? (
                  <span className="shrink-0 tabular-nums text-foreground/80">
                    {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, "0")}
                  </span>
                ) : null}
                <span
                  dir="auto"
                  aria-live="polite"
                  className={`truncate ${voiceSnap.transcript ? "text-foreground" : "text-muted-foreground"}`}
                >
                  {isTranscribing
                    ? "Transcribing voice prompt…"
                    : voiceSnap.transcript || "Recording… tap stop to transcribe"}
                </span>
              </div>
            ) : voiceSnap.error ? (
              <Notice tone="warning">{voiceSnap.error}</Notice>
            ) : null}
            <Textarea
              autoFocus
              rows={10}
              value={text}
              disabled={busy}
              data-testid="bulk-send-prompt-input"
              className="min-h-[240px] max-h-[50vh] resize-y text-body leading-relaxed"
              placeholder={`Write or dictate a prompt to send to all ${bots.length} selected bots…`}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                  event.preventDefault();
                  onSubmit();
                }
              }}
            />
            <p className="text-caption text-muted-foreground">
              Press Ctrl+Enter (Cmd+Enter on Mac) to send.
            </p>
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
            <div className="flex w-full items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {isListening ? (
                  <>
                    <IconTooltip label="Discard recording">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Discard recording"
                        data-testid="bulk-voice-discard"
                        disabled={busy}
                        onClick={discardVoiceRecording}
                        className="shrink-0 rounded-full text-muted-foreground hover:text-foreground"
                      >
                        <Trash2 size={16} strokeWidth={1.8} />
                      </Button>
                    </IconTooltip>
                    <IconTooltip label="Stop & transcribe">
                      <Button
                        type="button"
                        size="icon"
                        aria-label="Stop recording"
                        data-testid="bulk-voice-stop"
                        disabled={busy}
                        onClick={() => stopVoiceRecording(false)}
                        className="shrink-0 animate-pulse rounded-full bg-destructive-fill text-destructive-foreground shadow-sm hover:bg-destructive-fill/90"
                      >
                        <Square size={11} strokeWidth={0} fill="currentColor" />
                      </Button>
                    </IconTooltip>
                    <IconTooltip label="Send voice prompt">
                      <Button
                        type="button"
                        size="icon"
                        aria-label="Stop & send"
                        data-testid="bulk-voice-send"
                        disabled={busy}
                        onClick={() => stopVoiceRecording(true)}
                        className="shrink-0 rounded-full shadow-sm"
                      >
                        <ArrowUp size={16} strokeWidth={2.2} />
                      </Button>
                    </IconTooltip>
                  </>
                ) : (
                  <IconTooltip label={isTranscribing ? "Transcribing…" : "Tap to record"}>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Record voice prompt"
                      data-testid="bulk-voice-mic"
                      disabled={busy || isTranscribing}
                      onClick={startVoiceRecording}
                      className="shrink-0 rounded-full text-foreground/75"
                    >
                      <Mic size={16} strokeWidth={1.8} />
                    </Button>
                  </IconTooltip>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" disabled={busy} onClick={handleDialogClose}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={!trimmed || busy || isListening || isTranscribing}
                  data-testid="bulk-send-prompt-submit"
                  onClick={onSubmit}
                >
                  {busy ? "Sending…" : `Send to ${botLabel(bots.length)}`}
                </Button>
              </div>
            </div>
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
