// @vitest-environment jsdom

import type { ComputerVpnOverview } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));

vi.mock("@rakazo/ui-web", () => ({
  Button: ({
    children,
    variant: _variant,
    size: _size,
    ...props
  }: React.ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  cn: (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" "),
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  Popover: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PopoverContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PopoverTrigger: ({ render }: { render: ReactNode }) => <div>{render}</div>,
  Switch: ({
    onCheckedChange: _onCheckedChange,
    ...props
  }: React.ComponentProps<"input"> & { onCheckedChange?: (checked: boolean) => void }) => (
    <input type="checkbox" onChange={() => undefined} {...props} />
  ),
}));

import { BotVpnAlertBar } from "./computer-vpn-control";
import type { ComputerVpnController } from "./use-computer-vpn";

function makeOverview(state: "vpn" | "blocked" | "fallback"): ComputerVpnOverview {
  return {
    supported: true,
    killSwitchAvailable: true,
    hostIp: "198.51.100.1",
    hostCountry: "US",
    profiles: [
      {
        id: "wg-br-11",
        name: "wg-BR-11",
        countryCode: "BR",
        countryName: "Brazil",
        serverLabel: "BR#11",
        up: true,
        handshakeAgeSec: 12,
        shared: true,
      },
      {
        id: "wg-jp-412",
        name: "wg-JP-412",
        countryCode: "JP",
        countryName: "Japan",
        serverLabel: "JP#412",
        up: true,
        handshakeAgeSec: 10,
        shared: true,
      },
    ],
    bots: {
      "bot-br": {
        botId: "bot-br",
        computerId: "comp-br",
        computerMode: "dedicated",
        vpnProfile: "wg-br-11",
        vpnLocked: state !== "fallback",
        state,
        exitIp: null,
        exitCountry: null,
      },
    },
  };
}

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("BotVpnAlertBar", () => {
  it("shows no alert when the bot VPN is healthy", () => {
    const vpn: ComputerVpnController = {
      overview: makeOverview("vpn"),
      pendingBotId: null,
      refreshVpn: vi.fn(async () => undefined),
      setBotVpn: vi.fn(async () => null),
      openVpnSettings: vi.fn(),
    };
    act(() => {
      root.render(<BotVpnAlertBar botId="bot-br" botName="BrazilFriend" vpn={vpn} />);
    });
    expect(container.querySelector('[data-testid="bot-vpn-alert"]')).toBeNull();
  });

  it("shows the outage alert, marks the active profile as No internet, and switches VPN when picked", async () => {
    const setBotVpn = vi.fn(async () => null);
    const openVpnSettings = vi.fn();
    const vpn: ComputerVpnController = {
      overview: makeOverview("blocked"),
      pendingBotId: null,
      refreshVpn: vi.fn(async () => undefined),
      setBotVpn,
      openVpnSettings,
    };

    act(() => {
      root.render(<BotVpnAlertBar botId="bot-br" botName="BrazilFriend" vpn={vpn} />);
    });

    const alert = container.querySelector('[data-testid="bot-vpn-alert"]');
    expect(alert?.textContent).toContain("VPN stopped working (Brazil (BR#11)).");
    expect(container.textContent).toContain("No internet");

    const jpOption = [...container.querySelectorAll("button")].find((btn) =>
      btn.textContent?.includes("Japan"),
    );
    expect(jpOption).toBeTruthy();
    await act(async () => {
      jpOption?.click();
    });
    expect(setBotVpn).toHaveBeenCalledWith({
      botId: "bot-br",
      profile: "wg-jp-412",
      locked: true,
      switchToDedicated: undefined,
    });

    const settingsBtn = [...container.querySelectorAll("button")].find(
      (btn) => btn.textContent === "VPN settings",
    );
    act(() => {
      settingsBtn?.click();
    });
    expect(openVpnSettings).toHaveBeenCalledOnce();

    const dismissBtn = container.querySelector('button[aria-label="Dismiss VPN alert"]');
    act(() => {
      (dismissBtn as HTMLButtonElement | null)?.click();
    });
    expect(container.querySelector('[data-testid="bot-vpn-alert"]')).toBeNull();
  });
});
