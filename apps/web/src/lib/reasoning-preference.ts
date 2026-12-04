import { createStoredPreference } from "./preferences/stored-preference";

export const REASONING_STORAGE_KEY = "rakazo.showReasoning";

/** Off by default for fresh users; preserves a saved "on" choice. */
export function normalizeReasoningEnabled(raw: string | null | undefined): boolean {
  return raw?.trim().toLowerCase() === "on";
}

export const reasoningPreference = createStoredPreference({
  key: REASONING_STORAGE_KEY,
  parse: normalizeReasoningEnabled,
  serialize: (enabled) => (enabled ? "on" : "off"),
});
