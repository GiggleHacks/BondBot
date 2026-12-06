// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { ComputerVpnController } from "../../pages/shell/use-computer-vpn";
import { BotNetworkCard } from "./BotNetworkCard";

it("renders Dismiss and Dismiss all buttons for privacy warnings in BotNetworkCard", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const dismissOpsecWarning = vi.fn();
  const dismissAllOpsecWarnings = vi.fn();
  const vpn: ComputerVpnController = {
    overview: {
      supported: true,
      killSwitchAvailable: true,
      hostIp: "198.51.100.1",
      hostCountry: "US",
      profiles: [
        {
          id: "de-1",
          name: "de-1",
          countryCode: "DE",
          countryName: "Germany",
          serverLabel: "Berlin",
          up: true,
          handshakeAgeSec: 5,
          shared: false,
        },
      ],
      bots: {
        "bot-a": {
          botId: "bot-a",
          computerId: "comp-a",
          computerMode: "dedicated",
          vpnProfile: "de-1",
          vpnLocked: false,
          state: "vpn",
          exitIp: "203.0.113.9",
          exitCountry: "DE",
        },
      },
    },
    pendingBotId: null,
    refreshVpn: vi.fn(async () => undefined),
    setBotVpn: vi.fn(async () => null),
    dismissOpsecWarning,
    dismissAllOpsecWarnings,
    opsec: [
      {
        id: "shared-ip:ip:203.0.113.9:bot-a,bot-b",
        kind: "shared-ip",
        tone: "warning",
        botIds: ["bot-a", "bot-b"],
        message: "Warning: These two bots are sharing the same IP address: A and B.",
      },
      {
        id: "wrong-country:bot-a:US",
        kind: "wrong-country",
        tone: "warning",
        botIds: ["bot-a"],
        message: "A's VPN is labelled Germany but comes out in United States.",
      },
    ],
  };

  try {
    await act(async () => {
      root.render(<BotNetworkCard botId="bot-a" vpn={vpn} />);
    });
    expect(container.textContent).toContain("sharing the same IP address: A and B");
    const dismissBtns = container.querySelectorAll<HTMLButtonElement>(
      '[data-testid="opsec-dismiss-button"]',
    );
    expect(dismissBtns).toHaveLength(2);
    await act(async () => {
      dismissBtns[0]?.click();
    });
    expect(dismissOpsecWarning).toHaveBeenCalledWith("shared-ip:ip:203.0.113.9:bot-a,bot-b");

    const dismissAllBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="network-card-dismiss-all-warnings"]',
    );
    expect(dismissAllBtn?.textContent).toBe("Dismiss all");
    await act(async () => {
      dismissAllBtn?.click();
    });
    expect(dismissAllOpsecWarnings).toHaveBeenCalledWith([
      "shared-ip:ip:203.0.113.9:bot-a,bot-b",
      "wrong-country:bot-a:US",
    ]);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
