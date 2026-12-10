import { useLingui } from "@lingui/react/macro";
import type { ModelHeaderRow } from "@rakazo/contracts";
import { serverHeadersFromRows } from "@rakazo/contracts";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useContext, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { HeaderRowsEditor } from "../components/integrations/header-rows-editor";
import { NativeActionButton } from "../components/native/native-action-button";
import { cancelHeaderOptions, trailingHeaderOptions } from "../components/native/sheet-header";
import { SettingsGroup, SettingsRow } from "../components/settings/settings-group";
import { LongPressMenu } from "../components/ui/long-press-menu";
import { currentApiBase } from "../lib/api/api";
import { forgetSavedServer, resetApiBase, saveApiBase } from "../lib/api/api-server";
import {
  apiBaseWarning,
  defaultApiBase,
  displaySavedServer,
  normalizeApiBase,
  probeApiBase,
  usesCustomApiBase,
} from "../lib/api/endpoint";
import type { SavedServer } from "../lib/api/saved-servers";
import { serverHeaders } from "../lib/api/server-headers";
import type { ServerProfile } from "../lib/api/server-profiles";
import {
  loadServerProfiles,
  quickSwitchServerProfile,
  savedHeadersForOrigin,
} from "../lib/api/server-profiles";
import { errorText } from "../lib/api/user-error";
import { CallKeyboardContext } from "../lib/calls/call-keyboard-context";
import { useSideInsets } from "../lib/layout/side-insets";
import { announceToScreenReader } from "../lib/native/announce";
import { useMobileTokens, useResolvedAppearance } from "../lib/native/native";
import { confirmUnsentSendLoss } from "../lib/thread/send/unsent-send-warning";

