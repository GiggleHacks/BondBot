// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseChatPalette } from "./chat-style-prefs";

// jsdom swaps in its own URL class, so paths are joined as strings.
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (relative: string) => readFileSync(path.join(here, relative), "utf8");

/** Each style rule's full selector, with its nesting written out. */
function selectors(css: string): string[] {
  const found: string[] = [];
  const open: string[] = [];
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, prelude = "", brace] of bare.matchAll(/([^{};]*)([{};])/g)) {
    if (brace === "}") open.pop();
    if (brace !== "{") continue;
    const parent = open.at(-1);
    const own = prelude.trim();
    const full = !parent
      ? own
      : own.includes("&")
        ? own.replaceAll("&", `:is(${parent})`)
        : `:is(${parent}) ${own}`;
    open.push(full);
    found.push(full);
  }
  return found;
}

describe("the Spectrum chat colours", () => {
  it("draws tool blocks in a Spectrum preview and not in another palette's", () => {
    const css = read("../../styles/chat-spectrum.css");
    const rules = selectors(css).filter((selector) => selector.includes("[data-tool-kind]"));
    const drawn = (page: string, preview: string | null) => {
      document.documentElement.dataset.chatColors = page;
      document.body.innerHTML = preview
        ? `<div data-testid="chat-style-preview" data-chat-colors="${preview}"><div data-tool-kind="shell"></div></div>`
        : '<div data-tool-kind="shell"></div>';
      const row = document.querySelector("[data-tool-kind]")!;
      return rules.some((selector) => row.matches(selector));
    };
    expect(drawn("spectrum", null)).toBe(true);
    expect(drawn("spectrum-pastel", null)).toBe(true);
    expect(drawn("spectrum-neon", null)).toBe(true);
    expect(drawn("spectrum-tactical", null)).toBe(true);
    expect(drawn("spectrum-cobalt", null)).toBe(true);
    expect(drawn("spectrum-ember", null)).toBe(true);
    expect(drawn("spectrum-matrix", null)).toBe(true);
    expect(drawn("spectrum-proton", null)).toBe(true);
    expect(drawn("spectrum-monokai", null)).toBe(true);
    expect(drawn("spectrum-ebony", null)).toBe(true);
    expect(drawn("spectrum-whatsapp", null)).toBe(true);
    expect(drawn("off", "spectrum")).toBe(true);
    expect(drawn("off", "spectrum-pastel")).toBe(true);
    expect(drawn("off", "spectrum-neon")).toBe(true);
    expect(drawn("off", "spectrum-tactical")).toBe(true);
    expect(drawn("off", "spectrum-cobalt")).toBe(true);
    expect(drawn("off", "spectrum-ember")).toBe(true);
    expect(drawn("off", "spectrum-matrix")).toBe(true);
    expect(drawn("off", "spectrum-proton")).toBe(true);
    expect(drawn("off", "spectrum-monokai")).toBe(true);
    expect(drawn("off", "spectrum-ebony")).toBe(true);
    expect(drawn("off", "spectrum-whatsapp")).toBe(true);
    expect(drawn("spectrum", "off")).toBe(false);
  });

  it("still answers the pointer on a block that is a button", () => {
    const hover = selectors(read("../../styles/chat-spectrum.css"))
      .filter((selector) => selector.includes(":hover"))
      .map((selector) => selector.replaceAll(":hover", ""));
    document.documentElement.dataset.chatColors = "spectrum";
    document.body.innerHTML = '<button data-chat-block="files"></button>';
    const button = document.querySelector("button")!;
    expect(hover.some((selector) => button.matches(selector))).toBe(true);
  });

  it("reads back all Spectrum variations and migrates retired palettes", () => {
    expect(parseChatPalette("spectrum")).toBe("spectrum");
    expect(parseChatPalette("spectrum-pastel")).toBe("spectrum-pastel");
    expect(parseChatPalette("spectrum-neon")).toBe("spectrum-neon");
    expect(parseChatPalette("spectrum-tactical")).toBe("spectrum-tactical");
    expect(parseChatPalette("spectrum-cobalt")).toBe("spectrum-cobalt");
    expect(parseChatPalette("spectrum-ember")).toBe("spectrum-ember");
    expect(parseChatPalette("spectrum-matrix")).toBe("spectrum-matrix");
    expect(parseChatPalette("spectrum-proton")).toBe("spectrum-proton");
    expect(parseChatPalette("spectrum-monokai")).toBe("spectrum-monokai");
    expect(parseChatPalette("spectrum-ebony")).toBe("spectrum-ebony");
    expect(parseChatPalette("spectrum-whatsapp")).toBe("spectrum-whatsapp");
    expect(parseChatPalette("steel")).toBe("spectrum");
  });

  it.each([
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
  ])("paints %s from the first frame after a reload", (palette) => {
    const script = read("../../../public/theme.js");
    const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
    const run = new Function("document", "navigator", "localStorage", "matchMedia", script);
    run(
      { documentElement: root, querySelector: () => null },
      { platform: "Linux x86_64", maxTouchPoints: 0 },
      { getItem: (key: string) => (key === "bondbot.chatColors" ? palette : null) },
      () => ({ matches: false }),
    );
    expect(root.dataset.chatColors).toBe(palette);
  });
});
