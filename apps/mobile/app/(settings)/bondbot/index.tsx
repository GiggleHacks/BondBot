import { useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { AccountChatPreferencesPatch } from "@rakazo/contracts";
import {
  APPEARANCE_PREFERENCES,
  namedTheme,
  normalizeAppearancePreference,
} from "@rakazo/ui-tokens";
import type { AudioPlayer } from "expo-audio";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  SettingsGroup,
  SettingsRow,
  SettingsSwitch,
  useStackedSettings,
} from "../../../components/settings/settings-group";
import { MenuPicker } from "../../../components/ui/menu-picker";
import {
  getCachedAppearancePreference,
  setAppearancePreference,
  subscribeAppearance,
} from "../../../lib/appearance/appearance";
import { useSideInsets } from "../../../lib/layout/side-insets";
import { useThemedStyles } from "../../../lib/native/native";
import { accountRpcQuery, queryClient, useSave } from "../../../lib/query/query";
import { useScreenQuery } from "../../../lib/query/screen-query";
import { ACCOUNT_SETTINGS } from "../../../lib/query/settings-target";
import { createSettingsPageStyles } from "../../../lib/settings/settings-page-styles";

type PreviewSoundId = "sent" | "working" | "attention" | "error";

const SOUND_ASSETS: Record<PreviewSoundId, number> = {
  sent: require("../../../assets/sounds/sent.m4a") as number,
  working: require("../../../assets/sounds/working.m4a") as number,
  attention: require("../../../assets/sounds/attention.m4a") as number,
  error: require("../../../assets/sounds/error.m4a") as number,
};

const SOUND_ROWS: readonly { id: PreviewSoundId; title: string; detail: string }[] = [
  { id: "sent", title: "Message sent", detail: "Tap to preview" },
  { id: "working", title: "Tool activity", detail: "Tap to preview" },
  { id: "attention", title: "Needs attention", detail: "Tap to preview" },
  { id: "error", title: "Error", detail: "Tap to preview" },
];

export default function BondBotSettings() {
  const { t } = useLingui();
  const sideInsets = useSideInsets();
  const styles = useThemedStyles(createSettingsPageStyles);
  const stacked = useStackedSettings();
  const meRead = accountRpcQuery("me");
  const { data: me, isLoading: loadingAccount } = useScreenQuery(meRead);
  const appearance = useSyncExternalStore(
    subscribeAppearance,
    getCachedAppearancePreference,
    getCachedAppearancePreference,
  );
  const chatSave = useSave({
    target: ACCOUNT_SETTINGS,
    save: async (chatPreferences: AccountChatPreferencesPatch, send) => {
      queryClient.setQueryData(
        meRead.queryKey,
        await send("preferences/update", { chatPreferences }),
      );
    },
    stale: [meRead.queryKey],
    onFailed: () => Alert.alert(t`Could not save`),
  });

  const [playing, setPlaying] = useState<{ id: PreviewSoundId; seq: number } | null>(null);
  const playerRef = useRef<AudioPlayer | null>(null);
  const subRef = useRef<{ remove: () => void } | null>(null);

  const previewTokenRef = useRef(0);

  function stopPreview() {
    previewTokenRef.current += 1;
    subRef.current?.remove();
    subRef.current = null;
    const active = playerRef.current;
    playerRef.current = null;
    if (active) {
      try {
        active.pause();
        active.remove();
      } catch {
        // Already released.
      }
    }
    setPlaying(null);
  }

  useTimeout(stopPreview, playing ? 3000 : null, playing?.seq);
  useEffect(() => () => stopPreview(), []);

  async function togglePreview(id: PreviewSoundId) {
    if (playing?.id === id) {
      stopPreview();
      return;
    }
    const seq = (playing?.seq ?? 0) + 1;
    stopPreview();
    const token = previewTokenRef.current;
    setPlaying({ id, seq });
    try {
      const { createAudioPlayer } = await import("expo-audio");
      if (token !== previewTokenRef.current) return;
      const player = createAudioPlayer(SOUND_ASSETS[id]);
      if (token !== previewTokenRef.current) {
        player.remove();
        return;
      }
      playerRef.current = player;
      subRef.current = player.addListener("playbackStatusUpdate", (status) => {
        if (status.didJustFinish && playerRef.current === player) stopPreview();
      });
      player.play();
    } catch {
      if (token === previewTokenRef.current) stopPreview();
    }
  }

  const chatSaveDisabled = loadingAccount || chatSave.pending;

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <ScrollView
        style={sideInsets}
        contentContainerStyle={[styles.content, stacked && styles.compactContent]}
        contentInsetAdjustmentBehavior="automatic"
      >
        <SettingsGroup label="Themes">
          <MenuPicker
            label={t`Appearance`}
            choices={APPEARANCE_PREFERENCES.map((key) => ({
              key,
              label: key === "dark" ? t`Dark` : (namedTheme(key)?.name ?? key),
            }))}
            onChange={(value) => void setAppearancePreference(normalizeAppearancePreference(value))}
            value={appearance}
          />
        </SettingsGroup>

        <SettingsGroup label="Sounds">
          {me?.chatPreferences?.notificationSounds !== undefined ? (
            <SettingsSwitch
              label="Play sounds while bots work"
              detail="Turn chat and alert sounds on or off across your account."
              value={me.chatPreferences.notificationSounds}
              disabled={chatSaveDisabled}
              onChange={(notificationSounds) => chatSave.run({ notificationSounds })}
            />
          ) : null}
          {SOUND_ROWS.map((row) => {
            const active = playing?.id === row.id;
            return (
              <SettingsRow
                key={row.id}
                accessibilityRole="button"
                title={row.title}
                detail={active ? "Playing preview..." : row.detail}
                value={active ? "Stop" : "Play"}
                onPress={() => void togglePreview(row.id)}
              />
            );
          })}
        </SettingsGroup>

        {me?.chatPreferences ? (
          <SettingsGroup label="Chat controls">
            {me.chatPreferences.liveUpdates !== undefined ? (
              <SettingsSwitch
                label="Live work updates"
                detail="Stream short progress bubbles as bots work instead of hiding steps."
                value={me.chatPreferences.liveUpdates}
                disabled={chatSaveDisabled}
                onChange={(liveUpdates) => chatSave.run({ liveUpdates })}
              />
            ) : null}
            <SettingsSwitch
              label={t`Model picker in chat`}
              value={Boolean(me.chatPreferences.composerModelPicker)}
              disabled={chatSaveDisabled}
              onChange={(composerModelPicker) => chatSave.run({ composerModelPicker })}
            />
            <SettingsSwitch
              label={t`Stream replies`}
              value={Boolean(me.chatPreferences.streamReplies)}
              disabled={chatSaveDisabled}
              onChange={(streamReplies) => chatSave.run({ streamReplies })}
            />
          </SettingsGroup>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
