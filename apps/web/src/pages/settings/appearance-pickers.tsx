import { useLingui } from "@lingui/react/macro";
import { OptionSelect, ToggleGroup, ToggleGroupItem } from "@rakazo/ui-web";
import type { AppFont, ChatPalette } from "../../lib/preferences/chat-style-prefs";
import { APP_FONTS, CHAT_PALETTES } from "../../lib/preferences/chat-style-prefs";
import type { AppearancePreference } from "../../lib/preferences/ui-appearance";

export function AppearancePicker({
  value,
  onChange,
}: {
  value: AppearancePreference;
  onChange: (next: AppearancePreference) => void;
}) {
  const { t } = useLingui();
  const options: { value: AppearancePreference; label: string }[] = [
    { value: "system", label: t`System` },
    { value: "light", label: t`Light` },
    { value: "dark", label: t`Dark` },
    { value: "dark-blue", label: "Dark blue" },
    { value: "dark-purple", label: "Dark purple" },
  ];
  return (
    <OptionSelect
      className="w-56 max-w-full"
      data-testid="ui-appearance-select"
      aria-label={t`Appearance`}
      options={options}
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
    quiet: t`Quiet`,
    midnight: "Midnight",
    belge: "Belge",
    monokai: "Monokai",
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
