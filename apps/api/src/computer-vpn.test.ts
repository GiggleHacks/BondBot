import type { PrismaClient } from "@rakazo/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assembleVpnOverview,
  bridgeNameForHomeKey,
  endpointHost,
  fetchSupervisorVpnStatus,
  reconcileAllComputerVpns,
  setSupervisorHomeVpn,
  supervisorVpnMessage,
  visibleVpnProfiles,
} from "./computer-vpn.js";

afterEach(() => vi.unstubAllGlobals());

it("sends the saved Kill Switches again when the supervisor was not ready the first time", async () => {
  const prisma = {
    computer: {
      findMany: async () => [{ homeKey: "home-1", vpnProfile: "vpn-1", vpnLocked: true }],
    },
  } as unknown as PrismaClient;
  const send = vi
    .fn<(url: string, init: RequestInit) => Promise<Response>>()
    .mockRejectedValueOnce(new Error("connection refused"))
    .mockResolvedValueOnce(new Response("{}", { status: 503 }))
    .mockResolvedValue(new Response("{}"));
  vi.stubGlobal("fetch", send);

  await reconcileAllComputerVpns(
    prisma,
    {
      sandboxProvider: "docker",
      sandboxSupervisorUrl: "http://supervisor.test",
      sandboxSupervisorToken: "test-token",
    },
    async () => {},
  );

  expect(send).toHaveBeenCalledTimes(3);
  expect(JSON.parse(String(send.mock.calls[2]?.[1].body))).toEqual({
    homes: [{ homeKey: "home-1", profile: "vpn-1", locked: true }],
  });
});

const hostProfile = (id: string, owner: string | null) => ({
  id,
  name: id,
  owner,
  countryCode: "JP",
  countryName: "Japan",
  serverLabel: "JP#1",
  up: true,
  handshakeAgeSec: 3,
});

describe("VPN profiles per Space", () => {
  it("shows a Space its own uploads and the operator's files, never another Space's", () => {
    const profiles = [
      hostProfile("vpn-mine", "space-a"),
      hostProfile("vpn-theirs", "space-b"),
      hostProfile("wg-jp-1", null),
    ];
    expect(visibleVpnProfiles(profiles, "space-a").map((p) => [p.id, p.shared])).toEqual([
      ["vpn-mine", false],
      ["wg-jp-1", true],
    ]);
  });

  it("carries the filtered list and the Kill Switch flag into the overview", () => {
    const overview = assembleVpnOverview(
      [],
      {
        supported: true,
        killSwitchAvailable: true,
        hostIp: null,
        hostCountry: null,
        profiles: [hostProfile("vpn-theirs", "space-b")],
        bridges: {},
      },
      "space-a",
    );
    expect(overview.profiles).toEqual([]);
    expect(overview.killSwitchAvailable).toBe(true);
  });
});

it("reads the VPN server's address from a WireGuard endpoint", () => {
  expect(endpointHost("203.0.113.4:51820")).toBe("203.0.113.4");
  expect(endpointHost("[2001:db8::1]:51820")).toBe("2001:db8::1");
  expect(endpointHost(null)).toBeNull();
});

it("keeps a bot without a VPN or Kill Switch in direct state even if the host bridge probe says blocked", () => {
  const overview = assembleVpnOverview(
    [
      {
        id: "bot-vpn",
        computer: {
          id: "comp-vpn",
          scope: "dedicated",
          homeKey: "home-vpn",
          state: "running",
          vpnProfile: "wg-jp-1",
          vpnLocked: true,
        },
      },
      {
        id: "bot-direct",
        computer: {
          id: "comp-team",
          scope: "team",
          homeKey: "home-team",
          state: "running",
          vpnProfile: null,
          vpnLocked: false,
        },
      },
    ],
    {
      supported: true,
      killSwitchAvailable: true,
      hostIp: "198.51.100.1",
      hostCountry: "US",
      profiles: [hostProfile("wg-jp-1", null)],
      bridges: {
        [bridgeNameForHomeKey("home-team")]: {
          bridge: bridgeNameForHomeKey("home-team"),
          profile: null,
          locked: false,
          running: true,
          state: "blocked",
          exitIp: null,
          exitCountry: null,
        },
      },
    },
    "space-a",
  );
  expect(overview.bots["bot-vpn"]?.state).toBe("blocked");
  expect(overview.bots["bot-direct"]?.state).toBe("direct");
});

it("explains missing Docker computers in setup diagnostics when sandboxProvider is not docker", async () => {
  const status = await fetchSupervisorVpnStatus({ sandboxProvider: "e2b" });
  expect(status.supported).toBe(false);
  expect(status.setup?.dockerComputers).toBe(false);
  expect(status.setup?.canAutoInstall).toBe(false);
  expect(status.setup?.reason).toContain("SANDBOX_PROVIDER=docker");
});

describe("supervisor VPN errors", () => {
  it("shows a supervisor refusal but hides raw failure output", () => {
    expect(
      supervisorVpnMessage(400, "Unknown VPN profile", "Supervisor VPN update failed", "update"),
    ).toBe("Unknown VPN profile");
    expect(
      supervisorVpnMessage(
        502,
        "iptables-restore: line 4 failed in /boot/config/rakazo-vpn-manager.py",
        "Supervisor VPN update failed",
        "update",
      ),
    ).toBe("Supervisor VPN update failed (502)");
    expect(supervisorVpnMessage(500, undefined, "VPN cooldown clear failed", "cooldown")).toBe(
      "VPN cooldown clear failed (500)",
    );
  });

  it("does not pass a 502 body from the supervisor to the member", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: "OSError: [Errno 2] /var/run/rakazo-vpn/vpn.sock" },
          { status: 502 },
        ),
      ),
    );
    await expect(
      setSupervisorHomeVpn(
        {
          sandboxProvider: "docker",
          sandboxSupervisorUrl: "http://supervisor:7070",
          sandboxSupervisorToken: "t",
        },
        "home-1",
        { profile: "p1", locked: true },
      ),
    ).rejects.toThrow("Supervisor VPN update failed (502)");
  });
});
