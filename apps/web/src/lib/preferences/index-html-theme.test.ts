import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NAMED_THEMES, webDarkTokens, webTokensForAppearance } from "@rakazo/ui-tokens";
import { describe, expect, it } from "vitest";
import { parseChatPalette } from "./chat-style-prefs";

// index.html sets theme-color before any module loads, so it cannot import the
// tokens; this pins its fallbacks to the web palette instead.
describe("index.html theme bootstrap", () => {
  const read = (relative: string) =>
    readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
  const html = read("../../../index.html");
  const script = read("../../../public/theme.js");

  it("uses the web dark background token for theme-color", () => {
    expect(html).toContain(
      `<meta name="theme-color" content="${webDarkTokens.background.toLowerCase()}" />`,
    );
    expect(script).toContain(`const plain = "${webDarkTokens.background.toLowerCase()}";`);
  });

  it.each(Object.entries(NAMED_THEMES))(
    "paints the %s theme with its base, palette and page colour",
    (preference, { base, palette }) => {
      const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
      const meta = {
        content: "",
        setAttribute: (_: string, value: string) => (meta.content = value),
      };
      const run = new Function("document", "navigator", "localStorage", "matchMedia", script);
      run(
        { documentElement: root, querySelector: () => meta },
        { platform: "Linux x86_64", maxTouchPoints: 0 },
        { getItem: (key: string) => (key === "rakazo.uiAppearance" ? preference : null) },
        () => ({ matches: base === "dark" }),
      );
      expect(root.dataset).toMatchObject({ theme: base, palette });
      expect(meta.content).toBe(webTokensForAppearance(base, palette).background.toLowerCase());
    },
  );

  it("loads the bootstrap as a file so the CSP needs no inline scripts", () => {
    expect(html).toContain('<script src="/theme.js"></script>');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
  });

  it.each([
    ["MacIntel", 0, "mac"],
    ["MacIntel", 5, undefined],
    ["Win32", 0, undefined],
    ["Linux x86_64", 0, undefined],
  ] as const)("flags macOS (%s, %i touch points) for its regular weight", (platform, touch, os) => {
    const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
    const run = new Function("document", "navigator", "localStorage", "matchMedia", script);
    run(
      { documentElement: root, querySelector: () => null },
      { platform, maxTouchPoints: touch },
      { getItem: () => null },
      () => ({ matches: false }),
    );
    expect(root.dataset.os).toBe(os);
  });

  it.each([
    "on",
    "monokai",
    "steel",
    "mint",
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
    null,
  ])("paints a saved chat palette (%s) the way the preference reads it", (saved) => {
    const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
    const run = new Function("document", "navigator", "localStorage", "matchMedia", script);
    run(
      { documentElement: root, querySelector: () => null },
      { platform: "Linux x86_64", maxTouchPoints: 0 },
      { getItem: (key: string) => (key === "bondbot.chatColors" ? saved : null) },
      () => ({ matches: false }),
    );
    const palette = parseChatPalette(saved);
    expect(root.dataset.chatColors).toBe(palette === "off" ? undefined : palette);
  });

  it("raises regular text to 420 only on macOS", () => {
    const css = read("../../../../../packages/ui-web/src/styles.css");
    expect(css).toMatch(/:root\[data-os="mac"\] \{\s*--font-weight-normal: 420;\s*\}/);
    expect(read("../../styles.css")).toContain("font-weight: var(--font-weight-normal);");
  });
});
