// Runs before first paint, as a file because the app's CSP blocks inline scripts.
(() => {
  const key = "rakazo.uiAppearance";
  // Named themes as [base, palette, page colour]; NAMED_THEMES in @rakazo/ui-tokens is the source.
  const named = {
    corrupted: ["dark", "corrupted", "#050505"],
    void: ["dark", "void", "#030208"],
    abyss: ["dark", "abyss", "#020b14"],
    neon: ["dark", "neon", "#0e0a1a"],
    "proton-mail": ["dark", "proton-mail", "#15141a"],
    monokai: ["dark", "monokai", "#120f16"],
    ebony: ["dark", "ebony", "#000000"],
    whatsapp: ["dark", "whatsapp", "#161717"],
  };
  let preference = "dark";
  try {
    const stored = localStorage.getItem(key);
    if (stored === "dark" || Object.hasOwn(named, stored)) preference = stored;
  } catch {}
  const [base, palette, tinted] = Object.hasOwn(named, preference) ? named[preference] : [];
  const theme = base ?? "dark";
  const root = document.documentElement;
  root.dataset.theme = theme;
  if (palette) root.dataset.palette = palette;
  root.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  const plain = "#0a0a0a";
  if (meta) meta.setAttribute("content", tinted || plain);
  // Optional chat colours and typeface, chosen in Settings on this device.
  try {
    const chatColors = localStorage.getItem("bondbot.chatColors");
    // Retired palettes, and the earlier on/off switch's "on", all now read as Spectrum.
    if (
      [
        "on",
        "quiet",
        "sleek",
        "midnight",
        "belge",
        "monokai",
        "steel",
        "cobalt",
        "glacier",
        "carbon",
        "mint",
      ].includes(chatColors)
    )
      root.dataset.chatColors = "spectrum";
    else if (
      [
        "spectrum",
        "spectrum-pastel",
        "spectrum-neon",
        "spectrum-tactical",
        "spectrum-cobalt",
        "spectrum-ember",
        "spectrum-matrix",
        "spectrum-proton",
        "spectrum-monokai",
        "spectrum-ebony",
        "spectrum-whatsapp",
      ].includes(chatColors)
    )
      root.dataset.chatColors = chatColors;
    // The earlier terminal font switch became the mono choice.
    if (localStorage.getItem("bondbot.terminalFont") === "on") {
      if (!localStorage.getItem("bondbot.font")) localStorage.setItem("bondbot.font", "mono");
      localStorage.removeItem("bondbot.terminalFont");
    }
    const font = localStorage.getItem("bondbot.font");
    if (["inter", "geist", "serif", "rounded", "mono"].includes(font)) root.dataset.font = font;
    if (localStorage.getItem("bondbot.textSize") === "large") root.dataset.textSize = "large";
  } catch {}
  // macOS draws regular text at 420 (see --font-weight-normal); iPads report a Mac platform too.
  const nav = typeof navigator === "object" ? navigator : undefined;
  if (nav && /^Mac/.test(nav.platform || "") && !(nav.maxTouchPoints > 1)) {
    document.documentElement.dataset.os = "mac";
  }
})();
