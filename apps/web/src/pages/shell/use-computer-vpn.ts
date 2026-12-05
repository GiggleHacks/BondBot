import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { BotVpnStatus, ComputerVpnOverview, SetComputerVpnInput } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { toast } from "@rakazo/ui-web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { countryNameFor, UNKNOWN_COUNTRY } from "../../components/vpn/vpn-labels";
import type { OpsecWarning } from "../../components/vpn/vpn-opsec";
import { vpnOpsecWarnings } from "../../components/vpn/vpn-opsec";
import type { createSpaceRpc } from "../../lib/query/rpc";
import { useEventListener } from "../../lib/use-event-listener";
import { playVpnSound, primeVpnAudio } from "../../lib/vpn-sounds";

export interface ComputerVpnController {
  overview: ComputerVpnOverview | null;
  pendingBotId: string | null;
  refreshVpn: () => Promise<void>;
  setBotVpn: (input: SetComputerVpnInput) => Promise<BotVpnStatus | null>;
  /** Applies a fresh overview returned by a mutation such as one-click VPN setup. */
  applyOverview?: (next: ComputerVpnOverview) => void;
  /** Optional override for tests; production uses `rpc.computer.setupVpn()` via `useSave`. */
  setupVpn?: () => Promise<ComputerVpnOverview | undefined>;
  loadError?: string | null;
  /** Privacy problems in the live VPN state: shared addresses, leaks, mislabelled VPNs. */
  opsec?: OpsecWarning[];
  /** Opens Settings › VPN, where WireGuard files are uploaded and tested. */
  openVpnSettings?: () => void;
}

const POLL_MS = 15_000;

/** Nobody looks at a hidden tab, and an offline browser cannot answer. */
function pollingAllowed(): boolean {
  return document.visibilityState !== "hidden" && navigator.onLine !== false;
}

function vpnToastId(botId: string): string {
  return `vpn-down-${botId}`;
}

/** Privacy warnings already shown this browser session, so a reload does not repeat them. */
const OPSEC_SEEN_KEY = "bondbot.opsecSeen";

