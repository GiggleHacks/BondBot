// Local addition (BondBot): dedicated Settings tab organizing all BondBot additions,
// individually configurable optional feature toggles, themes, and sound audition controls.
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
import type { SettingsSection } from "../shell/shell-overlay-url";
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

type FeatureRowSpec = {
  key: BondBotFeatureKey;
  label: string;
  description: string;
  hideInAndroidApp?: boolean;
};

const WORKSPACE_FEATURES: readonly FeatureRowSpec[] = [
  {
    key: "quickModelSwitcher",
    label: "Header quick model switcher",
    description:
      "Clickable model chip in the chat header with starred models, most-used models, and switch animation.",
  },
  {
    key: "multiview",
    label: "Multiview workspace",
    description: "View 2 to 4 bot screens and chats side-by-side, with sidebar drag-to-tile.",
  },
  {
    key: "dockedScreen",
    label: "Screen docked above chat",
    description: "Show a monitor button in the chat header to dock a bot's live screen above chat.",
  },
  {
    key: "connectionBars",
    label: "Connection signal bars",
    description: "Show live connection quality bars and latency details in the chat header.",
  },
  {
    key: "hostStats",
    label: "Sidebar server stats",
    description: "Display live server CPU, RAM, and ping meters at the bottom of the sidebar.",
  },
  {
    key: "stopAllButton",
    label: "Stop all button",
    description: "Show a button at the bottom of the sidebar to stop all working bots at once.",
  },
  {
    key: "largeUploads",
    label: "Large file uploads (up to 10 GiB)",
    description: "Upload oversized files in resumable chunks on web and Windows desktop.",
    hideInAndroidApp: true,
  },
  {
    key: "voiceNotes",
    label: "Voice notes recorder",
    description: "Enable hold-to-talk voice note recording in the chat composer.",
  },
];

function FeatureFlagRow({ spec }: { spec: FeatureRowSpec }) {
  const id = useId();
  const checked = bondbotFeatures[spec.key].use();
  return (
    <SettingsRow
      label={
        <Label htmlFor={id} className="text-body font-normal text-foreground">
          {spec.label}
        </Label>
      }
      description={spec.description}
      control={
        <Switch
          id={id}
          data-testid={`bondbot-feature-${spec.key}`}
          checked={checked}
          onCheckedChange={(next) => bondbotFeatures[spec.key].set(next)}
        />
      }
    />
  );
}

