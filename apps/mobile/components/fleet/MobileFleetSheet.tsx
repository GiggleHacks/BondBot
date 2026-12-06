import type { BotVpnStatus, ComputerVpnOverview, VpnProfileInfo } from "@rakazo/contracts";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { FleetBotSummary, FleetInboxItem, FleetOverview } from "../../lib/fleet/fleet-api";
import {
  fetchMobileFleetInbox,
  fetchMobileFleetOverview,
  fetchMobileFleetVpn,
  formatFleetUsd,
  resolveMobileFleetInbox,
  rotateBotVpn,
  sendBulkFleetPrompt,
  stopAllFleetBots,
  switchBotVpnProfile,
} from "../../lib/fleet/fleet-api";
import { errorText } from "../../lib/api/user-error";
import { hapticImpact, hapticSelection } from "../../lib/native/haptics";
import { useMobileTokens } from "../../lib/native/native";

type FleetTab = "inbox" | "overview" | "vpn";

export interface MobileFleetSheetProps {
  initialTab?: FleetTab;
  onClose?: () => void;
}

function riskColor(risk: FleetInboxItem["risk"], destructive: string): string {
  if (risk === "high") return destructive;
  if (risk === "medium") return "#F59E0B";
  return "#22C55E";
}

function statusDotColor(status: FleetBotSummary["status"], destructive: string): string {
  if (status === "working") return "#3B82F6";
  if (status === "needs_you") return "#F59E0B";
  if (status === "vpn_alert" || status === "error") return destructive;
  return "#6B7280";
}

function kindLabel(kind: FleetInboxItem["kind"]): string {
  if (kind === "vpn_switch") return "VPN Switch";
  if (kind === "captcha_takeover") return "Takeover";
  if (kind === "tool_question") return "Question";
  return "Approval";
}

