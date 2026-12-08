import { useNow } from "@rakazo/chat-ui/hooks";
import type { ThreadMessage } from "@rakazo/contracts";
import { activeThreadRuns, isRunWorking } from "@rakazo/core";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  toast,
} from "@rakazo/ui-web";
import { Check, Copy, Download, ExternalLink, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { writeClipboard } from "../../../lib/copy-text";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import { usePageVisible } from "../../../lib/use-page-visible";
import type { BroadcastMatrixRow } from "./fanout-parser";
import { broadcastRowsToCsv, broadcastRowsToMarkdown } from "./fanout-parser";

const MAX_POLL_CONCURRENCY = 4;

function extractReplyText(messages: readonly ThreadMessage[], afterSeq?: number): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || msg.role !== "bot") continue;
    if (afterSeq !== undefined && msg.seq <= afterSeq) continue;
    const textParts: string[] = [];
    for (const block of msg.blocks) {
      if (block.kind === "text" && typeof block.text === "string" && block.text.trim()) {
        textParts.push(block.text.trim());
      }
    }
    if (textParts.length > 0) return textParts.join("\n");
  }
  return "";
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await work(items[idx]!);
    }
  });
  await Promise.all(workers);
  return results;
}

function statusPill(status: BroadcastMatrixRow["status"]): { label: string; className: string } {
  switch (status) {
    case "done":
      return {
        label: "Done",
        className: "bg-emerald-500/15 text-emerald-500 ring-1 ring-emerald-500/30",
      };
    case "working":
      return {
        label: "Working",
        className: "bg-cyan-500/15 text-cyan-500 ring-1 ring-cyan-500/30",
      };
    case "error":
      return {
        label: "Error",
        className: "bg-rose-500/15 text-rose-500 ring-1 ring-rose-500/30",
      };
    default:
      return {
        label: "Queued",
        className: "bg-muted text-muted-foreground",
      };
  }
}

/**
 * Live side-by-side Broadcast Results Matrix tracking every targeted bot after a
 * CSV / per-bot fan-out dispatch, with 1-click Markdown copy and CSV export.
 */
