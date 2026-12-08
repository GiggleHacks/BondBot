// Local addition (BondBot): Telegram/iMessage-inspired chat bubble color picker with a live
// human-vs-bot preview and full control over bubble, text, and background colors.
import { BOT_COLOR_LIST } from "@rakazo/contracts";
import { webDarkTokens } from "@rakazo/ui-tokens";
import { BotAvatar, Button, cn } from "@rakazo/ui-web";
import { RotateCcw } from "lucide-react";
import type { CSSProperties } from "react";
import { useState } from "react";
import { SettingsCard } from "../../components/settings/SettingsRows";
import type { ChatBubbleTheme } from "../../lib/preferences/chat-bubble-colors";
import {
  areColorsTooClose,
  CHAT_BUBBLE_PRESETS,
  chatBubbleThemePreference,
  chatSurfaceTokens,
  contrastingForeground,
  DEFAULT_CHAT_BUBBLE_THEME,
  enforceDistinctBubbles,
  presetToBubbleTheme,
  USER_BUBBLE_SWATCHES,
} from "../../lib/preferences/chat-bubble-colors";
import type { ChatPalette } from "../../lib/preferences/chat-style-prefs";

const PREVIEW_BOT_COLOR = BOT_COLOR_LIST.find((color) => color.id === "orange")!.hex;

function ColorChipControl({
  label,
  value,
  testId,
  onChange,
  extra,
}: {
  label: string;
  value: string;
  testId: string;
  onChange: (hex: string) => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/60 px-2.5 py-2">
      <div className="min-w-0">
        <div className="truncate text-body-sm font-medium text-foreground">{label}</div>
        <div className="font-mono text-caption uppercase text-muted-foreground">{value}</div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {extra}
        <label className="relative block size-7 cursor-pointer overflow-hidden rounded-full border border-border shadow-xs">
          <span aria-hidden="true" className="block size-full" style={{ backgroundColor: value }} />
          <input
            type="color"
            aria-label={label}
            data-testid={testId}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
      </div>
    </div>
  );
}