export function MobileFleetSheet({ initialTab = "inbox", onClose }: MobileFleetSheetProps) {
  const tokens = useMobileTokens();
  const router = useRouter();
  const [tab, setTab] = useState<FleetTab>(initialTab);
  const [overview, setOverview] = useState<FleetOverview | null>(null);
  const [inbox, setInbox] = useState<FleetInboxItem[]>([]);
  const [vpn, setVpn] = useState<ComputerVpnOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolvingIds, setResolvingIds] = useState<Set<string>>(() => new Set());
  const [stoppingAll, setStoppingAll] = useState(false);
  const [bulkPrompt, setBulkPrompt] = useState("");
  const [selectedBotIds, setSelectedBotIds] = useState<Set<string>>(() => new Set());
  const [sendingBulk, setSendingBulk] = useState(false);
  const [bulkStatus, setBulkStatus] = useState<string | null>(null);
  const [busyVpnBots, setBusyVpnBots] = useState<Set<string>>(() => new Set());

  const loadAll = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [overviewResult, inboxResult, vpnResult] = await Promise.allSettled([
        fetchMobileFleetOverview(),
        fetchMobileFleetInbox(),
        fetchMobileFleetVpn(),
      ]);
      if (overviewResult.status === "fulfilled") {
        setOverview(overviewResult.value);
      } else {
        setError(errorText(overviewResult.reason, "Could not load fleet status."));
      }
      if (inboxResult.status === "fulfilled") {
        setInbox(inboxResult.value);
      }
      if (vpnResult.status === "fulfilled") {
        setVpn(vpnResult.value);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const bots = overview?.bots ?? [];
  const lowRiskItems = useMemo(() => inbox.filter((item) => item.risk === "low"), [inbox]);
  const profilesById = useMemo(() => {
    const map = new Map<string, VpnProfileInfo>();
    for (const profile of vpn?.profiles ?? []) map.set(profile.id, profile);
    return map;
  }, [vpn]);

  async function resolveOne(item: FleetInboxItem, decision: "approve" | "deny") {
    hapticSelection();
    setResolvingIds((prev) => new Set(prev).add(item.id));
    try {
      const result = await resolveMobileFleetInbox([
        {
          id: item.id,
          botId: item.botId,
          kind: item.kind,
          decision,
          runId: item.runId,
          messageId: item.messageId,
        },
      ]);
      if (result.resolvedIds.includes(item.id)) {
        setInbox((prev) => prev.filter((entry) => entry.id !== item.id));
        void loadAll(true);
      } else if (result.failedIds.includes(item.id)) {
        Alert.alert("Could not update item", "The item may already have been resolved.");
      }
    } catch (err) {
      Alert.alert("Action failed", errorText(err, "Try again."));
    } finally {
      setResolvingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  }

  async function approveAllLowRisk() {
    if (lowRiskItems.length === 0) return;
    hapticImpact();
    const ids = lowRiskItems.map((item) => item.id);
    setResolvingIds((prev) => new Set([...prev, ...ids]));
    try {
      const result = await resolveMobileFleetInbox(
        lowRiskItems.map((item) => ({
          id: item.id,
          botId: item.botId,
          kind: item.kind,
          decision: "approve",
          runId: item.runId,
          messageId: item.messageId,
        })),
      );
      const resolvedSet = new Set(result.resolvedIds);
      setInbox((prev) => prev.filter((entry) => !resolvedSet.has(entry.id)));
      void loadAll(true);
    } catch (err) {
      Alert.alert("Batch approve failed", errorText(err, "Try again."));
    } finally {
      setResolvingIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
    }
  }

  function confirmStopAll() {
    hapticImpact();
    Alert.alert(
      "Stop all running bots?",
      "Every active bot run in this Space will be stopped immediately.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Stop All",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setStoppingAll(true);
              try {
                await stopAllFleetBots();
                await loadAll(true);
              } catch (err) {
                Alert.alert("Could not stop all bots", errorText(err, "Try again."));
              } finally {
                setStoppingAll(false);
              }
            })();
          },
        },
      ],
    );
  }

  function toggleBotSelection(botId: string) {
    hapticSelection();
    setSelectedBotIds((prev) => {
      const next = new Set(prev);
      if (next.has(botId)) next.delete(botId);
      else next.add(botId);
      return next;
    });
  }

  async function handleBulkSend() {
    const trimmed = bulkPrompt.trim();
    if (!trimmed) return;
    const targets = selectedBotIds.size > 0 ? [...selectedBotIds] : bots.map((b) => b.botId);
    if (targets.length === 0) return;
    hapticImpact();
    setSendingBulk(true);
    setBulkStatus(null);
    try {
      const result = await sendBulkFleetPrompt(targets, trimmed);
      setBulkPrompt("");
      const summary =
        result.failed.length > 0
          ? `Sent to ${result.sentIds.length} bots (${result.failed.length} failed).`
          : `Sent to ${result.sentIds.length} ${result.sentIds.length === 1 ? "bot" : "bots"}.`;
      setBulkStatus(summary);
      void loadAll(true);
    } catch (err) {
      setBulkStatus(errorText(err, "Could not send bulk prompt."));
    } finally {
      setSendingBulk(false);
    }
  }

  async function applyBotVpn(botId: string, profile: string | null, locked: boolean) {
    hapticSelection();
    setBusyVpnBots((prev) => new Set(prev).add(botId));
    try {
      const updated: BotVpnStatus = await switchBotVpnProfile(botId, profile, locked);
      setVpn((prev) =>
        prev
          ? {
              ...prev,
              bots: {
                ...prev.bots,
                [botId]: updated,
              },
            }
          : prev,
      );
      void loadAll(true);
    } catch (err) {
      Alert.alert("VPN switch failed", errorText(err, "Try again."));
    } finally {
      setBusyVpnBots((prev) => {
        const next = new Set(prev);
        next.delete(botId);
        return next;
      });
    }
  }

  async function handleRotateVpn(botId: string) {
    hapticImpact();
    setBusyVpnBots((prev) => new Set(prev).add(botId));
    try {
      const rotated = await rotateBotVpn(botId);
      setVpn((prev) =>
        prev
          ? {
              ...prev,
              bots: {
                ...prev.bots,
                [botId]: rotated.status,
              },
            }
          : prev,
      );
      void loadAll(true);
    } catch (err) {
      Alert.alert("VPN rotate failed", errorText(err, "Try again."));
    } finally {
      setBusyVpnBots((prev) => {
        const next = new Set(prev);
        next.delete(botId);
        return next;
      });
    }
  }

  function promptVpnPicker(bot: FleetBotSummary, botVpn: BotVpnStatus | undefined) {
    const profiles = (vpn?.profiles ?? []).filter((p) => p.up);
    const buttons: Array<{ text: string; style?: "cancel" | "destructive"; onPress?: () => void }> =
      profiles.slice(0, 6).map((profile) => ({
        text: `${profile.countryCode || "VPN"} · ${profile.name}${
          botVpn?.vpnProfile === profile.id ? " (Current)" : ""
        }`,
        onPress: () => void applyBotVpn(bot.botId, profile.id, botVpn?.vpnLocked ?? false),
      }));
    if (!botVpn?.vpnLocked) {
      buttons.push({
        text: botVpn?.vpnProfile ? "Direct (No VPN)" : "Direct (Current)",
        onPress: () => void applyBotVpn(bot.botId, null, false),
      });
    }
    buttons.push({ text: "Cancel", style: "cancel" });
    Alert.alert(`VPN for ${bot.name}`, "Choose a tunnel profile for this bot's computer.", buttons);
  }

  function openBotChat(botId: string) {
    onClose?.();
    router.push({ pathname: "/thread", params: { botId } });
  }

  return (
    <View style={[styles.root, { backgroundColor: tokens.background }]}>
      {/* Segmented tab bar */}
      <View style={[styles.tabBar, { backgroundColor: tokens.muted }]}>
        {(
          [
            { id: "inbox", label: `Needs You (${inbox.length})` },
            { id: "overview", label: `Fleet (${bots.length})` },
            { id: "vpn", label: "VPN" },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                hapticSelection();
                setTab(item.id);
              }}
              style={[
                styles.tabButton,
                active && { backgroundColor: tokens.card, borderColor: tokens.border },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.tabLabel,
                  { color: active ? tokens.foreground : tokens.mutedForeground },
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadAll(true)}
            tintColor={tokens.foreground}
          />
        }
      >
        {error ? (
          <View style={[styles.banner, { borderColor: tokens.destructive }]}>
            <Text style={{ color: tokens.destructive, fontSize: 13 }}>{error}</Text>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator color={tokens.foreground} />
            <Text style={[styles.mutedText, { color: tokens.mutedForeground }]}>
              Loading fleet status…
            </Text>
          </View>
        ) : tab === "inbox" ? (
          <View style={styles.section}>
            {lowRiskItems.length > 1 ? (
              <Pressable
                onPress={() => void approveAllLowRisk()}
                style={[styles.primaryButton, { backgroundColor: tokens.primary }]}
              >
                <Text style={[styles.primaryButtonText, { color: tokens.primaryForeground }]}>
                  Approve All Low-Risk ({lowRiskItems.length})
                </Text>
              </Pressable>
            ) : null}

            {inbox.length === 0 ? (
              <View style={[styles.card, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
                <Text style={[styles.cardTitle, { color: tokens.foreground }]}>All clear</Text>
                <Text style={[styles.mutedText, { color: tokens.mutedForeground }]}>
                  No bots are waiting for your approval, question response, or takeover.
                </Text>
              </View>
            ) : (
              inbox.map((item) => {
                const busy = resolvingIds.has(item.id);
                return (
                  <View
                    key={item.id}
                    style={[styles.card, { backgroundColor: tokens.card, borderColor: tokens.border }]}
                  >
                    <View style={styles.rowBetween}>
                      <Pressable onPress={() => openBotChat(item.botId)}>
                        <Text style={[styles.botName, { color: tokens.foreground }]}>
                          {item.botName}
                        </Text>
                      </Pressable>
                      <View style={styles.badgeRow}>
                        <View style={[styles.pill, { backgroundColor: tokens.muted }]}>
                          <Text style={[styles.pillText, { color: tokens.mutedForeground }]}>
                            {kindLabel(item.kind)}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.pill,
                            { backgroundColor: riskColor(item.risk, tokens.destructive) },
                          ]}
                        >
                          <Text style={styles.riskPillText}>{item.risk.toUpperCase()}</Text>
                        </View>
                      </View>
                    </View>
                    <Text style={[styles.cardTitle, { color: tokens.foreground }]}>
                      {item.title}
                    </Text>
                    {item.detail ? (
                      <Text
                        numberOfLines={4}
                        style={[styles.detailText, { color: tokens.mutedForeground }]}
                      >
                        {item.detail}
                      </Text>
                    ) : null}
                    <View style={styles.actionRow}>
                      <Pressable
                        disabled={busy}
                        onPress={() => void resolveOne(item, "approve")}
                        style={[
                          styles.actionButton,
                          { backgroundColor: tokens.primary, opacity: busy ? 0.6 : 1 },
                        ]}
                      >
                        <Text style={[styles.actionButtonText, { color: tokens.primaryForeground }]}>
                          {busy ? "Working…" : "Approve"}
                        </Text>
                      </Pressable>
                      <Pressable
                        disabled={busy}
                        onPress={() => void resolveOne(item, "deny")}
                        style={[
                          styles.actionButton,
                          {
                            backgroundColor: tokens.muted,
                            borderWidth: 1,
                            borderColor: tokens.border,
                            opacity: busy ? 0.6 : 1,
                          },
                        ]}
                      >
                        <Text style={[styles.actionButtonText, { color: tokens.destructive }]}>
                          Deny
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        ) : tab === "overview" ? (
          <View style={styles.section}>
            {/* Summary metrics */}
            <View style={styles.metricsGrid}>
              {[
                { label: "Working", value: String(overview?.runningCount ?? 0) },
                { label: "Needs You", value: String(overview?.needsYouCount ?? inbox.length) },
                { label: "VPN Alerts", value: String(overview?.vpnAlertCount ?? 0) },
                { label: "Today", value: formatFleetUsd(overview?.todayCostUsd ?? 0) },
              ].map((metric) => (
                <View
                  key={metric.label}
                  style={[
                    styles.metricCard,
                    { backgroundColor: tokens.card, borderColor: tokens.border },
                  ]}
                >
                  <Text style={[styles.metricValue, { color: tokens.foreground }]}>
                    {metric.value}
                  </Text>
                  <Text style={[styles.metricLabel, { color: tokens.mutedForeground }]}>
                    {metric.label}
                  </Text>
                </View>
              ))}
            </View>

            {/* Emergency Stop All */}
            <Pressable
              disabled={stoppingAll}
              onPress={confirmStopAll}
              style={[
                styles.stopAllButton,
                { borderColor: tokens.destructive, opacity: stoppingAll ? 0.6 : 1 },
              ]}
            >
              <Text style={[styles.stopAllText, { color: tokens.destructive }]}>
                {stoppingAll ? "Stopping all bots…" : "Stop All Running Bots"}
              </Text>
            </Pressable>

            {/* Bulk Prompt composer */}
            <View
              style={[styles.card, { backgroundColor: tokens.card, borderColor: tokens.border }]}
            >
              <Text style={[styles.cardTitle, { color: tokens.foreground }]}>Bulk Prompt</Text>
              <Text style={[styles.mutedText, { color: tokens.mutedForeground }]}>
                {selectedBotIds.size > 0
                  ? `Sending to ${selectedBotIds.size} selected ${selectedBotIds.size === 1 ? "bot" : "bots"}`
                  : `Sending to all ${bots.length} bots (tap chips below to filter)`}
              </Text>
              <View style={styles.chipWrap}>
                {bots.map((bot) => {
                  const selected = selectedBotIds.has(bot.botId);
                  return (
                    <Pressable
                      key={bot.botId}
                      onPress={() => toggleBotSelection(bot.botId)}
                      style={[
                        styles.botChip,
                        {
                          backgroundColor: selected ? tokens.primary : tokens.muted,
                          borderColor: selected ? tokens.primary : tokens.border,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "600",
                          color: selected ? tokens.primaryForeground : tokens.foreground,
                        }}
                      >
                        {bot.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <TextInput
                multiline
                placeholder="Send a prompt to your fleet…"
                placeholderTextColor={tokens.mutedForeground}
                value={bulkPrompt}
                onChangeText={setBulkPrompt}
                editable={!sendingBulk}
                style={[
                  styles.promptInput,
                  {
                    backgroundColor: tokens.muted,
                    color: tokens.foreground,
                    borderColor: tokens.border,
                  },
                ]}
              />
              <Pressable
                disabled={sendingBulk || !bulkPrompt.trim() || bots.length === 0}
                onPress={() => void handleBulkSend()}
                style={[
                  styles.primaryButton,
                  {
                    backgroundColor: tokens.primary,
                    opacity: sendingBulk || !bulkPrompt.trim() || bots.length === 0 ? 0.5 : 1,
                  },
                ]}
              >
                <Text style={[styles.primaryButtonText, { color: tokens.primaryForeground }]}>
                  {sendingBulk ? "Sending…" : "Send Bulk Prompt"}
                </Text>
              </Pressable>
              {bulkStatus ? (
                <Text style={[styles.mutedText, { color: tokens.mutedForeground }]}>
                  {bulkStatus}
                </Text>
              ) : null}
            </View>

            {/* Fleet bot list */}
            {bots.map((bot) => (
              <Pressable
                key={bot.botId}
                onPress={() => openBotChat(bot.botId)}
                style={[styles.card, { backgroundColor: tokens.card, borderColor: tokens.border }]}
              >
                <View style={styles.rowBetween}>
                  <View style={styles.statusRow}>
                    <View
                      style={[
                        styles.statusDot,
                        { backgroundColor: statusDotColor(bot.status, tokens.destructive) },
                      ]}
                    />
                    <Text style={[styles.botName, { color: tokens.foreground }]}>{bot.name}</Text>
                  </View>
                  <Text style={[styles.mutedSmall, { color: tokens.mutedForeground }]}>
                    {bot.vpnCountryCode ? `VPN ${bot.vpnCountryCode}` : "Direct"} ·{" "}
                    {formatFleetUsd(bot.todayCostUsd)}
                  </Text>
                </View>
                {bot.activeToolStep || bot.model ? (
                  <Text
                    numberOfLines={1}
                    style={[styles.mutedSmall, { color: tokens.mutedForeground }]}
                  >
                    {bot.activeToolStep ?? bot.model}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </View>
        ) : (
          /* Tab 3: Quick VPN Switcher per bot */
          <View style={styles.section}>
            {!vpn?.supported ? (
              <View style={[styles.card, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
                <Text style={[styles.cardTitle, { color: tokens.foreground }]}>
                  VPN not configured on this server
                </Text>
                <Text style={[styles.mutedText, { color: tokens.mutedForeground }]}>
                  Enable WireGuard VPN profiles in server Settings to route bots through dedicated
                  tunnels.
                </Text>
              </View>
            ) : (
              bots.map((bot) => {
                const botVpn = vpn.bots[bot.botId];
                const profile = botVpn?.vpnProfile ? profilesById.get(botVpn.vpnProfile) : null;
                const busy = busyVpnBots.has(bot.botId);
                return (
                  <View
                    key={bot.botId}
                    style={[styles.card, { backgroundColor: tokens.card, borderColor: tokens.border }]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={[styles.botName, { color: tokens.foreground }]}>{bot.name}</Text>
                      <View style={[styles.pill, { backgroundColor: tokens.muted }]}>
                        <Text style={[styles.pillText, { color: tokens.foreground }]}>
                          {profile
                            ? `${profile.countryCode} · ${profile.name}`
                            : botVpn?.state === "blocked"
                              ? "Blocked (Kill Switch)"
                              : "Direct"}
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.mutedSmall, { color: tokens.mutedForeground }]}>
                      {botVpn?.exitIp
                        ? `Exit IP: ${botVpn.exitIp}${botVpn.exitCountry ? ` (${botVpn.exitCountry})` : ""}`
                        : "Using direct host connection"}
                      {botVpn?.vpnLocked ? " · Kill Switch ON" : ""}
                    </Text>
                    <View style={styles.actionRow}>
                      <Pressable
                        disabled={busy}
                        onPress={() => promptVpnPicker(bot, botVpn)}
                        style={[
                          styles.actionButton,
                          { backgroundColor: tokens.primary, opacity: busy ? 0.6 : 1 },
                        ]}
                      >
                        <Text style={[styles.actionButtonText, { color: tokens.primaryForeground }]}>
                          {busy ? "Switching…" : "Switch Tunnel"}
                        </Text>
                      </Pressable>
                      <Pressable
                        disabled={busy || (vpn.profiles?.length ?? 0) === 0}
                        onPress={() => void handleRotateVpn(bot.botId)}
                        style={[
                          styles.actionButton,
                          {
                            backgroundColor: tokens.muted,
                            borderWidth: 1,
                            borderColor: tokens.border,
                            opacity: busy || (vpn.profiles?.length ?? 0) === 0 ? 0.5 : 1,
                          },
                        ]}
                      >
                        <Text style={[styles.actionButtonText, { color: tokens.foreground }]}>
                          Rotate IP
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabBar: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 8,
    padding: 4,
    borderRadius: 12,
    gap: 4,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 9,
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
  },
  tabLabel: { fontSize: 13, fontWeight: "600" },
  scrollContent: { padding: 16, paddingBottom: 36, gap: 12 },
  section: { gap: 12 },
  centered: { alignItems: "center", paddingVertical: 40, gap: 10 },
  banner: { borderWidth: 1, borderRadius: 12, padding: 12 },
  card: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
  },
  cardTitle: { fontSize: 15, fontWeight: "600" },
  botName: { fontSize: 15, fontWeight: "700" },
  detailText: { fontSize: 13, lineHeight: 18 },
  mutedText: { fontSize: 13, lineHeight: 18 },
  mutedSmall: { fontSize: 12 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  badgeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 11, fontWeight: "600" },
  riskPillText: { fontSize: 10, fontWeight: "700", color: "#FFFFFF" },
  actionRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  actionButton: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: "center" },
  actionButtonText: { fontSize: 14, fontWeight: "600" },
  primaryButton: { paddingVertical: 12, borderRadius: 12, alignItems: "center" },
  primaryButtonText: { fontSize: 14, fontWeight: "700" },
  stopAllButton: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  stopAllText: { fontSize: 14, fontWeight: "700" },
  metricsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metricCard: {
    width: "48%",
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 2,
  },
  metricValue: { fontSize: 20, fontWeight: "700" },
  metricLabel: { fontSize: 12 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  botChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  promptInput: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    minHeight: 76,
    textAlignVertical: "top",
    fontSize: 14,
  },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusDot: { width: 9, height: 9, borderRadius: 999 },
});
