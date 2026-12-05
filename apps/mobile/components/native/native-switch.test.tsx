// @vitest-environment jsdom

import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setAppearancePreference } from "../../lib/appearance/appearance";
import { NativeSwitch as AndroidSwitch } from "./native-switch";
import { NativeSwitch as IosSwitch } from "./native-switch.ios";

const system = vi.hoisted(() => ({ scheme: "light" as "light" | "dark" }));
const swiftToggle = vi.hoisted(() => vi.fn());
const swiftHost = vi.hoisted(() => vi.fn());
const androidSwitch = vi.hoisted(() => vi.fn());

vi.mock("react-native", () => ({
  Appearance: {
    getColorScheme: () => system.scheme,
    setColorScheme: () => undefined,
    addChangeListener: () => ({ remove: () => undefined }),
  },
  Platform: { OS: "ios" },
  Switch: (props: unknown) => {
    androidSwitch(props);
    return null;
  },
}));
vi.mock("expo-secure-store", () => ({ setItemAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@expo/ui/swift-ui", () => ({
  Host: (props: { children: ReactNode }) => {
    swiftHost(props);
    return props.children;
  },
  Toggle: (props: unknown) => {
    swiftToggle(props);
    return null;
  },
}));
vi.mock("@expo/ui/swift-ui/modifiers", () =>
  Object.fromEntries(
    [
      "accessibilityHint",
      "accessibilityLabel",
      "disabled",
      "labelsHidden",
      "tint",
      "toggleStyle",
    ].map((name) => [name, (value: unknown) => ({ name, value })]),
  ),
);

const props = { value: true, accessibilityLabel: "Notifications", onValueChange: () => {} };

beforeEach(async () => {
  vi.clearAllMocks();
  system.scheme = "light";
  await setAppearancePreference("dark");
});

describe("iOS switch tint", () => {
  it.each([
    "dark",
    "corrupted",
    "void",
    "abyss",
    "neon",
    "proton-mail",
    "monokai",
    "ebony",
  ] as const)(
    "resolves %s to dark colorScheme and leaves the system tint unset",
    async (preference) => {
      system.scheme = "light";
      await setAppearancePreference(preference);
      renderToStaticMarkup(<IosSwitch {...props} />);
      expect(swiftHost.mock.lastCall?.[0].colorScheme).toBe("dark");
      expect(
        swiftToggle.mock.lastCall?.[0].modifiers.filter(
          (modifier: { name: string }) => modifier.name === "tint",
        ),
      ).toEqual([]);
    },
  );

  it("respects an explicit tint", () => {
    renderToStaticMarkup(<IosSwitch {...props} tintColor="red" />);
    const tints = swiftToggle.mock.lastCall?.[0].modifiers.filter(
      (modifier: { name: string }) => modifier.name === "tint",
    );
    expect(tints).toEqual([{ name: "tint", value: "red" }]);
  });
});

describe("Android switch colors", () => {
  it.each(["dark", "abyss", "neon"] as const)(
    "defaults to dark green on and platform off/thumb in app %s",
    async (preference) => {
      system.scheme = "light";
      await setAppearancePreference(preference);
      renderToStaticMarkup(<AndroidSwitch {...props} />);
      expect(androidSwitch.mock.lastCall?.[0].trackColor).toEqual({ true: "#30D158" });
      expect(androidSwitch.mock.lastCall?.[0].thumbColor).toBeUndefined();
    },
  );

  it("preserves track and thumb overrides ahead of the tint fallback", () => {
    const trackColor = { false: "grey", true: "blue" };
    renderToStaticMarkup(
      <AndroidSwitch {...props} tintColor="red" trackColor={trackColor} thumbColor="white" />,
    );
    expect(androidSwitch.mock.lastCall?.[0]).toMatchObject({ trackColor, thumbColor: "white" });
    renderToStaticMarkup(<AndroidSwitch {...props} tintColor="red" />);
    expect(androidSwitch.mock.lastCall?.[0].trackColor).toEqual({ true: "red" });
  });
});