export function BondBotSettingsPanel({
  showVpn = false,
  onOpenSection,
}: {
  showVpn?: boolean;
  onOpenSection?: (section: SettingsSection) => void;
}) {
  const inAndroidApp = typeof window !== "undefined" && "BondBotNative" in window;
  const [appearance, setAppearance] = useState<AppearancePreference>(() =>
    getUiAppearancePreference(),
  );
  const chatPalette = chatPalettePreference.use();
  const [previewPalette, setPreviewPalette] = useState<ChatPalette | null>(null);
  const appFont = appFontPreference.use();
  const textSize = textSizePreference.use();
  const typingEffect = typingEffectPreference.use();
  const showReasoning = reasoningPreference.use();
  const screenBackdrop = screenBackdropPreference.use();
  const themeMotion = themeMotionPreference.use();
  const foldLongMessages = bondbotFeatures.foldLongMessages.use();
  const forceAvatarMotion = bondbotFeatures.forceAvatarMotion.use();
  const featureStates = Object.fromEntries(
    WORKSPACE_FEATURES.map((spec) => [spec.key, bondbotFeatures[spec.key].use()]),
  ) as Record<BondBotFeatureKey, boolean>;

  const masterId = useId();
  const showReasoningId = useId();
  const typingEffectId = useId();
  const foldMessagesId = useId();
  const screenBackdropId = useId();
  const themeMotionId = useId();
  const avatarMotionId = useId();

  const workspaceFeatures = WORKSPACE_FEATURES.filter(
    (item) => !(item.hideInAndroidApp && inAndroidApp),
  );
  const themeMotionEnabled = themeMotionMoves(themeMotion, systemReducesMotion());
  const allFeaturesEnabled =
    workspaceFeatures.every((spec) => featureStates[spec.key]) &&
    showReasoning &&
    typingEffect &&
    foldLongMessages &&
    screenBackdrop &&
    themeMotionEnabled &&
    forceAvatarMotion;

  function setAllFeatures(enabled: boolean) {
    for (const spec of workspaceFeatures) {
      bondbotFeatures[spec.key].set(enabled);
    }
    reasoningPreference.set(enabled);
    typingEffectPreference.set(enabled);
    bondbotFeatures.foldLongMessages.set(enabled);
    screenBackdropPreference.set(enabled);
    themeMotionPreference.set(enabled ? "on" : "off");
    bondbotFeatures.forceAvatarMotion.set(enabled);
  }

  return (
    <div className="space-y-8" data-testid="bondbot-settings-panel">
      <SettingsGroup data-testid="bondbot-master-toggle">
        <SettingsRow
          label={
            <Label htmlFor={masterId} className="text-body font-medium text-foreground">
              Enable all BondBot features
            </Label>
          }
          description="Turn all optional BondBot features and chat effects on or off at once."
          control={
            <div className="flex items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="bondbot-features-turn-all-on"
                disabled={allFeaturesEnabled}
                onClick={() => setAllFeatures(true)}
              >
                Turn all on
              </Button>
              <Switch
                id={masterId}
                data-testid="bondbot-features-master-toggle"
                checked={allFeaturesEnabled}
                onCheckedChange={setAllFeatures}
              />
            </div>
          }
        />
      </SettingsGroup>

      <AppUpdateSetting />

      <SettingsGroup title="Optional features" data-testid="bondbot-optional-features">
        {workspaceFeatures.map((spec) => (
          <FeatureFlagRow key={spec.key} spec={spec} />
        ))}
      </SettingsGroup>

      <SettingsGroup title="Chat & motion effects" data-testid="bondbot-chat-effects">
        <SettingsRow
          label={
            <Label htmlFor={showReasoningId} className="text-body font-normal text-foreground">
              Show reasoning
            </Label>
          }
          description="Show a foldable thinking block above bot replies when reasoning is available."
          control={
            <Switch
              id={showReasoningId}
              data-testid="reasoning-toggle"
              checked={showReasoning}
              onCheckedChange={(checked) => reasoningPreference.set(checked)}
            />
          }
        />
        <SettingsRow
          label={
            <Label htmlFor={typingEffectId} className="text-body font-normal text-foreground">
              Typing effect
            </Label>
          }
          description="Animate incoming bot replies with a fast typewriter burst."
          control={
            <Switch
              id={typingEffectId}
              data-testid="typing-effect-toggle"
              checked={typingEffect}
              onCheckedChange={(checked) => typingEffectPreference.set(checked)}
            />
          }
        />
        <SettingsRow
          label={
            <Label htmlFor={foldMessagesId} className="text-body font-normal text-foreground">
              Fold long sent messages
            </Label>
          }
          description="Collapse messages you send over 8 lines behind a Show more button."
          control={
            <Switch
              id={foldMessagesId}
              data-testid="bondbot-feature-foldLongMessages"
              checked={foldLongMessages}
              onCheckedChange={(checked) => bondbotFeatures.foldLongMessages.set(checked)}
            />
          }
        />
        <SettingsRow
          label={
            <Label htmlFor={screenBackdropId} className="text-body font-normal text-foreground">
              Screen backdrop
            </Label>
          }
          description="Show an animated neuron-dot network in the bars around scaled computer screens."
          control={
            <Switch
              id={screenBackdropId}
              data-testid="screen-backdrop-toggle"
              checked={screenBackdrop}
              onCheckedChange={(checked) => screenBackdropPreference.set(checked)}
            />
          }
        />
        <SettingsRow
          label={
            <Label htmlFor={themeMotionId} className="text-body font-normal text-foreground">
              Theme animation
            </Label>
          }
          description={
            namedTheme(appearance)?.backdrop
              ? "Play the animated pixel backdrop behind the chat for your chosen animated theme."
              : "Plays pixel backdrop animations when you pick an animated theme (Corrupted, Void, or Abyss)."
          }
          control={
            <Switch
              id={themeMotionId}
              data-testid="theme-motion-toggle"
              checked={themeMotionEnabled}
              onCheckedChange={(checked) => themeMotionPreference.set(checked ? "on" : "off")}
            />
          }
        />
        <SettingsRow
          label={
            <Label htmlFor={avatarMotionId} className="text-body font-normal text-foreground">
              Animate avatars with reduced motion
            </Label>
          }
          description="Keep Operator and pixel avatars moving even when your OS has animation effects disabled."
          control={
            <Switch
              id={avatarMotionId}
              data-testid="bondbot-feature-forceAvatarMotion"
              checked={forceAvatarMotion}
              onCheckedChange={(checked) => bondbotFeatures.forceAvatarMotion.set(checked)}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Themes & typography" data-testid="bondbot-themes-settings">
        <SettingsRow
          label="Appearance"
          description="Choose from Dark, Neon, or the animated BondBot themes (Corrupted, Void, Abyss)."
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
          description="Highlight reasoning, tool calls, code, and headings with Spectrum palettes."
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

      <ChatSoundSettings />

      {showVpn && onOpenSection ? (
        <SettingsGroup title="Network & voice">
          <SettingsRow
            label="Per-bot WireGuard VPN"
            description="Upload, test, and lock WireGuard profiles with Kill Switch protection."
            control={
              <Button variant="outline" size="sm" onClick={() => onOpenSection("vpn")}>
                Open VPN
              </Button>
            }
          />
          <SettingsRow
            label="Voice notes & microphone"
            description="Configure your microphone input and built-in speech-to-text server."
            control={
              <Button variant="outline" size="sm" onClick={() => onOpenSection("voice")}>
                Open Voice
              </Button>
            }
          />
        </SettingsGroup>
      ) : null}

      {!desktopBridge() ? <DesktopDownloadSettings /> : null}
    </div>
  );
}
