import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ColorTokens } from "./index.js";
import {
  botColors,
  cssVariableName,
  darkTokens,
  lightTokens,
  NAMED_THEMES,
  normalizeAppearancePreference,
  paletteForPreference,
  persistAppearancePreference,
  renderTokensCss,
  resolveAppearance,
  resolveAppearancePreference,
  tokensForAppearance,
  UI_APPEARANCE_STORAGE_KEY,
  webDarkOverrides,
  webDarkTokens,
  webLightOverrides,
  webLightTokens,
  webTokensForAppearance,
} from "./index.js";

describe("appearance preference", () => {
  it("defaults unknown or retired values to dark", () => {
    expect(normalizeAppearancePreference(null)).toBe("dark");
    expect(normalizeAppearancePreference("nope")).toBe("dark");
    expect(normalizeAppearancePreference("system")).toBe("dark");
    expect(normalizeAppearancePreference("light")).toBe("dark");
    expect(normalizeAppearancePreference("dark")).toBe("dark");
  });

  it("resolves a named theme to its base with its palette", () => {
    expect(normalizeAppearancePreference("corrupted")).toBe("corrupted");
    expect(normalizeAppearancePreference("void")).toBe("void");
    expect(normalizeAppearancePreference("abyss")).toBe("abyss");
    expect(normalizeAppearancePreference("neon")).toBe("neon");
    expect(normalizeAppearancePreference("proton-mail")).toBe("proton-mail");
    expect(normalizeAppearancePreference("monokai")).toBe("monokai");
    expect(normalizeAppearancePreference("ebony")).toBe("ebony");
    expect(normalizeAppearancePreference("whatsapp")).toBe("whatsapp");
    expect(resolveAppearance("dark")).toBe("dark");
    expect(resolveAppearance("abyss", "light")).toBe("dark");
    expect(paletteForPreference("abyss")).toBe("abyss");
    expect(paletteForPreference("neon")).toBe("neon");
    expect(paletteForPreference("proton-mail")).toBe("proton-mail");
    expect(paletteForPreference("monokai")).toBe("monokai");
    expect(paletteForPreference("ebony")).toBe("ebony");
    expect(paletteForPreference("whatsapp")).toBe("whatsapp");
    expect(paletteForPreference("dark")).toBe("default");
    expect(tokensForAppearance("dark", "abyss").background).not.toBe(darkTokens.background);
    expect(webTokensForAppearance("light", "abyss")).toBe(webLightTokens);
    expect(renderTokensCss()).toContain('[data-theme="dark"][data-palette="abyss"]');
    expect(renderTokensCss()).toContain('[data-theme="dark"][data-palette="neon"]');
    expect(renderTokensCss()).toContain('[data-theme="dark"][data-palette="proton-mail"]');
    expect(renderTokensCss()).toContain('[data-theme="dark"][data-palette="monokai"]');
    expect(renderTokensCss()).toContain('[data-theme="dark"][data-palette="ebony"]');
    expect(renderTokensCss()).toContain('[data-theme="dark"][data-palette="whatsapp"]');
  });

  it("gives every theme its own page colour", () => {
    const backgrounds = [
      webDarkTokens.background,
      webLightTokens.background,
      ...Object.values(NAMED_THEMES).map(
        ({ base, palette }) => webTokensForAppearance(base, palette).background,
      ),
    ];
    expect(new Set(backgrounds).size).toBe(backgrounds.length);
  });

  it("reads and writes storage", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    expect(resolveAppearancePreference({ storage })).toBe("dark");
    persistAppearancePreference("neon", storage);
    expect(store.get(UI_APPEARANCE_STORAGE_KEY)).toBe("neon");
    expect(resolveAppearancePreference({ storage })).toBe("neon");
  });

  it("returns distinct light and dark token sets", () => {
    expect(tokensForAppearance("dark")).toBe(darkTokens);
    expect(tokensForAppearance("light")).toBe(lightTokens);
    for (const key of Object.keys(darkTokens) as (keyof ColorTokens)[]) {
      if (
        key === "chatUserForeground" ||
        key === "destructiveForeground" ||
        key === "destructiveFill" ||
        key === "faviconPlate" ||
        key === "unread" ||
        key === "workingDot"
      )
        continue;
      expect(darkTokens[key], key).not.toBe(lightTokens[key]);
    }
    expect(darkTokens.faviconPlate).toBe(lightTokens.faviconPlate);
  });

  it("keeps the working dot the same green in both themes", () => {
    expect(darkTokens.workingDot).toBe(lightTokens.workingDot);
  });

  it("keeps working-state blue in its own semantic token across themes", () => {
    expect(darkTokens.statusWorking).toBeTruthy();
    expect(lightTokens.statusWorking).toBeTruthy();
    expect(darkTokens.statusWorking).toBe(darkTokens.link);
    expect(lightTokens.statusWorking).toBe(lightTokens.link);
    expect(darkTokens.statusWorking).not.toBe(darkTokens.primary);
    expect(lightTokens.statusWorking).not.toBe(lightTokens.primary);
  });

  it("keeps user message surfaces muted, not cream invert", () => {
    const dark = tokensForAppearance("dark");
    const light = tokensForAppearance("light");
    expect(dark.secondary).not.toBe(dark.primary);
    expect(light.secondary).not.toBe(light.primary);
    expect(dark.secondaryForeground).not.toBe(dark.primaryForeground);
  });

  it("separates user bubbles from bot bubbles and the sidebar from the app", () => {
    const dark = tokensForAppearance("dark");
    const light = tokensForAppearance("light");
    expect(dark.chatUser).not.toBe(dark.muted);
    expect(light.chatUser).not.toBe(light.muted);
    expect(dark.sidebar).not.toBe(dark.background);
    expect(light.sidebar).not.toBe(light.background);
  });

  it("keeps the user bubble one constant colour across every theme and distinct from bot bubbles", () => {
    for (const { base, palette } of Object.values(NAMED_THEMES)) {
      const mobile = tokensForAppearance(base, palette);
      const web = webTokensForAppearance(base, palette);
      expect(mobile.chatUser, `${palette} mobile chatUser`).toBe(darkTokens.chatUser);
      expect(mobile.chatUserForeground, `${palette} mobile chatUserForeground`).toBe(
        darkTokens.chatUserForeground,
      );
      expect(web.chatUser, `${palette} web chatUser`).toBe(webDarkTokens.chatUser);
      expect(web.chatUserForeground, `${palette} web chatUserForeground`).toBe(
        webDarkTokens.chatUserForeground,
      );
      expect(web.chatUser, `${palette} web chatUser vs muted`).not.toBe(web.muted);
      expect(
        contrastRatio(web.chatUser, web.muted),
        `${palette} web chatUser contrast against bot muted bubble`,
      ).toBeGreaterThanOrEqual(1.3);
    }
  });

  it("tolerates a throwing localStorage getter", () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("blocked");
      },
    });
    try {
      expect(resolveAppearancePreference()).toBe("dark");
      persistAppearancePreference("neon");
      expect(resolveAppearancePreference()).toBe("dark");
    } finally {
      if (desc) Object.defineProperty(globalThis, "localStorage", desc);
      else delete (globalThis as { localStorage?: Storage }).localStorage;
    }
  });
});

