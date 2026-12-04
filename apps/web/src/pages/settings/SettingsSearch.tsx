import { Search, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useEventListener } from "../../lib/use-event-listener";
import type { SettingsSection } from "../shell/shell-overlay-url";
import type { SettingsNavItem } from "./settings-nav";
import type { SettingsSearchEntry } from "./settings-search-entries";
import { norm, SETTINGS_SEARCH_ENTRIES } from "./settings-search-entries";

export { revealSetting } from "./settings-search-entries";

export function SettingsSearch({
  items,
  onPick,
}: {
  items: SettingsNavItem[];
  onPick: (section: SettingsSection, label: string | null) => void;
}) {
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const available = useMemo(() => new Set(items.map((item) => item.id)), [items]);
  const results = useMemo(() => {
    const words = norm(query).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const inAndroidApp = "BondBotNative" in window;
    // A setting named like its section is that section: one row, found by either's words.
    const sameAsSection = (entry: SettingsSearchEntry) =>
      items.some((item) => item.id === entry.section && item.label === entry.label);
    const pool: SettingsSearchEntry[] = [
      ...items.map((item) => ({
        section: item.id,
        label: item.label,
        group: "Section",
        words: `${item.description ?? ""} ${
          SETTINGS_SEARCH_ENTRIES.find(
            (entry) => entry.section === item.id && entry.label === item.label,
          )?.words ?? ""
        }`,
      })),
      ...SETTINGS_SEARCH_ENTRIES.filter(
        (entry) =>
          available.has(entry.section) &&
          !sameAsSection(entry) &&
          (!entry.androidApp || inAndroidApp),
      ),
    ];
    return pool
      .map((entry) => {
        const label = norm(entry.label);
        const hay = `${label} ${norm(entry.group ?? "")} ${norm(entry.words ?? "")}`;
        if (!words.every((word) => hay.includes(word))) return null;
        const score = words.every((word) => label.startsWith(word))
          ? 0
          : label.includes(words[0] ?? "")
            ? 1
            : 2;
        return { entry, score };
      })
      .filter((hit): hit is { entry: SettingsSearchEntry; score: number } => hit !== null)
      .sort((a, b) => a.score - b.score)
      .slice(0, 8)
      .map((hit) => hit.entry);
  }, [query, items, available]);

  useEventListener(query ? document : null, "pointerdown", (event) => {
    if (!box.current?.contains(event.target as Node)) setQuery("");
  });
  const pick = (entry: SettingsSearchEntry) => {
    setQuery("");
    onPick(entry.section, entry.group === "Section" ? null : entry.label);
  };

  return (
    <div
      ref={box}
      className="relative shrink-0 px-6 pb-3 pt-3 sm:px-8"
      data-testid="settings-search"
    >
      <Search
        className="pointer-events-none absolute start-9 top-1/2 size-4 -translate-y-1/2 text-muted-foreground sm:start-11"
        aria-hidden="true"
      />
      <input
        type="search"
        name="settings-search"
        value={query}
        placeholder="Search settings"
        aria-label="Search settings"
        autoComplete="off"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && query) {
            event.preventDefault();
            event.stopPropagation();
            event.nativeEvent.stopImmediatePropagation();
            setQuery("");
          } else if (event.key === "Enter" && results[0]) {
            event.preventDefault();
            pick(results[0]);
          }
        }}
        className="h-9 w-full rounded-lg border border-border bg-background ps-9 pe-9 text-body text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
      />
      {query ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => setQuery("")}
          className="absolute end-9 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:text-foreground sm:end-11"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      ) : null}
      {query ? (
        <div
          role="listbox"
          className="absolute inset-x-6 top-full z-20 max-h-[60vh] overflow-y-auto rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-lg sm:inset-x-8"
        >
          {results.length ? (
            results.map((entry) => (
              <button
                key={`${entry.section}:${entry.label}`}
                type="button"
                role="option"
                aria-selected={false}
                data-testid="settings-search-result"
                onClick={() => pick(entry)}
                className="flex w-full flex-col items-start rounded-lg px-3 py-2 text-start hover:bg-accent"
              >
                <span className="text-body text-foreground">{entry.label}</span>
                <span className="text-body-sm text-muted-foreground">
                  {entry.group === "Section"
                    ? "Section"
                    : `${sectionName(items, entry.section)} › ${entry.group ?? ""}`}
                </span>
              </button>
            ))
          ) : (
            <p className="px-3 py-3 text-body-sm text-muted-foreground">
              Nothing found for “{query}”.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

function sectionName(items: SettingsNavItem[], id: SettingsSection): string {
  return items.find((item) => item.id === id)?.label ?? id;
}
