import { tokensForAppearance } from "@rakazo/ui-tokens";
import { useMemo, useSyncExternalStore } from "react";
import type { ResolvedAppearance } from "../appearance/appearance";
import {
  getCachedAppearancePreference,
  mobileTokens,
  resolveMobileAppearance,
  subscribeAppearance,
} from "../appearance/appearance";
import { translucentColor } from "../appearance/color";

/** Apple's systemGreen for the resolved app appearance. */
export function systemGreen(scheme: ResolvedAppearance): string {
  return scheme === "dark" ? "#30D158" : "#34C759";
}

/** Theme-aware native colors backed by shared tokens. */
export const native = {
  get page() {
    return mobileTokens().background;
  },
  get fill() {
    return mobileTokens().muted;
  },
  /** The lightest fill, for small chips. */
  get quietFill() {
    return mobileTokens().muted;
  },
  get fillPressed() {
    return mobileTokens().accent;
  },
  get separator() {
    // Rows are divided by the palette's divider in every mode, not the iOS separator.
    return mobileTokens().border;
  },
  get label() {
    return mobileTokens().foreground;
  },
  get secondaryLabel() {
    return mobileTokens().mutedForeground;
  },
  get tertiaryLabel() {
    return mobileTokens().faintForeground;
  },
  /** Translucent tertiary label fallback. */
  get systemTertiaryLabel() {
    return translucentColor(mobileTokens().mutedForeground, 0.3);
  },
  // Grouped colours always come from the tokens: settings sit on the page colour with
  // grey cells in both themes, and in dark iOS lifts the system ones inside sheets and with
  // Increase Contrast until destructive text drops below 4.5:1.
  get groupedPage() {
    return mobileTokens().background;
  },
  get groupedCell() {
    return mobileTokens().card;
  },
} as const;

function appearanceSnapshot(): string {
  return `${getCachedAppearancePreference()}:${resolveMobileAppearance()}`;
}

export function useResolvedAppearance(): ResolvedAppearance {
  useSyncExternalStore(subscribeAppearance, appearanceSnapshot, () => "dark:dark");
  return resolveMobileAppearance();
}

/** Rebuild styles for palette changes and switches to/from iOS system colors. */
export function useThemedStyles<T>(factory: () => T): T {
  const resolved = useResolvedAppearance();
  const preference = getCachedAppearancePreference();
  return useMemo(factory, [resolved, preference]);
}

/** Subscribe custom surfaces to the same appearance as native navigation. */
export function useMobileTokens() {
  return tokensForAppearance(useResolvedAppearance());
}