// Composite translucent foregrounds before measuring WCAG 2.x contrast.
function contrastRatio(a: string, b: string): number {
  const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const alpha = a.length === 9 ? Number.parseInt(a.slice(7, 9), 16) / 255 : 1;
  const backdrop = rgb(b);
  const foreground = rgb(a).map((c, i) => c * alpha + backdrop[i]! * (1 - alpha));
  const luminance = (channels: number[]) =>
    channels.reduce((sum, value, i) => {
      const c = value / 255;
      return (
        sum +
        [0.2126, 0.7152, 0.0722][i]! * (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      );
    }, 0);
  const la = luminance(foreground);
  const lb = luminance(backdrop);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe("light palette readability", () => {
  it.each(["background", "card", "muted"] as const)(
    "keeps faint text readable and lighter than secondary text on %s",
    (surface) => {
      const faint = contrastRatio(lightTokens.faintForeground, lightTokens[surface]);
      const secondary = contrastRatio(lightTokens.mutedForeground, lightTokens[surface]);
      expect(faint).toBeGreaterThanOrEqual(3);
      expect(secondary - faint).toBeGreaterThanOrEqual(1);
    },
  );

  it("separates grouped cells at least as much as the iOS grouped palette", () => {
    expect(contrastRatio(lightTokens.card, lightTokens.background)).toBeGreaterThanOrEqual(
      contrastRatio("#FFFFFF", "#F2F2F7"),
    );
  });

  it("keeps enabled password actions readable", () => {
    expect(
      contrastRatio(lightTokens.primaryForeground, lightTokens.primary),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

describe("dark palette readability", () => {
  // The destructive fill follows the system palette; ordinary body text meets AA.
  it.each(["background", "card", "muted"] as const)(
    "keeps faint text readable on %s",
    (surface) => {
      expect(contrastRatio(darkTokens.faintForeground, darkTokens[surface])).toBeGreaterThanOrEqual(
        3,
      );
    },
  );

  it.each(botColors)("keeps bot identity %s readable on dark messages", (color) => {
    for (const surface of [darkTokens.background, darkTokens.muted]) {
      expect(contrastRatio(color, surface)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe.each([
  ["dark", darkTokens],
  ["light", lightTokens],
] as const)("%s palette contrast", (_name, palette: ColorTokens) => {
  // Opaque text tokens on the surfaces they are drawn on. Secondary and faint text are
  // translucent system label colours and white on the solid red fill is 3.9:1, so the
  // palette matches the iOS design there instead of 4.5:1; they are not listed.
  const pairs: [keyof ColorTokens, keyof ColorTokens][] = [
    ["foreground", "background"],
    ["foreground", "dialog"],
    ["cardForeground", "card"],
    ["popoverForeground", "popover"],
    ["foreground", "muted"],
    ["chatUserForeground", "chatUser"],
    ["chatUserForeground", "unread"],
    ["primaryForeground", "primary"],
    ["sidebarForeground", "sidebar"],
    ["sidebarAccentForeground", "sidebarAccent"],
    ["link", "background"],
    ["link", "card"],
    ["destructive", "background"],
    ["destructive", "card"],
    ["success", "background"],
    ["success", "card"],
  ];

  it.each(pairs)("%s on %s meets WCAG AA (4.5:1)", (text, surface) => {
    expect(contrastRatio(palette[text], palette[surface])).toBeGreaterThanOrEqual(4.5);
  });
});

describe("tokens.css", () => {
  it("derives kebab-case variable names", () => {
    expect(cssVariableName("background")).toBe("--background");
    expect(cssVariableName("mutedForeground")).toBe("--muted-foreground");
    expect(cssVariableName("sidebarAccentForeground")).toBe("--sidebar-accent-foreground");
  });

  it("is generated from the TS palette", () => {
    const onDisk = readFileSync(fileURLToPath(new URL("./tokens.css", import.meta.url)), "utf8");
    expect(onDisk).toBe(renderTokensCss());
  });

  it("scopes light and dark under data-theme", () => {
    const css = renderTokensCss();
    expect(css).toContain('[data-theme="dark"] {\n  color-scheme: dark;');
    expect(css).toContain('[data-theme="light"] {\n  color-scheme: light;');
    expect(css).toContain(`--background: ${webLightTokens.background.toLowerCase()};`);
    expect(css).toContain(`--background: ${webDarkTokens.background.toLowerCase()};`);
  });
});

describe("web palette", () => {
  it.each([
    ["dark", darkTokens, webDarkOverrides, webDarkTokens],
    ["light", lightTokens, webLightOverrides, webLightTokens],
  ] as const)(
    "differs from the %s mobile palette only in its overrides",
    (theme, mobile, overrides, web) => {
      expect(webTokensForAppearance(theme)).toBe(web);
      for (const key of Object.keys(mobile) as (keyof ColorTokens)[]) {
        expect(web[key], key).toBe(
          key in overrides ? overrides[key as keyof typeof overrides] : mobile[key],
        );
      }
    },
  );

  it("renders tokens.css from the web palettes", () => {
    const css = renderTokensCss();
    expect(css).toContain(`--muted-foreground: ${webDarkTokens.mutedForeground.toLowerCase()};`);
    expect(css).toContain(`--muted-foreground: ${webLightTokens.mutedForeground.toLowerCase()};`);
    expect(css).not.toContain(`--muted-foreground: ${darkTokens.mutedForeground.toLowerCase()};`);
  });

  it.each([webDarkTokens, webLightTokens])(
    "gives the web primary fill hover and disabled states",
    (web) => {
      const css = renderTokensCss();
      expect(css).toContain(`--primary-hover: ${web.primaryHover.toLowerCase()};`);
      expect(css).toContain(`--primary-disabled: ${web.primaryDisabled.toLowerCase()};`);
      expect("primaryHover" in darkTokens || "primaryHover" in lightTokens).toBe(false);
    },
  );
});

describe.each([
  ["dark", webDarkTokens],
  ["light", webLightTokens],
  ...Object.entries(NAMED_THEMES).map(
    ([name, { base, palette }]) => [name, webTokensForAppearance(base, palette)] as const,
  ),
] as const)("web %s palette contrast", (name, palette: ColorTokens) => {
  const theme = name in NAMED_THEMES ? NAMED_THEMES[name as keyof typeof NAMED_THEMES].base : name;
  // Opaque text on the surfaces it is drawn on. The web palette copies the target design
  // exactly, so in light mode success and warning text on cards and white on the red fill
  // sit below 4.5:1 and are not listed.
  const pairs: [keyof ColorTokens, keyof ColorTokens][] = [
    ["foreground", "background"],
    ["foreground", "dialog"],
    ["cardForeground", "card"],
    ["popoverForeground", "popover"],
    ["foreground", "muted"],
    ["mutedForeground", "background"],
    ["mutedForeground", "card"],
    ["chatUserForeground", "chatUser"],
    ["primaryForeground", "primary"],
    ["sidebarForeground", "sidebar"],
    ["link", "background"],
    ["link", "card"],
    ["destructive", "background"],
    ["destructive", "card"],
    ["success", "background"],
    ["warning", "background"],
    ...(theme === "dark"
      ? ([
          ["success", "card"],
          ["warning", "card"],
          ["destructiveForeground", "destructiveFill"],
        ] as [keyof ColorTokens, keyof ColorTokens][])
      : []),
  ];

  it.each(pairs)("%s on %s meets WCAG AA (4.5:1)", (text, surface) => {
    expect(contrastRatio(palette[text], palette[surface])).toBeGreaterThanOrEqual(4.5);
  });
});
