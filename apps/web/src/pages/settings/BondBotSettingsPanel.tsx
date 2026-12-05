// Local addition (BondBot): the BondBot Settings tab. Looks first, then one list of feature
// switches, then sounds and updates.
import { namedTheme } from "@rakazo/ui-tokens";
import { Button, Label, Switch } from "@rakazo/ui-web";
import { useId, useState } from "react";
import { screenBackdropPreference } from "../../components/screen-backdrop/screen-backdrop-pref";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import {
  systemReducesMotion,
  themeMotionMoves,
  themeMotionPreference,
} from "../../components/theme-backdrop/theme-motion-pref";
import { desktopBridge } from "../../lib/platform/desktop";
import type { BondBotFeatureKey } from "../../lib/preferences/bondbot-features";
import { bondbotFeatures } from "../../lib/preferences/bondbot-features";
import type { ChatPalette } from "../../lib/preferences/chat-style-prefs";
import {
  appFontPreference,
  chatPalettePreference,
  textSizePreference,
  typingEffectPreference,
} from "../../lib/preferences/chat-style-prefs";
import type { AppearancePreference } from "../../lib/preferences/ui-appearance";
import { getUiAppearancePreference, setUiAppearance } from "../../lib/preferences/ui-appearance";
import { reasoningPreference } from "../../lib/reasoning-preference";
import { AppUpdateSetting } from "./AppUpdateSetting";
import {
  AppearancePicker,
  AppFontPicker,
  ChatPalettePicker,
  TextSizePicker,
} from "./appearance-pickers";
import { ChatSoundSettings } from "./ChatSoundSettings";
import { ChatStylePreview } from "./ChatStylePreview";
import { DesktopDownloadSettings } from "./DesktopDownloadSettings";

/** One switch: a device preference with a short label and a one-line hint. */
type FeatureSwitch = {
  id: string;
  label: string;
  hint: string;
  get: () => boolean;
  set: (on: boolean) => void;
  use: () => boolean;
  hideInAndroidApp?: boolean;
};

function flagSwitch(
  key: BondBotFeatureKey,
  label: string,
  hint: string,
  extra?: Pick<FeatureSwitch, "hideInAndroidApp">,
): FeatureSwitch {
  const flag = bondbotFeatures[key];
  return {
    id: key,
    label,
    hint,
    get: () => flag.get(),
    set: (on) => flag.set(on),
    use: () => flag.use(),
    ...extra,
  };
}

const themeMotionSwitch: FeatureSwitch = {
  id: "themeMotion",
  label: "Theme animation",
  hint: "Animated pixel backdrop for Corrupted, Void and Abyss.",
  get: () => themeMotionMoves(themeMotionPreference.get(), systemReducesMotion()),
  set: (on) => themeMotionPreference.set(on ? "on" : "off"),
  use: () => themeMotionMoves(themeMotionPreference.use(), systemReducesMotion()),
};

const FEATURE_GROUPS: readonly { title: string; switches: readonly FeatureSwitch[] }[] = [
  {
    title: "Workspace",
    switches: [
      flagSwitch("multiview", "Multiview", "Watch 2 to 4 bots side by side."),
      flagSwitch("dockedScreen", "Docked screen", "Pin a bot's live screen above its chat."),
      flagSwitch(
        "connectionBars",
        "Connection bars",
        "Signal bars and latency in the chat header.",
      ),
      flagSwitch("hostStats", "Server stats", "CPU, RAM and ping at the bottom of the sidebar."),
      flagSwitch(
        "connectAppsButton",
        "Connect apps button",
        "A shortcut to your apps at the bottom of the sidebar.",
      ),
      flagSwitch("stopAllButton", "Stop all", "One button to stop every working bot."),
      flagSwitch("voiceNotes", "Voice notes", "Hold to talk in the message box."),
      flagSwitch("largeUploads", "Large uploads", "Send files up to 10 GiB in resumable pieces.", {
        hideInAndroidApp: true,
      }),
      flagSwitch(
        "timezonePrompt",
        "Timezone prompt",
        "Ask to switch when your device is in another timezone.",
      ),
    ],
  },
  {
    title: "Chat & motion",
    switches: [
      {
        id: "reasoning",
        label: "Show reasoning",
        hint: "A foldable thinking block above replies.",
        get: () => reasoningPreference.get(),
        set: (on) => reasoningPreference.set(on),
        use: () => reasoningPreference.use(),
      },
      {
        id: "typingEffect",
        label: "Typing effect",
        hint: "Replies arrive in a fast typewriter burst.",
        get: () => typingEffectPreference.get(),
        set: (on) => typingEffectPreference.set(on),
        use: () => typingEffectPreference.use(),
      },
      flagSwitch("foldLongMessages", "Fold long messages", "Messages you send over 8 lines fold."),
      flagSwitch(
        "botTintedBubbles",
        "Bot-coloured bubbles",
        "Your messages take a dark tint of the bot's colour.",
      ),
      flagSwitch("modelSwitchFx", "Model switch wave", "A wave of pixels when you change model."),
      {
        id: "screenBackdrop",
        label: "Screen backdrop",
        hint: "Animated dots around scaled computer screens.",
        get: () => screenBackdropPreference.get(),
        set: (on) => screenBackdropPreference.set(on),
        use: () => screenBackdropPreference.use(),
      },
      themeMotionSwitch,
    ],
  },
];

