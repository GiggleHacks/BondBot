// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { ComputerVpnController } from "../../pages/shell/use-computer-vpn";
import { BotNetworkCard } from "./BotNetworkCard";

it("renders an Ignore button for a bot's shared-IP privacy warning in BotNetworkCard", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const ignoreOpsecWarning = vi.fn();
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
    ignoreOpsecWarning,
    opsec: [
      {
        id: "shared-ip:ip:203.0.113.9:bot-a,bot-b",
        kind: "shared-ip",
        tone: "warning",
        botIds: ["bot-a", "bot-b"],
        message: "Warning: These two bots are sharing the same IP address: A and B.",
      },
    ],
  };

  try {
    await act(async () => {
      root.render(<BotNetworkCard botId="bot-a" vpn={vpn} />);
    });
    expect(container.textContent).toContain("sharing the same IP address: A and B");
    const ignoreBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="opsec-ignore-button"]',
    );
    expect(ignoreBtn?.textContent).toBe("Ignore");
    await act(async () => {
      ignoreBtn?.click();
    });
    expect(ignoreOpsecWarning).toHaveBeenCalledWith("shared-ip:ip:203.0.113.9:bot-a,bot-b");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
