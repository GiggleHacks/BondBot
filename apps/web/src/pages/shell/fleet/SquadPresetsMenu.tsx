import { Button, Input, Popover, PopoverContent, PopoverTrigger, toast } from "@rakazo/ui-web";
import { Bookmark, Check, Trash2 } from "lucide-react";
import { useState } from "react";
import { useEventListener } from "../../../lib/use-event-listener";
import type { MultiviewLayout } from "../multiview/multiview-state";
import { isEditableTarget } from "../shell-shortcuts";
import type { FleetGridMode, SquadPreset } from "./fleet-presets";
import { createSquadPreset, deleteSquadPreset, readSquadPresets } from "./fleet-presets";

/**
 * Saved Multiview Squad Presets popover + Alt+1..9 switcher, persisted per Space in localStorage.
 */
export function SquadPresetsMenu({
  spaceId,
  tileBotIds,
  gridMode,
  layout,
  onApplyPreset,
}: {
  spaceId: string;
  tileBotIds: readonly string[];
  gridMode: FleetGridMode;
  layout: MultiviewLayout;
  onApplyPreset: (preset: SquadPreset) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [presets, setPresets] = useState<SquadPreset[]>(() => readSquadPresets(spaceId));
  const [syncedSpace, setSyncedSpace] = useState(spaceId);
  if (syncedSpace !== spaceId) {
    setSyncedSpace(spaceId);
    setPresets(readSquadPresets(spaceId));
  }

  useEventListener(window, "keydown", (event) => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (isEditableTarget(event.target)) return;
    const digit = Number.parseInt(event.key, 10);
    if (!Number.isInteger(digit) || digit < 1 || digit > 9) return;
    const target = presets[digit - 1];
    if (!target) return;
    event.preventDefault();
    onApplyPreset(target);
    toast.success(`Switched to squad "${target.name}".`);
  });

  function handleSave() {
    const trimmed = name.trim();
    if (!trimmed) return;
    const updated = createSquadPreset(spaceId, {
      name: trimmed,
      tileBotIds,
      gridMode,
      layout,
    });
    setPresets(updated);
    setName("");
    toast.success(`Saved squad preset "${trimmed}".`);
  }

  function handleDelete(presetId: string) {
    setPresets(deleteSquadPreset(spaceId, presetId));
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-testid="multiview-squad-presets-trigger"
            className="gap-1 rounded-full text-muted-foreground hover:text-foreground"
            title="Saved squad presets (Alt+1..9)"
          />
        }
      >
        <Bookmark size={12} aria-hidden="true" />
        <span className="hidden lg:inline">Squads</span>
        {presets.length > 0 ? (
          <span className="rounded-full bg-muted px-1.5 text-caption tabular-nums">
            {presets.length}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-2 p-2.5">
        <div className="flex items-center justify-between text-label font-semibold text-foreground">
          <span>Saved Squad Presets</span>
          <span className="text-caption font-normal text-muted-foreground">Alt+1..9</span>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            handleSave();
          }}
          className="flex items-center gap-1.5"
        >
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Trading Squad, Research 4"
            aria-label="Squad preset name"
            className="min-w-0 flex-1 text-label"
          />
          <Button type="submit" size="xs" disabled={!name.trim()}>
            Save
          </Button>
        </form>

        {presets.length === 0 ? (
          <p className="py-2 text-center text-label text-muted-foreground">
            Save the current bot grid to switch squads in 1 click or with Alt+1..9.
          </p>
        ) : (
          <div className="max-h-56 space-y-1 overflow-y-auto">
            {presets.map((preset, index) => (
              <div
                key={preset.id}
                className="flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 hover:bg-muted/60"
              >
                <button
                  type="button"
                  onClick={() => {
                    onApplyPreset(preset);
                    setOpen(false);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 text-start"
                >
                  <kbd className="rounded bg-muted px-1 py-0.5 font-mono text-caption text-muted-foreground">
                    Alt+{index + 1}
                  </kbd>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-label font-medium text-foreground">
                      {preset.name}
                    </div>
                    <div className="flex items-center gap-1.5 text-caption text-muted-foreground">
                      <span>{preset.gridMode} tiles</span>
                      <span className="capitalize">{preset.layout}</span>
                    </div>
                  </div>
                  <Check
                    size={12}
                    className="shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100"
                  />
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Delete preset ${preset.name}`}
                  onClick={() => handleDelete(preset.id)}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 size={12} aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
