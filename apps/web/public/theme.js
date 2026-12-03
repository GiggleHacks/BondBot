// Runs before first paint, as a file because the app's CSP blocks inline scripts.
(() => {
  const key = "rakazo.uiAppearance";
  // Named themes as [base, palette, page colour]; NAMED_THEMES in @rakazo/ui-tokens is the source.
  const named = {
    corrupted: ["dark", "corrupted", "#050505"],
    void: ["dark", "void", "#030208"],
    abyss: ["dark", "abyss", "#020b14"],
    whiteout: ["light", "whiteout", "#e3edf5"],
    black: ["dark", "black", "#000000"],
    "dark-gray": ["dark", "gray", "#222327"],
    "dark-blue": ["dark", "blue", "#0b1220"],
    "dark-purple": ["dark", "purple", "#150f22"],
    forest: ["dark", "forest", "#0b1510"],
    ocean: ["dark", "ocean", "#061519"],
    ember: ["dark", "ember", "#16100c"],
    merlot: ["dark", "merlot", "#180b10"],
    neon: ["dark", "neon", "#0e0a1a"],
    paper: ["light", "paper", "#f7f1e5"],
    sky: ["light", "sky", "#f3f7fc"],
    blossom: ["light", "blossom", "#fcf3f6"],
  };
  let preference = "system";
  try {
    const stored = localStorage.getItem(key);
    if (stored === "light" || stored === "dark" || Object.hasOwn(named, stored))
      preference = stored;
  } catch {}
  const systemLight =
    typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches;
  const [base, palette, tinted] = Object.hasOwn(named, preference) ? named[preference] : [];
  const theme = base ?? (preference === "system" ? (systemLight ? "light" : "dark") : preference);
  const root = document.documentElement;
  root.dataset.theme = theme;
  if (palette) root.dataset.palette = palette;
  root.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  const plain = theme === "light" ? "#ffffff" : "#0a0a0a";
  if (meta) meta.setAttribute("content", tinted || plain);
  // Optional chat colours and typeface, chosen in Settings on this device.
  try {
    const chatColors = localStorage.getItem("bondbot.chatColors");
    // Retired palettes, and the earlier on/off switch's "on", all now read as Steel.
    if (["on", "quiet", "sleek", "midnight", "belge", "monokai"].includes(chatColors))
      root.dataset.chatColors = "steel";
    else if (["spectrum", "steel", "cobalt", "glacier", "carbon", "mint"].includes(chatColors))
      root.dataset.chatColors = chatColors;
    // The earlier terminal font switch became the mono choice.
    if (localStorage.getItem("bondbot.terminalFont") === "on") {
      if (!localStorage.getItem("bondbot.font")) localStorage.setItem("bondbot.font", "mono");
      localStorage.removeItem("bondbot.terminalFont");
    }
    const font = localStorage.getItem("bondbot.font");
    if (font) root.dataset.font = font;
    if (localStorage.getItem("bondbot.textSize") === "large") root.dataset.textSize = "large";
  } catch {}
  // macOS draws regular text at 420 (see --font-weight-normal); iPads report a Mac platform too.
  const nav = typeof navigator === "object" ? navigator : undefined;
  if (nav && /^Mac/.test(nav.platform || "") && !(nav.maxTouchPoints > 1)) {
    document.documentElement.dataset.os = "mac";
  }
})();
