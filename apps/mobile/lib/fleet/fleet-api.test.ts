vi.mock("../settings/ai-consent", () => ({ promptAiConsent: vi.fn() }));
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

import * as SecureStore from "expo-secure-store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetApiBase, saveApiBase } from "../api/api-server";
import { restoreSessionToken } from "../api/session";
import {
  fetchMobileFleetInbox,
  fetchMobileFleetOverview,
  formatFleetUsd,
  resolveMobileFleetInbox,
} from "./fleet-api";

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock("../notifications/live-notifications", () => ({
  resumeLiveNotifications: vi.fn(async () => undefined),
  stopLiveNotifications: vi.fn(async () => undefined),
}));
vi.mock("../api/network-cache", () => ({ clearNetworkCache: vi.fn() }));

const SERVER = "https://fleet.example.test";
let store: Map<string, string>;

beforeEach(async () => {
  store = new Map();
  vi.mocked(SecureStore.getItemAsync).mockImplementation(async (key) => store.get(key) ?? null);
  vi.mocked(SecureStore.setItemAsync).mockImplementation(async (key, value) => {
    store.set(key, value);
  });
  vi.mocked(SecureStore.deleteItemAsync).mockImplementation(async (key) => {
    store.delete(key);
  });
  await saveApiBase(SERVER, { "X-Access": "token-1" });
  await restoreSessionToken("session-bearer");
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await resetApiBase();
});

describe("mobile fleet API client", () => {
  it("loads fleet overview with auth and per-server headers", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        runningCount: 2,
        needsYouCount: 1,
        vpnAlertCount: 1,
        todayCostUsd: 1.45,
        bots: [
          {
            botId: "bot-1",
            name: "Researcher",
            status: "working",
            vpnCountryCode: "NL",
            vpnExitIp: "185.10.20.30",
            todayCostUsd: 1.45,
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const overview = await fetchMobileFleetOverview();
    expect(overview.runningCount).toBe(2);
    expect(overview.bots[0]?.name).toBe("Researcher");
    expect(overview.bots[0]?.vpnCountryCode).toBe("NL");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${SERVER}/api/fleet/overview`);
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer session-bearer");
    expect(new Headers(init.headers).get("x-access")).toBe("token-1");
  });

  it("loads and resolves unified approvals inbox items", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          items: [
            {
              id: "req-1",
              kind: "approval",
              botId: "bot-1",
              botName: "Researcher",
              title: "Run git push",
              detail: "Push branch main",
              risk: "high",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(Response.json({ resolvedIds: ["req-1"], failedIds: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const inbox = await fetchMobileFleetInbox();
    expect(inbox).toHaveLength(1);
    expect(inbox[0]?.risk).toBe("high");

    const resolved = await resolveMobileFleetInbox([
      { id: "req-1", botId: "bot-1", kind: "approval", decision: "approve" },
    ]);
    expect(resolved).toEqual({ resolvedIds: ["req-1"], failedIds: [] });
    const [resolveUrl, resolveInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(resolveUrl).toBe(`${SERVER}/api/fleet/inbox/resolve`);
    expect(resolveInit.method).toBe("POST");
    expect(JSON.parse(String(resolveInit.body))).toEqual({
      items: [{ id: "req-1", botId: "bot-1", kind: "approval", decision: "approve" }],
    });
  });

  it("formats USD amounts cleanly", () => {
    expect(formatFleetUsd(0)).toBe("$0.00");
    expect(formatFleetUsd(0.003)).toBe("<$0.01");
    expect(formatFleetUsd(2.5)).toBe("$2.50");
  });
});
