import type { BotVpnStatus, ComputerVpnOverview } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { duplicateProfileIps, vpnOpsecWarnings } from "./vpn-opsec";

function bot(botId: string, patch: Partial<BotVpnStatus> = {}): BotVpnStatus {
  return {
    botId,
    computerId: `computer-${botId}`,
    computerMode: "dedicated",
    vpnProfile: "de-1",
    vpnLocked: false,
    state: "vpn",
    exitIp: `203.0.113.${botId.length}`,
    exitCountry: "DE",
    ...patch,
  };
}

function overview(bots: BotVpnStatus[]): ComputerVpnOverview {
  return {
    supported: true,
    killSwitchAvailable: true,
    hostIp: "198.51.100.7",
    hostCountry: "US",
    profiles: [
      {
        id: "de-1",
        name: "de-1",
        countryCode: "DE",
        countryName: "Germany",
        serverLabel: "Berlin",
        up: true,
        handshakeAgeSec: 3,
        shared: false,
      },
    ],
    bots: Object.fromEntries(bots.map((status) => [status.botId, status])),
  };
}

const names = (botId: string) => botId.toUpperCase();

it("warns when two bots on different computers come out from one address", () => {
  const warnings = vpnOpsecWarnings(
    overview([bot("a", { exitIp: "203.0.113.9" }), bot("b", { exitIp: "203.0.113.9" })]),
    names,
  );
  expect(warnings).toEqual([
    expect.objectContaining({
      kind: "shared-ip",
      botIds: ["a", "b"],
      message: "Warning: These two bots are sharing the same IP address: A and B.",
    }),
  ]);
});

it("does not count bots on one team computer as sharing", () => {
  const warnings = vpnOpsecWarnings(
    overview([
      bot("a", { computerId: "team", exitIp: "203.0.113.9" }),
      bot("b", { computerId: "team", exitIp: "203.0.113.9" }),
    ]),
    names,
  );
  expect(warnings).toEqual([]);
});

it("flags a dropped VPN, a bot without one and a VPN that comes out elsewhere", () => {
  const kinds = vpnOpsecWarnings(
    overview([
      bot("aa", { state: "fallback", exitIp: "198.51.100.7" }),
      bot("bbb", { vpnProfile: null, state: "direct", exitIp: null }),
      bot("cccc", { exitCountry: "NL" }),
    ]),
    names,
  ).map((warning) => warning.kind);
  // The first two leave from the server's own address too.
  expect(kinds.sort()).toEqual(["leak", "no-vpn", "shared-ip", "wrong-country"]);
});

it("ignores stopped and blocked computers", () => {
  expect(
    vpnOpsecWarnings(
      overview([bot("a", { state: "stopped" }), bot("b", { state: "blocked", exitIp: null })]),
      names,
    ),
  ).toEqual([]);
});

it("finds VPN files that come out at the same address", () => {
  const state = overview([]);
  const first = state.profiles[0];
  if (!first) throw new Error("fixture");
  state.profiles = [
    { ...first, exitIp: "203.0.113.1" },
    { ...first, id: "de-2", exitIp: "203.0.113.1" },
    { ...first, id: "de-3", exitIp: "203.0.113.2" },
  ];
  expect([...duplicateProfileIps(state)]).toEqual(["203.0.113.1"]);
});