/** Live human-vs-bot chat preview plus preset looks, quick swatches, and full color controls. */
export function ChatBubbleSettings({ chatPalette }: { chatPalette: ChatPalette }) {
  const saved = chatBubbleThemePreference.use();
  const [hovered, setHovered] = useState<ChatBubbleTheme | null>(null);
  const shown = hovered ?? saved;
  const surface = chatSurfaceTokens(shown.chatBackground);

  const applyTheme = (next: ChatBubbleTheme, anchor: "user" | "bot" = "user") => {
    chatBubbleThemePreference.set(enforceDistinctBubbles(next, anchor));
  };

  const updateUserBackground = (hex: string) => {
    applyTheme(
      {
        ...saved,
        preset: "custom",
        userBackground: hex,
        userForeground: contrastingForeground(hex),
      },
      "user",
    );
  };

  const updateBotBackground = (hex: string) => {
    applyTheme(
      {
        ...saved,
        preset: "custom",
        botBackground: hex,
        botForeground: contrastingForeground(hex),
      },
      "bot",
    );
  };

  const isDefault =
    saved.preset === DEFAULT_CHAT_BUBBLE_THEME.preset &&
    saved.userBackground === DEFAULT_CHAT_BUBBLE_THEME.userBackground &&
    saved.userForeground === DEFAULT_CHAT_BUBBLE_THEME.userForeground &&
    saved.botBackground === DEFAULT_CHAT_BUBBLE_THEME.botBackground &&
    saved.botForeground === DEFAULT_CHAT_BUBBLE_THEME.botForeground &&
    saved.chatBackground === DEFAULT_CHAT_BUBBLE_THEME.chatBackground;

  return (
    <div className="space-y-4" data-testid="chat-bubble-settings">
      {/* Live human vs. bot preview */}
      <SettingsCard
        data-testid="chat-bubble-preview"
        data-chat-colors={chatPalette}
        style={
          {
            ...(surface ?? {}),
            backgroundColor: shown.chatBackground ?? "var(--background)",
          } as CSSProperties
        }
        className="space-y-2.5 transition-colors"
      >
        <div className="flex items-center gap-1.5 text-caption font-semibold text-foreground">
          <span
            aria-hidden="true"
            className="grid size-5 place-items-center rounded-full text-caption font-bold"
            style={{ backgroundColor: shown.userBackground, color: shown.userForeground }}
          >
            Y
          </span>
          <span>You</span>
        </div>
        <div className="flex justify-start">
          <div
            data-testid="chat-bubble-preview-user"
            className="max-w-[82%] rounded-2xl px-3.5 py-2 text-body-sm"
            style={{ backgroundColor: shown.userBackground, color: shown.userForeground }}
          >
            Can you check the latest build?
          </div>
        </div>

        <div
          className="flex items-center gap-1.5 pt-1 text-caption font-semibold"
          style={{ color: PREVIEW_BOT_COLOR }}
        >
          <BotAvatar color={PREVIEW_BOT_COLOR} identity="preview-scout" size={20} />
          <span>Scout</span>
        </div>
        <div className="flex justify-start">
          <div
            data-testid="chat-bubble-preview-bot"
            className="max-w-[86%] rounded-2xl px-3.5 py-2 text-body-sm"
            style={{ backgroundColor: shown.botBackground, color: shown.botForeground }}
          >
            All checks passed. Ready whenever you are.
          </div>
        </div>

        <div className="flex justify-start pt-0.5">
          <div
            data-testid="chat-bubble-preview-user-reply"
            className="max-w-[82%] rounded-2xl px-3.5 py-2 text-body-sm"
            style={{ backgroundColor: shown.userBackground, color: shown.userForeground }}
          >
            Awesome, ship it!
          </div>
        </div>
      </SettingsCard>

      {/* Preset look cards (Telegram-style mini bubble thumbnails) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-body-sm font-medium text-foreground">Chat look</span>
          {!isDefault ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-testid="chat-bubble-reset"
              onClick={() => chatBubbleThemePreference.set(DEFAULT_CHAT_BUBBLE_THEME)}
              className="gap-1 text-caption text-muted-foreground"
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              Reset colors
            </Button>
          ) : null}
        </div>
        <fieldset
          className="grid grid-cols-3 gap-2 border-0 p-0 sm:grid-cols-6"
          aria-label="Chat look presets"
          data-testid="chat-bubble-presets"
        >
          {CHAT_BUBBLE_PRESETS.map((preset) => {
            const selected = saved.preset === preset.id;
            const previewTheme = presetToBubbleTheme(preset);
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                data-testid={`chat-bubble-preset-${preset.id}`}
                onClick={() => chatBubbleThemePreference.set(previewTheme)}
                onPointerEnter={() => setHovered(previewTheme)}
                onPointerLeave={() => setHovered(null)}
                onFocus={() => setHovered(previewTheme)}
                onBlur={() => setHovered(null)}
                className="group flex flex-col items-center gap-1.5 text-center outline-none"
              >
                <span
                  className={cn(
                    "relative flex h-18 w-full flex-col justify-between rounded-lg border p-2 transition-all",
                    selected
                      ? "border-ring ring-2 ring-ring/40"
                      : "border-border group-hover:border-foreground/30",
                  )}
                  style={{ backgroundColor: preset.cardPreviewBackground }}
                >
                  <span className="flex flex-col gap-1">
                    <span
                      className="h-2.5 w-3/4 self-start rounded-md"
                      style={{ backgroundColor: preset.botBackground }}
                    />
                    <span
                      className="h-2.5 w-3/4 self-end rounded-md"
                      style={{ backgroundColor: preset.userBackground }}
                    />
                  </span>
                  <span
                    className={cn(
                      "mx-auto grid size-4 place-items-center rounded-full border-2",
                      selected ? "border-ring" : "border-white/55",
                    )}
                  >
                    {selected ? <span className="size-2 rounded-full bg-ring" /> : null}
                  </span>
                </span>
                <span
                  className={cn(
                    "text-caption font-medium",
                    selected ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {preset.label}
                </span>
              </button>
            );
          })}
        </fieldset>
      </div>

      {/* Quick accent swatch circles for human bubble */}
      <fieldset
        className="flex flex-wrap items-center gap-2 border-0 p-0"
        aria-label="Quick bubble accent colors"
      >
        {USER_BUBBLE_SWATCHES.map((swatch) => {
          const active = saved.userBackground.toLowerCase() === swatch.hex.toLowerCase();
          return (
            <button
              key={swatch.hex}
              type="button"
              title={swatch.label}
              aria-label={`Your bubble: ${swatch.label}`}
              aria-pressed={active}
              data-testid={`user-bubble-swatch-${swatch.hex.slice(1)}`}
              onClick={() => updateUserBackground(swatch.hex)}
              onPointerEnter={() =>
                setHovered(
                  enforceDistinctBubbles(
                    {
                      ...saved,
                      preset: "custom",
                      userBackground: swatch.hex,
                      userForeground: contrastingForeground(swatch.hex),
                    },
                    "user",
                  ),
                )
              }
              onPointerLeave={() => setHovered(null)}
              className={cn(
                "size-6 rounded-full border transition-transform hover:scale-110",
                active ? "border-white ring-2 ring-ring" : "border-white/20",
              )}
              style={{ backgroundColor: swatch.hex }}
            />
          );
        })}
        <label
          title="Custom bubble color"
          className="chat-custom-wheel relative grid size-6 cursor-pointer place-items-center overflow-hidden rounded-full border border-white/25 transition-transform hover:scale-110"
        >
          <input
            type="color"
            aria-label="Custom your bubble color"
            data-testid="user-bubble-custom-wheel"
            value={saved.userBackground}
            onChange={(event) => updateUserBackground(event.target.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
      </fieldset>

      {/* Full manual color pickers for every role */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <ColorChipControl
          label="Your bubble"
          value={saved.userBackground}
          testId="color-picker-user-bg"
          onChange={updateUserBackground}
        />
        <ColorChipControl
          label="Your text"
          value={saved.userForeground}
          testId="color-picker-user-fg"
          onChange={(hex) =>
            applyTheme({ ...saved, preset: "custom", userForeground: hex }, "user")
          }
        />
        <ColorChipControl
          label="Bot bubble"
          value={saved.botBackground}
          testId="color-picker-bot-bg"
          onChange={updateBotBackground}
        />
        <ColorChipControl
          label="Bot text"
          value={saved.botForeground}
          testId="color-picker-bot-fg"
          onChange={(hex) => applyTheme({ ...saved, preset: "custom", botForeground: hex }, "bot")}
        />
        <div className="sm:col-span-2">
          <ColorChipControl
            label="Chat background"
            value={saved.chatBackground ?? webDarkTokens.background.toLowerCase()}
            testId="color-picker-chat-bg"
            onChange={(hex) =>
              applyTheme({ ...saved, preset: "custom", chatBackground: hex }, "user")
            }
            extra={
              saved.chatBackground ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  data-testid="chat-background-theme-default"
                  onClick={() =>
                    applyTheme({ ...saved, preset: "custom", chatBackground: null }, "user")
                  }
                  className="text-caption"
                >
                  Use theme
                </Button>
              ) : (
                <span className="text-caption text-muted-foreground">Theme default</span>
              )
            }
          />
        </div>
      </div>

      {areColorsTooClose(saved.userBackground, saved.botBackground) ? null : (
        <p className="text-caption text-muted-foreground">
          Your bubbles and the bot&apos;s bubbles always stay distinct colors, separate from each
          bot&apos;s avatar and name color.
        </p>
      )}
    </div>
  );
}