function FeatureSwitchRow({ feature }: { feature: FeatureSwitch }) {
  const id = useId();
  const checked = feature.use();
  return (
    <SettingsRow
      label={
        <Label htmlFor={id} className="text-body font-normal text-foreground">
          {feature.label}
        </Label>
      }
      description={feature.hint}
      control={
        <Switch
          id={id}
          data-testid={`bondbot-feature-${feature.id}`}
          checked={checked}
          onCheckedChange={(next) => feature.set(next)}
        />
      }
    />
  );
}

function AllFeaturesButton({ switches }: { switches: readonly FeatureSwitch[] }) {
  // Re-render when any switch moves, so the button names what a click would do.
  const states = switches.map((feature) => feature.use());
  const allOn = states.every(Boolean);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-testid="bondbot-features-toggle-all"
      onClick={() => {
        for (const feature of switches) feature.set(!allOn);
      }}
    >
      {allOn ? "Turn all off" : "Turn all on"}
    </Button>
  );
}

export function BondBotSettingsPanel() {
  const inAndroidApp = typeof window !== "undefined" && "BondBotNative" in window;
  const [appearance, setAppearance] = useState<AppearancePreference>(() =>
    getUiAppearancePreference(),
  );
  const chatPalette = chatPalettePreference.use();
  const [previewPalette, setPreviewPalette] = useState<ChatPalette | null>(null);
  const appFont = appFontPreference.use();
  const textSize = textSizePreference.use();
  const groups = FEATURE_GROUPS.map((group) => ({
    ...group,
    switches: group.switches.filter((feature) => !(feature.hideInAndroidApp && inAndroidApp)),
  }));
  const everySwitch = groups.flatMap((group) => group.switches);

  return (
    <div className="space-y-8" data-testid="bondbot-settings-panel">
      <SettingsGroup title="Look" data-testid="bondbot-themes-settings">
        <SettingsRow
          label="Theme"
          description={
            namedTheme(appearance)?.backdrop
              ? "Animated pixel theme."
              : "Dark, Neon, Proton Mail or animated."
          }
          control={
            <AppearancePicker
              value={appearance}
              onChange={(next) => {
                setAppearance(next);
                setUiAppearance(next);
              }}
            />
          }
        />
        <SettingsRow
          label="Chat colors"
          control={
            <ChatPalettePicker
              value={chatPalette}
              onChange={(next) => chatPalettePreference.set(next)}
              onPreview={setPreviewPalette}
            />
          }
        />
        <ChatStylePreview palette={previewPalette ?? chatPalette} />
        <SettingsRow
          label="Font"
          control={
            <AppFontPicker value={appFont} onChange={(next) => appFontPreference.set(next)} />
          }
        />
        <SettingsRow
          label="Text size"
          control={
            <TextSizePicker value={textSize} onChange={(next) => textSizePreference.set(next)} />
          }
        />
      </SettingsGroup>

      {groups.map((group, index) => (
        <SettingsGroup
          key={group.title}
          title={group.title}
          action={index === 0 ? <AllFeaturesButton switches={everySwitch} /> : undefined}
          data-testid={`bondbot-features-${index}`}
        >
          {group.switches.map((feature) => (
            <FeatureSwitchRow key={feature.id} feature={feature} />
          ))}
        </SettingsGroup>
      ))}

      <ChatSoundSettings />

      <AppUpdateSetting />

      {!desktopBridge() ? <DesktopDownloadSettings /> : null}
    </div>
  );
}
