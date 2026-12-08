// Local addition (BondBot): the BondBot Settings tab. Looks first, then one list of feature
// switches, then sounds and updates.
import { namedTheme } from "@rakazo/ui-tokens";
import { Button, Label, Switch } from "@rakazo/ui-web";
import { useCallback, useId, useState, useSyncExternalStore } from "react";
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
import { useAccountChatPreferences } from "../../lib/preferences/chat-preferences";
import type { ChatPalette } from "../../lib/preferences/chat-style-prefs";
import {
  appFontPreference,
  chatPalettePreference,
  textSizePreference,
  typingEffectPreference,
} from "../../lib/preferences/chat-style-prefs";
import { setUiAppearance, useUiAppearancePreference } from "../../lib/preferences/ui-appearance";
import { reasoningPreference } from "../../lib/reasoning-preference";
import { AppUpdateSetting } from "./AppUpdateSetting";
import {
  AppearancePicker,
  AppFontPicker,
  ChatPalettePicker,
  TextSizePicker,
} from "./appearance-pickers";
import { BondBotReadinessCard } from "./BondBotReadinessCard";
import { ChatBubbleSettings } from "./ChatBubbleSettings";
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
  subscribe: (listener: () => void) => () => void;
  use: () => boolean;
  hideInAndroidApp?: boolean;
  /** Opt-in switches stay excluded from the "Turn all on / off" toggle for default features. */
  optIn?: boolean;
};

function flagSwitch(
  key: BondBotFeatureKey,
  label: string,
  hint: string,
  extra?: Pick<FeatureSwitch, "hideInAndroidApp" | "optIn">,
): FeatureSwitch {
  const flag = bondbotFeatures[key];
  return {
    id: key,
    label,
    hint,
    get: () => flag.get(),
    set: (on) => flag.set(on),
    subscribe: (listener) => flag.subscribe(listener),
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
  subscribe: (listener) => themeMotionPreference.subscribe(listener),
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
        { optIn: true },
      ),
      flagSwitch("stopAllButton", "Stop all", "One button to stop every working bot."),
      flagSwitch("voiceNotes", "Voice notes", "Tap to record voice notes in the message box."),
      flagSwitch("largeUploads", "Large uploads", "Send files up to 10 GiB in resumable pieces.", {
        hideInAndroidApp: true,
      }),
      flagSwitch(
        "timezonePrompt",
        "Timezone prompt",
        "Ask to switch when your device is in another timezone.",
        { optIn: true },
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
        subscribe: (listener) => reasoningPreference.subscribe(listener),
        use: () => reasoningPreference.use(),
      },
      {
        id: "typingEffect",
        label: "Typing effect",
        hint: "Replies arrive in a fast typewriter burst.",
        get: () => typingEffectPreference.get(),
        set: (on) => typingEffectPreference.set(on),
        subscribe: (listener) => typingEffectPreference.subscribe(listener),
        use: () => typingEffectPreference.use(),
      },
      flagSwitch("foldLongMessages", "Fold long messages", "Messages you send over 8 lines fold."),
      flagSwitch("modelSwitchFx", "Model switch wave", "A wave of pixels when you change model."),
      {
        id: "screenBackdrop",
        label: "Screen backdrop",
        hint: "Animated dots around scaled computer screens.",
        get: () => screenBackdropPreference.get(),
        set: (on) => screenBackdropPreference.set(on),
        subscribe: (listener) => screenBackdropPreference.subscribe(listener),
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

function LiveUpdatesRow() {
  const id = useId();
  const { chatPreferences, isLoading, chatSave } = useAccountChatPreferences();
  if (chatPreferences?.liveUpdates === undefined) return null;
  return (
    <SettingsRow
      label={
        <Label htmlFor={id} className="text-body font-normal text-foreground">
          Live work updates
        </Label>
      }
      description="Stream short progress bubbles as bots work instead of hiding steps."
      control={
        <Switch
          id={id}
          data-testid="bondbot-feature-liveUpdates"
          checked={chatPreferences.liveUpdates}
          disabled={chatSave.pending || isLoading}
          onCheckedChange={(liveUpdates) => chatSave.run({ liveUpdates })}
        />
      }
    />
  );
}

function AllFeaturesButton({ switches }: { switches: readonly FeatureSwitch[] }) {
  const subscribe = useCallback(
    (listener: () => void) => {
      const unsubscribers = switches.map((feature) => feature.subscribe(listener));
      return () => {
        for (const unsubscribe of unsubscribers) unsubscribe();
      };
    },
    [switches],
  );
  const getAllOn = useCallback(() => switches.every((feature) => feature.get()), [switches]);
  const allOn = useSyncExternalStore(subscribe, getAllOn, getAllOn);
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
  const appearance = useUiAppearancePreference();
  const chatPalette = chatPalettePreference.use();
  const [previewPalette, setPreviewPalette] = useState<ChatPalette | null>(null);
  const appFont = appFontPreference.use();
  const textSize = textSizePreference.use();
  const groups = FEATURE_GROUPS.map((group) => ({
    ...group,
    switches: group.switches.filter((feature) => !(feature.hideInAndroidApp && inAndroidApp)),
  }));
  const defaultSwitches = groups.flatMap((group) =>
    group.switches.filter((feature) => !feature.optIn),
  );

  return (
    <div className="space-y-8" data-testid="bondbot-settings-panel">
      <SettingsGroup title="Look" data-testid="bondbot-themes-settings">
        <SettingsRow
          label="Theme"
          description={
            namedTheme(appearance)?.backdrop
              ? "Animated pixel theme."
              : "Dark, Neon, Proton Mail, Monokai, Ebony, WhatsApp or animated."
          }
          control={
            <AppearancePicker value={appearance} onChange={(next) => setUiAppearance(next)} />
          }
        />
        <SettingsRow
          label="Syntax & tool colors"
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

      <SettingsGroup title="Chat colors" data-testid="bondbot-chat-colors-settings">
        <div className="px-4 py-3.5">
          <ChatBubbleSettings chatPalette={previewPalette ?? chatPalette} />
        </div>
      </SettingsGroup>

      {groups.map((group, index) => (
        <SettingsGroup
          key={group.title}
          title={group.title}
          action={index === 0 ? <AllFeaturesButton switches={defaultSwitches} /> : undefined}
          data-testid={`bondbot-features-${index}`}
        >
          {group.switches.map((feature) => (
            <FeatureSwitchRow key={feature.id} feature={feature} />
          ))}
          {group.title === "Chat & motion" ? <LiveUpdatesRow /> : null}
        </SettingsGroup>
      ))}

      <ChatSoundSettings />

      <BondBotReadinessCard />

      <AppUpdateSetting />

      {!desktopBridge() ? <DesktopDownloadSettings /> : null}
    </div>
  );
}
