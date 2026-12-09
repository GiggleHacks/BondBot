import { Input } from "@rakazo/ui-web";
import { Pencil } from "lucide-react";
import { useRef, useState } from "react";

export function InlineProfileField({
  label,
  editLabel,
  value,
  maxLength,
  className,
  onCommit,
}: {
  label: string;
  editLabel: string;
  value: string;
  maxLength: number;
  className: string;
  onCommit: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  function commit() {
    if (cancelled.current) return;
    setEditing(false);
    if (draft.trim() !== value.trim()) onCommit(draft);
  }
  return editing ? (
    <Input
      autoFocus
      aria-label={label}
      value={draft}
      maxLength={maxLength}
      className={`h-auto rounded-lg border-ring bg-background px-2 py-0.5 text-left shadow-none ring-2 ring-ring/30 ${className}`}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) {
          if (event.key === "Escape") event.stopPropagation();
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        }
        if (event.key === "Escape") {
          cancelled.current = true;
          setEditing(false);
        }
      }}
    />
  ) : (
    <button
      type="button"
      aria-label={editLabel}
      title={editLabel}
      className={`group -ms-1.5 inline-flex min-w-0 max-w-full cursor-pointer items-center justify-start gap-1.5 break-words rounded-lg px-1.5 py-0.5 outline-none transition-colors hover:bg-accent/70 hover:ring-1 hover:ring-border focus-visible:ring-2 focus-visible:ring-ring ${className}`}
      onClick={() => {
        cancelled.current = false;
        setDraft(value);
        setEditing(true);
      }}
    >
      <span className="min-w-0 break-words">{value}</span>
      <Pencil
        className="size-3.5 shrink-0 text-muted-foreground opacity-70 transition-opacity group-hover:opacity-100"
        aria-hidden="true"
      />
    </button>
  );
}
