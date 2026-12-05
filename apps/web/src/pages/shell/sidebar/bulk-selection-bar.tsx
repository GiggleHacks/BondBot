import { Button } from "@rakazo/ui-web";
import { CheckSquare, Cpu, Send, X } from "lucide-react";

/** Compact bar in the sidebar when bots are selected or Select mode is active. */
export function BulkSelectionBar({
  selectedCount,
  totalCount,
  onSelectAll,
  onClear,
  onChangeModel,
  onSendPrompt,
}: {
  selectedCount: number;
  totalCount: number;
  onSelectAll: () => void;
  onClear: () => void;
  onChangeModel: () => void;
  onSendPrompt: () => void;
}) {
  const allSelected = totalCount > 0 && selectedCount >= totalCount;

  return (
    <div
      data-testid="bulk-selection-bar"
      className="mx-2.5 mb-2 flex flex-col gap-1.5 rounded-xl border border-primary/30 bg-primary/8 px-2.5 py-2"
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className="truncate text-label font-medium text-foreground tabular-nums">
          {selectedCount > 0 ? `${selectedCount} selected` : "Select bots"}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {totalCount > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-testid="bulk-select-all"
              onClick={allSelected ? onClear : onSelectAll}
              className="h-6 px-1.5 text-label"
            >
              <CheckSquare className="size-3.5" aria-hidden="true" />
              <span>{allSelected ? "None" : "All"}</span>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Clear selection"
            data-testid="bulk-selection-clear"
            onClick={onClear}
            className="size-6"
          >
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <Button
          type="button"
          variant="secondary"
          size="xs"
          disabled={selectedCount === 0}
          data-testid="bulk-bar-change-model"
          onClick={onChangeModel}
          className="justify-center"
        >
          <Cpu className="size-3.5" aria-hidden="true" />
          <span className="truncate">Model</span>
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="xs"
          disabled={selectedCount === 0}
          data-testid="bulk-bar-send-prompt"
          onClick={onSendPrompt}
          className="justify-center"
        >
          <Send className="size-3.5" aria-hidden="true" />
          <span className="truncate">Prompt</span>
        </Button>
      </div>
    </div>
  );
}
