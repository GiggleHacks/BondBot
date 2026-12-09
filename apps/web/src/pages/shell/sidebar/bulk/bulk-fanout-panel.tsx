import { Button, Input, Textarea } from "@rakazo/ui-web";
import { Paperclip, X } from "lucide-react";
import { useRef } from "react";
import type { UploadLimits, ValidatedAttachment } from "../../../../lib/composer/attachment-upload";
import { validateAttachmentFiles } from "../../../../lib/composer/attachment-upload";
import type { FanoutAssignment } from "../../fleet/fanout-dispatch";
import type { ParsedFanoutTable } from "../../fleet/fanout-parser";

const STAGGER_PRESETS = [0, 250, 500, 1000] as const;

export function BulkFanoutPanel({
  rawInput,
  onRawInputChange,
  hasHeaderRow,
  onHasHeaderRowChange,
  template,
  onTemplateChange,
  staggerMs,
  onStaggerMsChange,
  attachments,
  onAttachmentsChange,
  attachmentNotice,
  onAttachmentNotice,
  parsed,
  assignments,
  limits,
  busy,
}: {
  rawInput: string;
  onRawInputChange: (value: string) => void;
  hasHeaderRow: boolean;
  onHasHeaderRowChange: (value: boolean) => void;
  template: string;
  onTemplateChange: (value: string) => void;
  staggerMs: number;
  onStaggerMsChange: (value: number) => void;
  attachments: readonly ValidatedAttachment[];
  onAttachmentsChange: (next: ValidatedAttachment[]) => void;
  attachmentNotice: string | null;
  onAttachmentNotice: (notice: string | null) => void;
  parsed: ParsedFanoutTable;
  assignments: readonly FanoutAssignment[];
  limits?: UploadLimits | null;
  busy: boolean;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const insertToken = (token: string) => {
    const trimmed = template.trimEnd();
    onTemplateChange(trimmed ? `${trimmed} ${token}` : token);
  };

  const variableChips = [
    "{{row}}",
    "{{col1}}",
    "{{bot.name}}",
    "{{index}}",
    ...parsed.headers.slice(0, 6).map((header) => `{{${header}}}`),
  ];

  const handlePickFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const { accepted, skipped } = validateAttachmentFiles({
      files,
      existingCount: attachments.length,
      limits,
      labels: {
        tooMany: (name, max) => `${name}: max ${max} files`,
        tooLarge: (name, size) => `${name}: exceeds ${size}`,
        unsupported: (name) => `${name}: unsupported file type`,
      },
    });
    if (accepted.length > 0) {
      onAttachmentsChange([...attachments, ...accepted]);
    }
    onAttachmentNotice(skipped.length > 0 ? skipped.join(", ") : null);
  };

  return (
    <div className="space-y-3" data-testid="bulk-fanout-panel">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="fanout-rows-input" className="text-label font-medium text-foreground">
            Tasks / URLs (1 per line, or CSV rows)
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-label text-muted-foreground">
            <input
              type="checkbox"
              checked={hasHeaderRow}
              disabled={busy}
              onChange={(event) => onHasHeaderRowChange(event.target.checked)}
              className="rounded border-border"
            />
            <span>First row is CSV header</span>
          </label>
        </div>
        <Textarea
          id="fanout-rows-input"
          data-testid="bulk-fanout-rows-input"
          rows={5}
          value={rawInput}
          disabled={busy}
          onChange={(event) => onRawInputChange(event.target.value)}
          placeholder={"url,company\nhttps://example.com,Acme\nhttps://example.org,Beta"}
          className="font-mono text-label"
        />
        <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
          <span>
            {parsed.rows.length} data row{parsed.rows.length === 1 ? "" : "s"} parsed
          </span>
          {parsed.headers.length > 0 ? <span>Columns: {parsed.headers.join(", ")}</span> : null}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <label htmlFor="fanout-template-input" className="text-label font-medium text-foreground">
            Prompt template
          </label>
          <div className="flex flex-wrap items-center gap-1">
            {variableChips.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={busy}
                onClick={() => insertToken(chip)}
                className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-caption text-foreground transition-colors hover:bg-muted/80"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
        <Textarea
          id="fanout-template-input"
          data-testid="bulk-fanout-template-input"
          rows={3}
          value={template}
          disabled={busy}
          onChange={(event) => onTemplateChange(event.target.value)}
          placeholder="Research {{row}} and summarize key findings for {{bot.name}} (#{{index}})."
          className="text-body-sm"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="fanout-stagger-input" className="text-label font-medium text-foreground">
            Stagger delay (ms between sends)
          </label>
          <div className="flex items-center gap-1.5">
            <Input
              id="fanout-stagger-input"
              data-testid="bulk-fanout-stagger-input"
              type="number"
              min={0}
              max={30000}
              step={50}
              disabled={busy}
              value={String(staggerMs)}
              onChange={(event) =>
                onStaggerMsChange(Math.max(0, Number.parseInt(event.target.value || "0", 10) || 0))
              }
              className="w-24 tabular-nums"
            />
            <div className="flex items-center gap-1">
              {STAGGER_PRESETS.map((ms) => (
                <button
                  key={ms}
                  type="button"
                  disabled={busy}
                  onClick={() => onStaggerMsChange(ms)}
                  className={`rounded-md px-1.5 py-1 text-caption tabular-nums transition-colors ${
                    staggerMs === ms
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {ms}ms
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block text-label font-medium text-foreground">
            Attachments (optional)
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                handlePickFiles(event.target.files);
                event.target.value = "";
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip size={13} aria-hidden="true" />
              <span>Attach files</span>
            </Button>
            {attachments.map((item) => (
              <span
                key={item.id}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-caption text-foreground"
              >
                <span className="max-w-28 truncate">{item.file.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${item.file.name}`}
                  onClick={() =>
                    onAttachmentsChange(attachments.filter((candidate) => candidate.id !== item.id))
                  }
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
          {attachmentNotice ? (
            <p className="text-caption text-amber-500">{attachmentNotice}</p>
          ) : null}
        </div>
      </div>

      {assignments.length > 0 ? (
        <div className="space-y-1.5 rounded-xl border border-border/80 bg-muted/30 p-2.5">
          <div className="text-caption font-medium text-muted-foreground">
            Preview ({assignments.length} bot assignment{assignments.length === 1 ? "" : "s"})
          </div>
          <div className="space-y-1.5">
            {assignments.slice(0, 3).map((assignment) => (
              <div
                key={assignment.bot.id}
                className="rounded-lg bg-background/80 px-2.5 py-1.5 text-label"
              >
                <span className="font-semibold text-foreground">{assignment.bot.name}: </span>
                <span className="text-muted-foreground">{assignment.prompt}</span>
              </div>
            ))}
            {assignments.length > 3 ? (
              <div className="text-caption text-muted-foreground">
                +{assignments.length - 3} more bot(s)
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
