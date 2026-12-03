import { Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SettingsSection } from "../shell/shell-overlay-url";
import type { SettingsNavItem } from "./settings-nav";

// Local addition (David, 2026-12-02): search across Settings. Names are listed by hand, so a new
// setting needs a line here to be found. Keep the text equal to what the page shows.
type Entry = { section: SettingsSection; label: string; group?: string; words?: string };

const ENTRIES: Entry[] = [
  { section: "general", label: "Photo", group: "Account", words: "avatar picture profile" },
  { section: "general", label: "Appearance", group: "Preferences", words: "theme dark light mode" },
  {
    section: "general",
    label: "Theme animation",
    group: "Preferences",
    words: "motion pixel backdrop",
  },
  { section: "general", label: "Font", group: "Preferences" },
  {
    section: "general",
    label: "Text size",
    group: "Preferences",
    words: "font bigger smaller zoom",
  },
  { section: "general", label: "Chat colors", group: "Preferences", words: "colours bubbles" },
  { section: "general", label: "Screen backdrop", group: "Preferences" },
  { section: "general", label: "Bot style", group: "Preferences", words: "avatars" },
  { section: "general", label: "Sidebar density", group: "Preferences", words: "compact list" },
  { section: "general", label: "Language", group: "Preferences" },
  { section: "general", label: "Timezone", group: "Preferences", words: "time zone clock" },
  { section: "general", label: "Send with Enter", group: "Chat", words: "keyboard return" },
  { section: "general", label: "Stream replies", group: "Chat" },
  { section: "general", label: "Show tool activity", group: "Chat" },
  { section: "general", label: "Show reasoning", group: "Chat", words: "thinking" },
  { section: "general", label: "Typing effect", group: "Chat" },
  {
    section: "general",
    label: "Notification sounds",
    group: "Notifications",
    words: "sound alert",
  },
  { section: "general", label: "Password", group: "Security", words: "change login" },
  { section: "general", label: "Passkeys", group: "Security", words: "login fingerprint" },
  {
    section: "general",
    label: "BondBot app",
    group: "General",
    words: "version check for updates apk",
  },
  {
    section: "general",
    label: "Check for updates",
    group: "BondBot app",
    words: "version update apk",
  },
  { section: "voice", label: "Voice notes", group: "Voice", words: "record audio" },
  {
    section: "voice",
    label: "Microphone",
    group: "Voice notes",
    words: "mic headset bluetooth input",
  },
  { section: "voice", label: "Provider", group: "Voice", words: "speech" },
  { section: "voice", label: "Speech model", group: "Voice", words: "transcription whisper" },
  { section: "voice", label: "Detect call language automatically", group: "Voice", words: "calls" },
  { section: "models", label: "Main model", group: "Models", words: "llm" },
  { section: "models", label: "Approval model", group: "Models", words: "llm" },
  { section: "models", label: "Computer-use model", group: "Models", words: "llm screen" },
  {
    section: "confirmations",
    label: "Approvals",
    group: "Approvals",
    words: "confirm permission rules",
  },
  { section: "vault", label: "Vault", group: "Vault", words: "logins keys passwords secrets" },
  { section: "memory", label: "Memory", group: "Memory", words: "remember" },
  { section: "vpn", label: "WireGuard files", group: "VPN", words: "upload" },
  { section: "usage", label: "Date range", group: "Usage", words: "cost spend" },
];

const norm = (text: string) => text.toLowerCase();

/** Highlights `label` in the open page once it shows up (pages load their rows a moment late). */
export function revealSetting(label: string) {
  const want = norm(label);
  let tries = 0;
  const timer = window.setInterval(() => {
    tries += 1;
    const root = document.querySelector('[data-testid="settings-scroll"]');
    if (root) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node: Node | null = walker.nextNode();
      while (node) {
        const el = node.parentElement;
        if (el && norm((node.textContent ?? "").trim()) === want) {
          window.clearInterval(timer);
          el.scrollIntoView({ block: "center", behavior: "smooth" });
          const previous = el.style.cssText;
          el.style.cssText +=
            ";background:color-mix(in srgb,var(--primary) 28%,transparent);border-radius:6px;outline:2px solid color-mix(in srgb,var(--primary) 60%,transparent);outline-offset:2px;transition:background .6s,outline-color .6s";
          window.setTimeout(() => {
            el.style.cssText = previous;
          }, 2200);
          return;
        }
        node = walker.nextNode();
      }
    }
    if (tries > 30) window.clearInterval(timer);
  }, 100);
}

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
    const pool: Entry[] = [
      ...items.map((item) => ({
        section: item.id,
        label: item.label,
        group: "Section",
        words: item.description ?? "",
      })),
      ...ENTRIES.filter((entry) => available.has(entry.section)),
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
      .filter((hit): hit is { entry: Entry; score: number } => hit !== null)
      .sort((a, b) => a.score - b.score)
      .slice(0, 8)
      .map((hit) => hit.entry);
  }, [query, items, available]);

  useEffect(() => {
    if (!query) return;
    const close = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setQuery("");
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [query]);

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
                onClick={() => {
                  setQuery("");
                  onPick(entry.section, entry.group === "Section" ? null : entry.label);
                }}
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
