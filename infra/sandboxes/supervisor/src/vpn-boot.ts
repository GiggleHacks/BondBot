import { bestEffort } from "@rakazo/logging";
import type Docker from "dockerode";
import { computerControlEndpoint, controlEnsureGeo } from "./computer-control.js";
import { computerBridgeNameFor, containerNameFor } from "./computer-spec.js";
import { computerDns, docker } from "./context.js";
import { computerEgressMode } from "./egress.js";
import type { VpnGeoInput } from "./vpn-geo.js";
import { syncContainerGeoProfile } from "./vpn-geo.js";
import type { HostVpnStatusResponse } from "./vpn-manager.js";
import { fetchHostVpnStatus, vpnSocketPath } from "./vpn-manager.js";

function geoInputFromStatus(status: HostVpnStatusResponse, homeKey: string): VpnGeoInput | null {
  const bridge = computerBridgeNameFor(homeKey);
  const bridgeState = status.bridges[bridge];
  if (!bridgeState?.profile) return null;
  const prof = status.profiles.find((p) => p.id === bridgeState.profile);
  const countryCode =
    (bridgeState.exitCountry && bridgeState.exitCountry !== "UN"
      ? bridgeState.exitCountry
      : prof?.countryCode) ?? null;
  return {
    countryCode,
    serverLabel: prof?.serverLabel ?? null,
    profileName: prof?.name ?? prof?.id ?? null,
    exitIp: bridgeState.exitIp ?? prof?.exitIp ?? null,
  };
}

/**
 * Pre-start kill-switch verification when booting a VPN-locked bot computer.
 * Refuses to start a VPN-locked container unless restricted egress and SANDBOX_COMPUTER_DNS
 * are active, preventing boot-race leaks. Returns the resolved geo input if a VPN is assigned.
 */
export async function verifyBotVpnBeforeStart(botId: string): Promise<VpnGeoInput | null> {
  if (!vpnSocketPath()) return null;
  let status: HostVpnStatusResponse;
  try {
    status = await fetchHostVpnStatus();
  } catch (error) {
    // Fail closed when the host VPN socket is configured: never start a potentially VPN-locked
    // computer unchecked while the VPN manager is unreachable or restarting.
    throw new Error(
      `Refusing to start computer ${botId}: host VPN manager is unreachable (${error instanceof Error ? error.message : String(error)})`,
    );
  }
  if (!status.supported) return null;
  const bridge = computerBridgeNameFor(botId);
  const bridgeState = status.bridges[bridge];
  if (!bridgeState) return null;
  if (bridgeState.locked) {
    if (computerEgressMode !== "restricted") {
      throw new Error(
        `Refusing to start VPN-locked computer ${botId}: restricted computer egress is not active`,
      );
    }
    if (!computerDns || computerDns.length === 0) {
      throw new Error(
        `Refusing to start VPN-locked computer ${botId}: SANDBOX_COMPUTER_DNS must be set`,
      );
    }
  }
  return geoInputFromStatus(status, botId);
}

/**
 * Push or clear `/tmp/rakazo/geo-profile.json` inside a running container right after
 * start/resume or VPN policy reconcile, and notify its persistent CDP daemon if running.
 */
export async function syncBotContainerGeo(
  container: Docker.Container,
  geoInput: VpnGeoInput | null,
  info?: Docker.ContainerInspectInfo,
): Promise<void> {
  await syncContainerGeoProfile(container, geoInput);
  if (info) {
    const endpoint = computerControlEndpoint(info);
    if (endpoint) {
      await controlEnsureGeo(endpoint);
    }
  }
}

export async function syncBotVpnGeoOnBoot(
  botId: string,
  container: Docker.Container,
  preResolvedGeo: VpnGeoInput | null,
): Promise<void> {
  if (!vpnSocketPath() && !preResolvedGeo) return;
  let geo = preResolvedGeo;
  if (!geo && vpnSocketPath()) {
    try {
      const status = await fetchHostVpnStatus();
      if (status.supported) geo = geoInputFromStatus(status, botId);
    } catch {
      return;
    }
  }
  const info = await bestEffort("inspect container before syncing geo", container.inspect());
  await bestEffort("sync container geo profile on boot", syncBotContainerGeo(container, geo, info));
}

export async function syncRunningContainersGeoFromStatus(
  homeKeys: readonly string[],
  status: HostVpnStatusResponse,
): Promise<void> {
  await Promise.all(
    homeKeys.map(async (homeKey) => {
      const name = containerNameFor(homeKey);
      try {
        const container = docker.getContainer(name);
        const info = await container.inspect();
        if (!info.State?.Running) return;
        const geo = geoInputFromStatus(status, homeKey);
        await syncBotContainerGeo(container, geo, info);
      } catch {
        // Container may be stopped or not yet created; next boot will sync geo profile.
      }
    }),
  );
}
