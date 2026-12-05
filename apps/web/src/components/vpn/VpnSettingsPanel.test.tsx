// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { ComputerVpnController } from "../../pages/shell/use-computer-vpn";
import { VpnSettingsPanel } from "./VpnSettingsPanel";

async function renderPanel(vpn: ComputerVpnController) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <VpnSettingsPanel vpn={vpn} botNames={new Map()} />
      </QueryClientProvider>,
    );
  });
  return {
    container,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it("renders the guided setup and triggers one-click install when dependencies are missing", async () => {
  const setupVpn = vi.fn(async () => undefined);
  const { container, cleanup } = await renderPanel({
    overview: {
      supported: false,
      killSwitchAvailable: false,
      hostIp: null,
      hostCountry: null,
      profiles: [],
      bots: {},
      setup: {
        dockerComputers: true,
        supervisorReachable: true,
        restrictedEgress: false,
        dnsConfigured: false,
        vpnManagerRunning: false,
        canAutoInstall: true,
        canManageSetup: true,
        reason: null,
      },
    },
    pendingBotId: null,
    refreshVpn: vi.fn(async () => undefined),
    setBotVpn: vi.fn(async () => null),
    setupVpn,
  });
  try {
    const installButton = container.querySelector<HTMLButtonElement>(
      '[data-testid="vpn-setup-install"]',
    );
    expect(installButton).not.toBeNull();
    await act(async () => installButton?.click());
    expect(setupVpn).toHaveBeenCalledTimes(1);
  } finally {
    await cleanup();
  }
});

it("shows a retry state when VPN status could not be loaded", async () => {
  const refreshVpn = vi.fn(async () => undefined);
  const { container, cleanup } = await renderPanel({
    overview: null,
    pendingBotId: null,
    loadError: "Connection refused",
    refreshVpn,
    setBotVpn: vi.fn(async () => null),
  });
  try {
    expect(container.querySelector('[data-testid="vpn-settings-error"]')?.textContent).toContain(
      "Connection refused",
    );
    const retry = container.querySelector<HTMLButtonElement>("button");
    await act(async () => retry?.click());
    expect(refreshVpn).toHaveBeenCalledTimes(1);
  } finally {
    await cleanup();
  }
});
