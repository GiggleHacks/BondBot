import { deferred } from "@rakazo/core/test-async";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const schemeListeners = new Set<(event: { colorScheme: "light" | "dark" | null }) => void>();
let colorScheme: "light" | "dark" | null = "dark";
let colorSchemeOverride: "light" | "dark" | null = null;

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async (key: string) => store.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
}));

vi.mock("react-native", () => ({
  Appearance: {
    getColorScheme: () => colorSchemeOverride ?? colorScheme,
    setColorScheme: (scheme: "light" | "dark" | "unspecified") => {
      colorSchemeOverride = scheme === "unspecified" ? null : scheme;
    },
    addChangeListener: (listener: (event: { colorScheme: "light" | "dark" | null }) => void) => {
      schemeListeners.add(listener);
      return {
        remove() {
          schemeListeners.delete(listener);
        },
      };
    },
  },
}));

describe("mobile appearance", () => {
  beforeEach(() => {
    store.clear();
    schemeListeners.clear();
    colorScheme = "dark";
    colorSchemeOverride = null;
    vi.resetModules();
  });

  it("defaults to dark and resolves dark-based themes", async () => {
    const { getCachedAppearancePreference, resolveMobileAppearance, setAppearancePreference } =
      await import("./appearance");
    expect(getCachedAppearancePreference()).toBe("dark");
    expect(resolveMobileAppearance("dark", "light")).toBe("dark");
    await setAppearancePreference("abyss");
    expect(getCachedAppearancePreference()).toBe("abyss");
    expect(resolveMobileAppearance("abyss", "light")).toBe("dark");
    await setAppearancePreference("dark");
  });

  it("sets the native color scheme to dark on load and switch", async () => {
    const { UI_APPEARANCE_STORAGE_KEY } = await import("@rakazo/ui-tokens");
    const { loadAppearancePreference, setAppearancePreference } = await import("./appearance");
    colorScheme = "light";

    await setAppearancePreference("neon");
    expect(colorSchemeOverride).toBe("dark");

    store.set(UI_APPEARANCE_STORAGE_KEY, "void");
    colorScheme = "light";
    await loadAppearancePreference();
    expect(colorSchemeOverride).toBe("dark");
  });

  it("notifies mounted navigation when the saved preference loads", async () => {
    const { UI_APPEARANCE_STORAGE_KEY, tokensForAppearance } = await import("@rakazo/ui-tokens");
    const { loadAppearancePreference, mobileTokens, subscribeAppearance } = await import(
      "./appearance"
    );
    store.set(UI_APPEARANCE_STORAGE_KEY, "abyss");
    const listener = vi.fn();
    subscribeAppearance(listener);

    await loadAppearancePreference();

    expect(listener).toHaveBeenCalledOnce();
    expect(mobileTokens()).toEqual(tokensForAppearance("dark", "abyss"));
  });

  it("switches theme surface colours while keeping the user bubble colour constant", async () => {
    const { mobileTokens, setAppearancePreference, subscribeAppearance } = await import(
      "./appearance"
    );
    const listener = vi.fn();
    subscribeAppearance(listener);

    await setAppearancePreference("dark");
    const darkBackground = mobileTokens().background;
    const darkBubble = mobileTokens().chatUser;

    listener.mockClear();
    await setAppearancePreference("neon");
    expect(listener).toHaveBeenCalledOnce();
    expect(mobileTokens().background).not.toBe(darkBackground);
    expect(mobileTokens().chatUser).toBe(darkBubble);
  });

  it("keeps the latest native scheme and stored preference when writes overlap", async () => {
    const { UI_APPEARANCE_STORAGE_KEY } = await import("@rakazo/ui-tokens");
    const { setItemAsync } = await import("expo-secure-store");
    const { getCachedAppearancePreference, setAppearancePreference } = await import("./appearance");
    const firstWrite = deferred();
    let writes = 0;
    vi.mocked(setItemAsync).mockImplementation(async (key: string, value: string) => {
      writes += 1;
      if (writes === 1) await firstWrite.promise;
      store.set(key, value);
    });

    try {
      const first = setAppearancePreference("abyss");
      const second = setAppearancePreference("dark");
      expect(getCachedAppearancePreference()).toBe("dark");
      expect(colorSchemeOverride).toBe("dark");

      firstWrite.resolve();
      await Promise.all([first, second]);

      expect(colorSchemeOverride).toBe("dark");
      expect(getCachedAppearancePreference()).toBe("dark");
      expect(store.get(UI_APPEARANCE_STORAGE_KEY)).toBe("dark");
    } finally {
      vi.mocked(setItemAsync).mockImplementation(async (key: string, value: string) => {
        store.set(key, value);
      });
    }
  });
});
