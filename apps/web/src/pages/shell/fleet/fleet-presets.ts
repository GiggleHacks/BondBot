import { readStoredString, writeStoredString } from "../../../lib/preferences/stored-preference";
import type { MultiviewLayout } from "../multiview/multiview-state";

export type FleetGridMode = 2 | 3 | 4 | 9 | 16 | 25;

export type SquadPreset = {
  id: string;
  name: string;
  tileBotIds: string[];
  gridMode: FleetGridMode;
  layout: MultiviewLayout;
  createdAt: string;
};

function presetsStorageKey(spaceId: string): string {
  return `bondbot.multiviewPresets:${spaceId}`;
}

function isValidGridMode(value: unknown): value is FleetGridMode {
  return value === 2 || value === 3 || value === 4 || value === 9 || value === 16 || value === 25;
}

export function readSquadPresets(spaceId: string): SquadPreset[] {
  const raw = readStoredString(presetsStorageKey(spaceId));
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const presets: SquadPreset[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const rec = entry as Record<string, unknown>;
      if (typeof rec.id !== "string" || typeof rec.name !== "string" || !rec.name.trim()) continue;
      const tileBotIds = Array.isArray(rec.tileBotIds)
        ? rec.tileBotIds.filter((id): id is string => typeof id === "string" && id.length > 0)
        : [];
      const gridMode: FleetGridMode = isValidGridMode(rec.gridMode) ? rec.gridMode : 4;
      const layout: MultiviewLayout =
        rec.layout === "chats" || rec.layout === "text" ? rec.layout : "screens";
      presets.push({
        id: rec.id,
        name: rec.name.trim(),
        tileBotIds,
        gridMode,
        layout,
        createdAt: typeof rec.createdAt === "string" ? rec.createdAt : new Date().toISOString(),
      });
    }
    return presets.slice(0, 9);
  } catch {
    return [];
  }
}

export function writeSquadPresets(spaceId: string, presets: readonly SquadPreset[]): void {
  writeStoredString(presetsStorageKey(spaceId), JSON.stringify(presets.slice(0, 9)));
}

export function createSquadPreset(
  spaceId: string,
  input: {
    name: string;
    tileBotIds: readonly string[];
    gridMode: FleetGridMode;
    layout: MultiviewLayout;
  },
): SquadPreset[] {
  const existing = readSquadPresets(spaceId);
  const preset: SquadPreset = {
    id: `squad-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim(),
    tileBotIds: [...input.tileBotIds],
    gridMode: input.gridMode,
    layout: input.layout,
    createdAt: new Date().toISOString(),
  };
  const next = [
    ...existing.filter((item) => item.name.toLowerCase() !== preset.name.toLowerCase()),
    preset,
  ].slice(-9);
  writeSquadPresets(spaceId, next);
  return next;
}

export function deleteSquadPreset(spaceId: string, presetId: string): SquadPreset[] {
  const next = readSquadPresets(spaceId).filter((preset) => preset.id !== presetId);
  writeSquadPresets(spaceId, next);
  return next;
}