export default function ServerScreen() {
  const call = useContext(CallKeyboardContext);
  const sideInsets = useSideInsets();
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const router = useRouter();
  const current = currentApiBase();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const adding = mode === "add";
  const [draft, setDraft] = useState(adding ? "" : current);
  const [headerRows, setHeaderRows] = useState<ModelHeaderRow[]>(() =>
    adding ? [] : Object.entries(serverHeaders(current)).map(([name, value]) => ({ name, value })),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [profiles, setProfiles] = useState<ServerProfile[]>([]);
  const colorScheme = useResolvedAppearance();
  const active = useRef(true);
  const saving = useRef(false);
  const removing = useRef(new Set<string>());

  useEffect(() => {
    void loadServerProfiles().then((loaded) => {
      if (active.current) setProfiles(loaded);
    });
    return () => {
      active.current = false;
    };
  }, []);

  function close() {
    if (!active.current) return;
    active.current = false;
    if (router.canGoBack()) router.back();
    else router.replace("/sign-in");
  }

  // Save keeps focus while the check runs, so each failure is spoken as well as shown.
  function fail(message: string) {
    setError(message);
    announceToScreenReader(message);
  }

  const parsedDraft = normalizeApiBase(draft, { upgradePublicHttp: true });
  const warning = parsedDraft.ok ? apiBaseWarning(parsedDraft.url) : null;

  // A saved server brings the headers it was set up with; typing an address uses the rows.
  async function save(target?: SavedServer) {
    // A switch to a server whose removal is still running would list it again once it lands.
    if (saving.current || (target && removing.current.has(target.apiBase))) return;
    // Held across the confirmation, so a second submit cannot start a parallel switch.
    saving.current = true;
    try {
      setPending(true);
      setError(null);
      let headers: Record<string, string>;
      try {
        headers = target ? target.headers : serverHeadersFromRows(headerRows);
      } catch (headerError) {
        fail(errorText(headerError));
        return;
      }
      const probed = await probeApiBase(target ? target.apiBase : draft, fetch, headers);
      if (!active.current) return;
      if (!probed.ok) {
        fail(probed.error);
        return;
      }
      // Asked once the switch can happen. Only a different server clears the device; the same
      // address saves without a switch.
      if (probed.url !== current && !(await confirmUnsentSendLoss("server-switch"))) return;
      if (!active.current) return;
      const saved = target
        ? await quickSwitchServerProfile({ apiBase: probed.url, headers })
        : await saveApiBase(probed.url, headers);
      if (!saved.ok) {
        fail(saved.error);
        return;
      }
      close();
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  async function forget(apiBase: string) {
    // A switch in progress records its server when it lands, which would bring this one back.
    if (saving.current) return;
    if (removing.current.has(apiBase)) return;
    removing.current.add(apiBase);
    try {
      if (!(await forgetSavedServer(apiBase))) {
        if (active.current) fail(t`Could not remove the server`);
        return;
      }
      if (active.current) {
        setError(null);
        setProfiles(await loadServerProfiles());
      }
    } finally {
      removing.current.delete(apiBase);
    }
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    setError(null);
    // Preserve per-origin headers automatically when re-entering an already-saved server address.
    if (headerRows.length === 0) {
      const remembered = savedHeadersForOrigin(value);
      const entries = Object.entries(remembered);
      if (entries.length > 0) {
        setHeaderRows(entries.map(([name, val]) => ({ name, value: val })));
      }
    }
  }

  function profileDetail(profile: ServerProfile): string {
    const parts: string[] = [];
    if (profile.isCurrent) parts.push("Connected");
    if (profile.hasSavedSession) parts.push("Signed in");
    else parts.push("Sign-in required");
    const headerCount = Object.keys(profile.headers).length;
    if (headerCount > 0) {
      parts.push(`${headerCount} ${headerCount === 1 ? "header" : "headers"} saved`);
    }
    return parts.join(", ");
  }

  const activeProfile = profiles.find((entry) => entry.isCurrent) ?? null;
  const switchableProfiles = profiles.filter((entry) => !entry.isCurrent);

  async function restoreDefault() {
    if (saving.current) return;
    // Held across the confirmation, like save, so the two cannot run a switch in parallel.
    saving.current = true;
    try {
      if (usesCustomApiBase(current) && !(await confirmUnsentSendLoss("server-switch"))) return;
      setPending(true);
      setError(null);
      const saved = await resetApiBase();
      if (!active.current) return;
      if (!saved.ok) {
        fail(saved.error);
        return;
      }
      close();
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: tokens.background }}>
      <Stack.Screen
        options={{
          title: t`Server`,
          ...cancelHeaderOptions(t`Cancel`, close),
          ...trailingHeaderOptions(pending ? t`Checking…` : t`Save`, () => void save(), pending),
        }}
      />
      <KeyboardAvoidingView
        enabled={!call}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          style={sideInsets}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
        >
          <TextInput
            testID="server-address"
            accessibilityLabel={t`Server`}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            editable={!pending}
            keyboardType="url"
            onChangeText={handleDraftChange}
            onSubmitEditing={() => void save()}
            placeholder={defaultApiBase()}
            placeholderTextColor={tokens.mutedForeground}
            returnKeyType="go"
            style={{
              backgroundColor: tokens.muted,
              borderRadius: 13,
              padding: 16,
              color: tokens.foreground,
              fontSize: 16,
            }}
            textContentType="URL"
            value={draft}
          />
          {warning ? (
            <Text style={{ color: tokens.mutedForeground, marginTop: 12, fontSize: 13 }}>
              {warning}
            </Text>
          ) : null}
          <HeaderRowsEditor
            rows={headerRows}
            onChange={(rows) => {
              setHeaderRows(rows);
              setError(null);
            }}
            disabled={pending}
          />
          {error ? (
            <Text accessibilityRole="alert" style={{ color: tokens.destructive, marginTop: 12 }}>
              {error}
            </Text>
          ) : null}
          <View style={{ marginTop: 28, gap: 28 }}>
            <SettingsGroup>
              <SettingsRow
                accessibilityRole="button"
                title={t`Pair with computer`}
                disabled={pending}
                dimmed={pending}
                chevron="right"
                onPress={() => router.push("/pair")}
              />
            </SettingsGroup>
            {activeProfile ? (
              <SettingsGroup label="Active server">
                <SettingsRow
                  title={activeProfile.displayName}
                  detail={profileDetail(activeProfile)}
                  value={activeProfile.isDefault ? "Default" : "Active"}
                />
              </SettingsGroup>
            ) : null}
            <SettingsGroup
              label="Quick switch servers"
              footer="Sessions and custom headers are saved per server origin so switching back keeps you signed in."
            >
              {switchableProfiles.map((entry) =>
                entry.isDefault ? (
                  <SettingsRow
                    key={entry.apiBase}
                    accessibilityRole="button"
                    title={entry.displayName}
                    detail={profileDetail(entry)}
                    value="Default"
                    disabled={pending}
                    dimmed={pending}
                    onPress={() => void save({ apiBase: entry.apiBase, headers: entry.headers })}
                  />
                ) : (
                  <LongPressMenu
                    key={entry.apiBase}
                    colorScheme={colorScheme}
                    title={displaySavedServer(entry.apiBase)}
                    actions={[
                      {
                        id: "remove",
                        title: t`Remove`,
                        image: "trash",
                        attributes: { destructive: true },
                      },
                    ]}
                    onPressAction={() => void forget(entry.apiBase)}
                  >
                    {(onLongPress) => (
                      <SettingsRow
                        accessibilityRole="button"
                        title={entry.displayName}
                        detail={profileDetail(entry)}
                        value={entry.hasSavedSession ? "Switch" : undefined}
                        disabled={pending}
                        dimmed={pending}
                        onPress={() =>
                          void save({ apiBase: entry.apiBase, headers: entry.headers })
                        }
                        onLongPress={onLongPress}
                      />
                    )}
                  </LongPressMenu>
                ),
              )}
            </SettingsGroup>
          </View>
          {usesCustomApiBase(current) || draft.trim() !== current ? (
            <NativeActionButton
              disabled={pending}
              label={t`Use default server`}
              onPress={() => void restoreDefault()}
              prominence="plain"
              style={{ marginTop: 28, alignSelf: "center" }}
            />
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
