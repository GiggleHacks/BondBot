// Runs before first paint, as a file because the app's CSP blocks inline scripts.
(() => {
  const key = "rakazo.uiAppearance";
  let preference = "system";
  try {
    const stored = localStorage.getItem(key);
    if (["system", "light", "dark", "dark-gray", "dark-blue", "dark-purple"].includes(stored))
      preference = stored;
  } catch {}
  const systemLight =
    typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches;
  const theme =
    preference === "system"
      ? systemLight
        ? "light"
        : "dark"
      : preference === "light"
        ? "light"
        : "dark";
  const palette = { "dark-gray": "gray", "dark-blue": "blue", "dark-purple": "purple" }[preference];
  const root = document.documentElement;
  root.dataset.theme = theme;
  if (palette) root.dataset.palette = palette;
  root.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  const tinted = { gray: "#111111", blue: "#0b1220", purple: "#16141c" }[palette];
  const plain = theme === "light" ? "#ffffff" : "#0a0a0a";
  if (meta) meta.setAttribute("content", tinted || plain);
  // Optional chat colours and typeface, chosen in Settings on this device.
  try {
    const chatColors = localStorage.getItem("bondbot.chatColors");
    // Retired palettes, and the earlier on/off switch's "on", all now read as Steel.
    if (["on", "quiet", "sleek", "midnight", "belge", "monokai"].includes(chatColors))
      root.dataset.chatColors = "steel";
    else if (["steel", "cobalt", "glacier", "carbon", "mint"].includes(chatColors))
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
