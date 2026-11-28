import { useLingui } from "@lingui/react/macro";
import { OptionSelect } from "@rakazo/ui-web";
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

export function ChatPalettePicker({
  value,
  onChange,
}: {
  value: ChatPalette;
  onChange: (palette: ChatPalette) => void;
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
    <OptionSelect
      className="w-56 max-w-full"
      data-testid="chat-palette-select"
      aria-label={t`Chat colors`}
      options={CHAT_PALETTES.map((palette) => ({ value: palette, label: labels[palette] }))}
      value={value}
      onValueChange={onChange}
    />
  );
}