export function BroadcastResultsMatrix({
  open,
  onOpenChange,
  initialRows,
  rpc,
  onOpenBot,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialRows: readonly BroadcastMatrixRow[];
  rpc: ReturnType<typeof createSpaceRpc>;
  onOpenBot?: (botId: string, spaceId?: string) => void;
}) {
  const [rows, setRows] = useState<BroadcastMatrixRow[]>(() => [...initialRows]);
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const visible = usePageVisible();
  const inFlightRef = useRef(false);
  const generationRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  useEffect(() => {
    generationRef.current += 1;
    controllerRef.current?.abort();
    inFlightRef.current = false;
    setRefreshing(false);
    setRows([...initialRows]);
  }, [initialRows]);

  useEffect(() => {
    if (!open) {
      controllerRef.current?.abort();
    }
  }, [open]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const hasActive = useMemo(
    () => rows.some((row) => row.status === "queued" || row.status === "working"),
    [rows],
  );
  const pollTick = useNow(open && visible && hasActive ? 3_000 : null);

  const pollStatuses = useCallback(
    async (forceAll = false) => {
      const snapshotRows = rowsRef.current;
      if (inFlightRef.current || snapshotRows.length === 0) return;
      inFlightRef.current = true;
      const gen = generationRef.current;
      const controller = new AbortController();
      controllerRef.current = controller;
      setRefreshing(true);
      try {
        const updates = await mapWithConcurrency(
          snapshotRows,
          MAX_POLL_CONCURRENCY,
          async (row) => {
            if (row.status === "error") return row;
            if (!forceAll && row.status === "done") return row;
            try {
              const snap = await rpc.threads.get(
                { botId: row.botId },
                { context: { spaceId: row.spaceId }, signal: controller.signal },
              );
              const activeRuns = activeThreadRuns(snap);
              const running = activeRuns.some(
                (run) =>
                  isRunWorking(run.status) ||
                  run.status === "waiting_input" ||
                  run.status === "waiting_takeover",
              );
              const reply = extractReplyText(snap.messages, row.dispatchedSeq);
              const failedRun =
                !running &&
                snap.run?.status === "failed" &&
                (!row.runId || snap.run.id === row.runId)
                  ? snap.run
                  : null;
              if (failedRun) {
                return {
                  ...row,
                  status: "error" as const,
                  reply: reply || row.reply,
                  error: failedRun.error || "Run failed",
                };
              }
              return {
                ...row,
                status: running ? ("working" as const) : ("done" as const),
                reply: reply || row.reply,
                error: undefined,
              };
            } catch (error) {
              if (controller.signal.aborted) return row;
              return {
                ...row,
                error: error instanceof Error ? error.message : "Failed to read reply",
              };
            }
          },
        );
        if (!controller.signal.aborted && gen === generationRef.current) {
          setRows(updates);
        }
      } finally {
        if (gen === generationRef.current) {
          inFlightRef.current = false;
          setRefreshing(false);
        }
      }
    },
    [rpc],
  );

  useEffect(() => {
    if (!open || !visible || !hasActive) return;
    void pollStatuses(false);
  }, [open, visible, hasActive, pollTick, pollStatuses]);

  const handleCopyMarkdown = async () => {
    const md = broadcastRowsToMarkdown(rows);
    const ok = await writeClipboard(md);
    if (ok) {
      setCopied(true);
      toast.success("Copied Markdown table to clipboard.");
    } else {
      toast.error("Could not copy Markdown table.");
    }
  };

  const handleExportCsv = () => {
    const csv = broadcastRowsToCsv(rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `bondbot-broadcast-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.csv`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    toast.success("Exported broadcast results CSV.");
  };

  const doneCount = rows.filter((row) => row.status === "done").length;
  const errorCount = rows.filter((row) => row.status === "error").length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="broadcast-results-matrix"
        className="flex max-h-[88vh] flex-col overflow-hidden sm:max-w-5xl"
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pe-6">
            <div>
              <DialogTitle>Broadcast Results Matrix</DialogTitle>
              <DialogDescription className="flex items-center gap-2">
                <span>
                  {doneCount} of {rows.length} completed
                </span>
                {errorCount > 0 ? (
                  <span className="text-rose-500">{errorCount} error(s)</span>
                ) : null}
              </DialogDescription>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={refreshing}
                onClick={() => void pollStatuses(true)}
              >
                <RefreshCw
                  size={13}
                  className={refreshing ? "animate-spin" : undefined}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="broadcast-copy-markdown"
                onClick={() => void handleCopyMarkdown()}
              >
                {copied ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
                <span>Copy Markdown Table</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="broadcast-export-csv"
                onClick={handleExportCsv}
              >
                <Download size={13} aria-hidden="true" />
                <span>Export CSV</span>
              </Button>
            </div>
          </div>
        </DialogHeader>

        <div className="rk-scroll min-h-0 flex-1 overflow-auto rounded-xl border border-border">
          <table className="w-full border-collapse text-start text-body-sm">
            <thead className="sticky top-0 z-10 bg-muted/90 text-caption uppercase tracking-wider text-muted-foreground backdrop-blur-sm">
              <tr>
                <th className="px-3 py-2 text-start font-medium">Bot</th>
                <th className="px-3 py-2 text-start font-medium">Status</th>
                <th className="px-3 py-2 text-start font-medium">Dispatched Prompt</th>
                <th className="px-3 py-2 text-start font-medium">Latest Reply</th>
                {onOpenBot ? <th className="px-3 py-2 text-end font-medium">Open</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {rows.map((row) => {
                const pill = statusPill(row.status);
                return (
                  <tr key={row.botId} data-testid={`broadcast-row-${row.botId}`}>
                    <td className="px-3 py-2.5 align-top font-medium text-foreground">
                      {row.botName}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-caption font-medium ${pill.className}`}
                      >
                        {pill.label}
                      </span>
                    </td>
                    <td className="max-w-xs px-3 py-2.5 align-top text-label text-muted-foreground">
                      <div className="line-clamp-3 whitespace-pre-wrap">{row.prompt}</div>
                    </td>
                    <td className="max-w-md px-3 py-2.5 align-top text-label text-foreground">
                      {row.error ? (
                        <span className="text-rose-500">{row.error}</span>
                      ) : row.reply ? (
                        <div className="line-clamp-5 whitespace-pre-wrap">{row.reply}</div>
                      ) : (
                        <span className="text-muted-foreground">Waiting for reply...</span>
                      )}
                    </td>
                    {onOpenBot ? (
                      <td className="px-3 py-2.5 text-end align-top">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Open ${row.botName}`}
                          onClick={() => {
                            onOpenChange(false);
                            onOpenBot(row.botId, row.spaceId);
                          }}
                        >
                          <ExternalLink size={12} aria-hidden="true" />
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
