import type { SettingsSection } from "../shell/shell-overlay-url";

// Local addition (David, 2026-12-02): search across Settings. Names are listed by hand, so a new
// setting needs a line here to be found. Keep the text equal to what the page shows.
export type SettingsSearchEntry = {
  section: SettingsSection;
  label: string;
  group?: string;
  words?: string;
  /** Shown only inside the Android app, the one place the setting exists. */
  androidApp?: boolean;
};

export const SETTINGS_SEARCH_ENTRIES: SettingsSearchEntry[] = [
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
    label: "Play sounds while bots work",
    group: "Notifications",
    words: "notification sounds alert",
  },
  { section: "general", label: "Password", group: "Security", words: "change login" },
  { section: "general", label: "Passkeys", group: "Security", words: "login fingerprint" },
  {
    section: "general",
    label: "BondBot app",
    group: "General",
    words: "version check for updates apk",
    androidApp: true,
  },
  {
    section: "general",
    label: "Check for updates",
    group: "BondBot app",
    words: "version update apk",
    androidApp: true,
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

export const norm = (text: string) => text.toLowerCase();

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