function opsecSeen(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(OPSEC_SEEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

/** Toasts each new shared-address or wrong-country warning once; outages have their own toast. */
function toastNewOpsecWarnings(warnings: OpsecWarning[], openBot?: (botId: string) => void): void {
  const seen = opsecSeen();
  let changed = false;
  for (const warning of warnings) {
    if (warning.kind !== "shared-ip" && warning.kind !== "wrong-country") continue;
    if (seen.has(warning.id)) continue;
    seen.add(warning.id);
    changed = true;
    const botId = warning.botIds[0];
    toast.warning(warning.message, {
      id: `opsec-${warning.id}`,
      duration: 15_000,
      action: openBot && botId ? { label: "Change VPN", onClick: () => openBot(botId) } : undefined,
    });
  }
  if (!changed) return;
  try {
    sessionStorage.setItem(OPSEC_SEEN_KEY, JSON.stringify([...seen].slice(-200)));
  } catch {
    // Private mode: the toast may show again next load.
  }
}

export function vpnOutageLabel(status: BotVpnStatus, overview: ComputerVpnOverview): string | null {
  if (!status.vpnProfile) return null;
  const profile = overview.profiles.find((entry) => entry.id === status.vpnProfile);
  if (!profile) return status.vpnProfile;
  const country =
    profile.countryCode === UNKNOWN_COUNTRY ? profile.name : countryNameFor(profile.countryCode);
  return profile.serverLabel && profile.serverLabel !== country
    ? `${country} (${profile.serverLabel})`
    : country;
}

export function isBotVpnBroken(status: BotVpnStatus | undefined): boolean {
  return (
    Boolean(status?.vpnProfile || status?.vpnLocked) &&
    (status?.state === "blocked" || status?.state === "fallback")
  );
}

/** Polls live per-computer VPN state and exit IPs, and exposes mutations. */
export function useComputerVpn({
  rpc,
  spaceId,
  refreshBots,
  openVpnSettings,
  botNames,
  onOpenBotVpn,
}: {
  rpc: ReturnType<typeof createSpaceRpc>;
  spaceId: string | undefined;
  refreshBots: (includeArchived?: boolean) => Promise<void>;
  openVpnSettings?: () => void;
  botNames?: ReadonlyMap<string, string>;
  onOpenBotVpn?: (botId: string) => void;
}): ComputerVpnController {
  const [overview, setOverview] = useState<ComputerVpnOverview | null>(null);
  const overviewRef = useRef<ComputerVpnOverview | null>(null);
  overviewRef.current = overview;
  const [pendingBotId, setPendingBotId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [polling, setPolling] = useState(pollingAllowed);
  // Counts requests, so an answer arriving after a newer request (or a space change) is dropped.
  const latestRequest = useRef(0);
  const previousStates = useRef(new Map<string, BotVpnStatus["state"]>());
  const alertedOutages = useRef(new Map<string, string>());
  const hasPolled = useRef(false);

  const botNamesRef = useRef(botNames);
  botNamesRef.current = botNames;
  const onOpenBotVpnRef = useRef(onOpenBotVpn);
  onOpenBotVpnRef.current = onOpenBotVpn;
  const openSettings = useRef(openVpnSettings);
  openSettings.current = openVpnSettings;

  const dismissTrackedToasts = useCallback(() => {
    for (const botId of alertedOutages.current.keys()) {
      toast.dismiss(vpnToastId(botId));
    }
    alertedOutages.current.clear();
    previousStates.current.clear();
    hasPolled.current = false;
  }, []);

  const updatePolling = () => setPolling(pollingAllowed());
  useEventListener(document, "visibilitychange", updatePolling);
  useEventListener(window, "online", updatePolling);
  useEventListener(window, "offline", updatePolling);

  const notifyOutages = useCallback((next: ComputerVpnOverview) => {
    if (!next.supported) return;
    const seen = new Set<string>();
    let playedSound = false;
    for (const [botId, status] of Object.entries(next.bots)) {
      seen.add(botId);
      const prevState = previousStates.current.get(botId);
      previousStates.current.set(botId, status.state);
      if (!isBotVpnBroken(status)) {
        if (alertedOutages.current.delete(botId)) {
          toast.dismiss(vpnToastId(botId));
        }
        continue;
      }
      const outageKey = `${status.state}:${status.vpnProfile ?? ""}`;
      if (alertedOutages.current.get(botId) === outageKey) continue;
      alertedOutages.current.set(botId, outageKey);

      if (hasPolled.current && prevState && prevState !== "blocked" && prevState !== "fallback") {
        if (!playedSound) {
          playVpnSound("error");
          playedSound = true;
        }
      }
      const botName = botNamesRef.current?.get(botId) ?? "Bot";
      const label = vpnOutageLabel(status, next);
      const where = label ? ` (${label})` : "";
      const message =
        status.state === "blocked"
          ? `${botName}'s VPN${where} stopped working. Internet is blocked by Kill Switch.`
          : `${botName}'s VPN${where} dropped. Traffic fell back to direct connection.`;
      const action = onOpenBotVpnRef.current
        ? { label: "Fix VPN", onClick: () => onOpenBotVpnRef.current?.(botId) }
        : openSettings.current
          ? { label: "VPN settings", onClick: () => openSettings.current?.() }
          : undefined;
      const notify = status.state === "blocked" ? toast.error : toast.warning;
      notify(message, {
        id: vpnToastId(botId),
        duration: 10_000,
        action,
      });
    }
    for (const botId of [...alertedOutages.current.keys()]) {
      if (!seen.has(botId)) {
        alertedOutages.current.delete(botId);
        previousStates.current.delete(botId);
        toast.dismiss(vpnToastId(botId));
      }
    }
    hasPolled.current = true;
  }, []);

  const refreshVpn = useCallback(async () => {
    if (!spaceId) return;
    const request = ++latestRequest.current;
    try {
      const next = await rpc.computer.vpnState();
      if (request !== latestRequest.current) return;
      setLoadError(null);
      notifyOutages(next);
      toastNewOpsecWarnings(
        vpnOpsecWarnings(next, (botId) => botNamesRef.current?.get(botId) ?? "A bot"),
        onOpenBotVpnRef.current,
      );
      // Same answer as the last one: keep the object so nothing downstream re-renders.
      setOverview((current) =>
        current && JSON.stringify(current) === JSON.stringify(next) ? current : next,
      );
    } catch (error) {
      if (request === latestRequest.current && !overviewRef.current) {
        setLoadError(
          error instanceof Error ? error.message : "Could not check the server's VPN status.",
        );
      }
      // Transient status poll failure should not break the shell.
    }
  }, [notifyOutages, rpc, spaceId]);

  // Another space's computers must not show while this one loads (or if it never answers).
  useEffect(() => {
    latestRequest.current += 1;
    dismissTrackedToasts();
    setOverview(null);
    setLoadError(null);
  }, [spaceId, dismissTrackedToasts]);

  useEffect(() => dismissTrackedToasts, [dismissTrackedToasts]);

  // Refreshes at once, then every 15 s; stops while the tab is hidden or offline and
  // refreshes once more when it comes back. A server without VPN support is not asked again.
  const [polls, setPolls] = useState(0);
  const unsupported = overview?.supported === false;
  useEffect(() => {
    if (spaceId && polling) void refreshVpn();
  }, [spaceId, polling, refreshVpn]);
  useTimeout(
    () => {
      void refreshVpn();
      setPolls((count) => count + 1);
    },
    spaceId && polling && !unsupported ? POLL_MS : null,
    `${spaceId}:${polls}`,
  );

  const setBotVpn = useCallback(
    async (input: SetComputerVpnInput): Promise<BotVpnStatus | null> => {
      primeVpnAudio();
      const previous = overviewRef.current?.bots[input.botId];
      setPendingBotId(input.botId);
      try {
        const updated = await rpc.computer.setVpn(input);
        if (input.profile === null) {
          playVpnSound("vpn-off");
        } else if (
          previous &&
          previous.vpnProfile === input.profile &&
          previous.vpnLocked !== input.locked
        ) {
          playVpnSound(input.locked ? "lock-on" : "lock-off");
        } else {
          playVpnSound("vpn-on");
        }
        if (input.switchToDedicated) {
          await bestEffort("refresh bots after a VPN change", refreshBots());
        }
        await refreshVpn();
        return updated;
      } catch (error) {
        playVpnSound("error");
        const message = error instanceof Error ? error.message : "Failed to update VPN settings";
        toast.error(message);
        return null;
      } finally {
        setPendingBotId((current) => (current === input.botId ? null : current));
      }
    },
    [refreshBots, refreshVpn, rpc],
  );

  const applyOverview = useCallback((next: ComputerVpnOverview) => {
    setLoadError(null);
    setOverview(next);
  }, []);

  const openVpnSettingsStable = useCallback(() => openSettings.current?.(), []);
  const opsec = useMemo(
    () => vpnOpsecWarnings(overview, (botId) => botNames?.get(botId) ?? "A bot"),
    [overview, botNames],
  );
  return useMemo(
    () => ({
      overview,
      pendingBotId,
      refreshVpn,
      setBotVpn,
      applyOverview,
      loadError,
      opsec,
      openVpnSettings: openVpnSettingsStable,
    }),
    [
      overview,
      pendingBotId,
      refreshVpn,
      setBotVpn,
      applyOverview,
      loadError,
      opsec,
      openVpnSettingsStable,
    ],
  );
}
