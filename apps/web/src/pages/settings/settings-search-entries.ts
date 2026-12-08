import type { SettingsSection } from "../shell/shell-overlay-url";

// Local addition (BondBot, 2026-12-02): search across Settings. Names are listed by hand, so a new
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
  { section: "general", label: "Appearance", group: "Preferences", words: "theme dark mode" },
  { section: "general", label: "Bot style", group: "Preferences", words: "avatars" },
  { section: "general", label: "Sidebar density", group: "Preferences", words: "compact list" },
  { section: "general", label: "Language", group: "Preferences" },
  { section: "general", label: "Timezone", group: "Preferences", words: "time zone clock" },
  { section: "general", label: "Send with Enter", group: "Chat", words: "keyboard return" },
  { section: "general", label: "Model picker in chat", group: "Chat", words: "llm composer" },
  { section: "general", label: "Stream replies", group: "Chat" },
  { section: "general", label: "Show tool activity", group: "Chat" },
  { section: "general", label: "Password", group: "Security", words: "change login" },
  { section: "general", label: "Passkeys", group: "Security", words: "login fingerprint" },
  // BondBot tab entries
  {
    section: "bondbot",
    label: "Theme",
    group: "BondBot",
    words: "appearance dark corrupted void abyss neon proton mail whatsapp animated",
  },
  {
    section: "bondbot",
    label: "Turn all off",
    group: "BondBot",
    words: "turn all on master toggle all features effects enable disable",
  },
  {
    section: "bondbot",
    label: "Model switch wave",
    group: "BondBot",
    words: "model change animation pixel effect",
  },
  {
    section: "bondbot",
    label: "Multiview",
    group: "BondBot",
    words: "workspace multi view tiles grid drag",
  },
  {
    section: "bondbot",
    label: "Docked screen",
    group: "BondBot",
    words: "screen docked above chat split view monitor dock",
  },
  {
    section: "bondbot",
    label: "Connection bars",
    group: "BondBot",
    words: "signal bars ping status latency offline",
  },
  {
    section: "bondbot",
    label: "Server stats",
    group: "BondBot",
    words: "sidebar cpu ram memory ping host",
  },
  {
    section: "bondbot",
    label: "Connect apps button",
    group: "BondBot",
    words: "integrations sidebar footer shortcut logos",
  },
  {
    section: "bondbot",
    label: "Stop all",
    group: "BondBot",
    words: "button halt cancel running bots",
  },
  {
    section: "bondbot",
    label: "Large uploads",
    group: "BondBot",
    words: "big file upload 10 gib chunk video",
  },
  {
    section: "bondbot",
    label: "Voice notes",
    group: "BondBot",
    words: "recorder tap hold to talk mic audio record",
  },
  {
    section: "bondbot",
    label: "Timezone prompt",
    group: "BondBot",
    words: "time zone switch ask device clock",
  },
  {
    section: "bondbot",
    label: "Show reasoning",
    group: "BondBot",
    words: "thinking thoughts",
  },
  {
    section: "bondbot",
    label: "Typing effect",
    group: "BondBot",
    words: "typewriter animation burst",
  },
  {
    section: "bondbot",
    label: "Fold long messages",
    group: "BondBot",
    words: "sent collapse show more",
  },
  {
    section: "bondbot",
    label: "Chat colors",
    group: "BondBot",
    words: "human bot bubble text background custom telegram imessage whatsapp preview",
  },
  {
    section: "bondbot",
    label: "Screen backdrop",
    group: "BondBot",
    words: "neuron dots computer bars",
  },
  {
    section: "bondbot",
    label: "Theme animation",
    group: "BondBot",
    words: "motion pixel backdrop corrupted void abyss",
  },
  {
    section: "bondbot",
    label: "Syntax & tool colors",
    group: "BondBot",
    words:
      "colours spectrum pastel neon tactical cobalt ember matrix proton mail monokai ebony whatsapp",
  },
  { section: "bondbot", label: "Font", group: "BondBot", words: "typeface mono serif" },
  {
    section: "bondbot",
    label: "Text size",
    group: "BondBot",
    words: "font bigger smaller zoom",
  },
  {
    section: "bondbot",
    label: "Play sounds while bots work",
    group: "Sounds",
    words: "notification sounds alert audio preview",
  },
  {
    section: "bondbot",
    label: "Message sent",
    group: "Sounds",
    words: "sound audio preview",
  },
  {
    section: "bondbot",
    label: "Bot thinking",
    group: "Sounds",
    words: "radar blip numbers station tritone cluster sound preview",
  },
  {
    section: "bondbot",
    label: "Bot typing",
    group: "Sounds",
    words: "pin drop sound preview",
  },
  {
    section: "bondbot",
    label: "Tool activity",
    group: "Sounds",
    words: "working sound preview",
  },
  {
    section: "bondbot",
    label: "Needs attention",
    group: "Sounds",
    words: "alert sound preview",
  },
  {
    section: "bondbot",
    label: "Error",
    group: "Sounds",
    words: "alert sound preview",
  },
  {
    section: "bondbot",
    label: "BondBot app",
    group: "BondBot",
    words: "version check for updates apk",
    androidApp: true,
  },
  {
    section: "bondbot",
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
