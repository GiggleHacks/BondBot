import { useLingui } from "@lingui/react/macro";
import { APPEARANCE_PREFERENCES, namedTheme } from "@rakazo/ui-tokens";
import { OptionSelect, ToggleGroup, ToggleGroupItem } from "@rakazo/ui-web";
import type { AppFont, ChatPalette, TextSize } from "../../lib/preferences/chat-style-prefs";
import { APP_FONTS, CHAT_PALETTES, TEXT_SIZES } from "../../lib/preferences/chat-style-prefs";
import type { AppearancePreference } from "../../lib/preferences/ui-appearance";

/** The name of an appearance in the current language; named themes keep their proper names. */
export function useAppearanceLabel(): (preference: AppearancePreference) => string {
  const { t } = useLingui();
  const plain: Partial<Record<AppearancePreference, string>> = {
    system: t`System`,
    light: t`Light`,
    dark: t`Dark`,
  };
  return (preference) => plain[preference] ?? namedTheme(preference)?.name ?? preference;
}

/** A theme's page with a message bubble and its accent, drawn in that theme's own colours. */
function ThemeSwatch({ preference }: { preference: AppearancePreference }) {
  if (preference === "system") {
    return (
      <span className="theme-swatch theme-swatch-split" aria-hidden="true">
        <span className="theme-swatch-half" data-theme="light" />
        <span className="theme-swatch-half" data-theme="dark" />
      </span>
    );
  }
  const theme = namedTheme(preference);
  return (
    <span
      className="theme-swatch"
      data-theme={theme?.base ?? preference}
      data-palette={theme?.palette}
      aria-hidden="true"
    >
      <span className="theme-swatch-bubble" />
      <span className="theme-swatch-dot" />
    </span>
  );
}

export function AppearancePicker({
  value,
  onChange,
}: {
  value: AppearancePreference;
  onChange: (next: AppearancePreference) => void;
}) {
  const { t } = useLingui();
  const label = useAppearanceLabel();
  return (
    <OptionSelect
      className="w-56 max-w-full"
      data-testid="ui-appearance-select"
      aria-label={t`Appearance`}
      options={APPEARANCE_PREFERENCES.map((preference) => ({
        value: preference,
        label: label(preference),
        icon: <ThemeSwatch preference={preference} />,
      }))}
      value={value}
      onValueChange={onChange}
    />
  );
}

export function AppFontPicker({
  value,
  onChange,
}: {
  value: AppFont;
  onChange: (font: AppFont) => void;
}) {
  const { t } = useLingui();
  const labels: Record<AppFont, string> = {
    system: t`System`,
    inter: "Inter",
    geist: "Geist",
    serif: t`Serif`,
    rounded: t`Rounded`,
    mono: t`Mono`,
  };
  return (
    <OptionSelect
      className="w-56 max-w-full"
      data-testid="app-font-select"
      aria-label={t`Font`}
      options={APP_FONTS.map((font) => ({ value: font, label: labels[font] }))}
      value={value}
      onValueChange={onChange}
    />
  );
}

/**
 * A swatch per palette. Hovering or focusing one calls `onPreview` so the sample shows it without
 * saving; leaving calls it with null, which goes back to the chosen palette.
 */
export function ChatPalettePicker({
  value,
  onChange,
  onPreview,
}: {
  value: ChatPalette;
  onChange: (palette: ChatPalette) => void;
  onPreview: (palette: ChatPalette | null) => void;
}) {
  const { t } = useLingui();
  const labels: Record<ChatPalette, string> = {
    off: t`Off`,
    spectrum: "Spectrum",
    steel: "Steel",
    cobalt: "Cobalt",
    glacier: "Glacier",
    carbon: "Carbon",
    mint: "Mint",
  };
  return (
    <ToggleGroup
      variant="segmented"
      size="sm"
      spacing={1}
      data-testid="chat-palette-select"
      aria-label={t`Chat colors`}
      value={[value]}
      onValueChange={([next]) => {
        const palette = CHAT_PALETTES.find((option) => option === next);
        if (palette) onChange(palette);
      }}
    >
      {CHAT_PALETTES.map((palette) => (
        <ToggleGroupItem
          key={palette}
          value={palette}
          onPointerEnter={() => onPreview(palette)}
          onPointerLeave={() => onPreview(null)}
          onFocus={() => onPreview(palette)}
          onBlur={() => onPreview(null)}
        >
          <span className="chat-swatch" data-chat-colors={palette} aria-hidden="true">
            <span />
            <span />
          </span>
          {labels[palette]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function TextSizePicker({
  value,
  onChange,
}: {
  value: TextSize;
  onChange: (size: TextSize) => void;
}) {
  const { t } = useLingui();
  const labels: Record<TextSize, string> = { default: t`Default`, large: t`Large` };
  return (
    <OptionSelect
      className="w-56 max-w-full"
      data-testid="text-size-select"
      aria-label={t`Text size`}
      options={TEXT_SIZES.map((size) => ({ value: size, label: labels[size] }))}
      value={value}
      onValueChange={onChange}
    />
  );
}
