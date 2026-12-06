vi.mock("../settings/ai-consent", () => ({ promptAiConsent: vi.fn() }));
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

import * as SecureStore from "expo-secure-store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentApiBase } from "./api";
import { resetApiBase, saveApiBase } from "./api-server";
import { defaultApiBase } from "./endpoint";
import { loadSavedServers } from "./saved-servers";
import { serverHeaders } from "./server-headers";
import {
  loadServerProfiles,
  quickSwitchServerProfile,
  savedHeadersForOrigin,
} from "./server-profiles";
import { loadSessionToken, restoreSessionToken } from "./session";

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock("../notifications/live-notifications", () => ({
  resumeLiveNotifications: vi.fn(async () => undefined),
  stopLiveNotifications: vi.fn(async () => undefined),
}));
vi.mock("./network-cache", () => ({ clearNetworkCache: vi.fn() }));

const SERVER_A = "https://alpha.example.test";
const SERVER_B = "https://beta.example.test";
const HEADERS_A = { "CF-Access-Client-Id": "alpha-id", "CF-Access-Client-Secret": "alpha-secret" };
const HEADERS_B = { "X-Team-Proxy": "beta-key" };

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
  await resetApiBase();
  store.clear();
  await loadSavedServers();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await resetApiBase();
});

describe("multi-server quick switching profiles", () => {
  it("preserves per-origin headers and session tokens when switching between servers", async () => {
    // Sign in to Server A with custom headers.
    await saveApiBase(SERVER_A, HEADERS_A);
    await restoreSessionToken("token-alpha");

    // Switch to Server B with different headers and sign in there.
    await saveApiBase(SERVER_B, HEADERS_B);
    await restoreSessionToken("token-beta");

    // Server A's headers & parked session remain intact keyed by origin.
    expect(savedHeadersForOrigin(SERVER_A)).toEqual(HEADERS_A);
    expect(savedHeadersForOrigin(SERVER_B)).toEqual(HEADERS_B);

    const profilesOnB = await loadServerProfiles();
    const activeB = profilesOnB.find((p) => p.apiBase === SERVER_B);
    const parkedA = profilesOnB.find((p) => p.apiBase === SERVER_A);
    const defaultEntry = profilesOnB.find((p) => p.apiBase === defaultApiBase());

    expect(activeB).toMatchObject({ isCurrent: true, hasSavedSession: true, headers: HEADERS_B });
    expect(parkedA).toMatchObject({ isCurrent: false, hasSavedSession: true, headers: HEADERS_A });
    expect(defaultEntry).toMatchObject({ isCurrent: false, isDefault: true });

    // Quick-switch back to Server A restores its exact session token & headers without re-login.
    await quickSwitchServerProfile(parkedA!);
    expect(currentApiBase()).toBe(SERVER_A);
    expect(serverHeaders(SERVER_A)).toEqual(HEADERS_A);
    expect(await loadSessionToken()).toBe("token-alpha");

    // And switching back to Server B restores beta's exact session token & headers.
    const profilesOnA = await loadServerProfiles();
    const parkedB = profilesOnA.find((p) => p.apiBase === SERVER_B);
    expect(parkedB).toMatchObject({ isCurrent: false, hasSavedSession: true, headers: HEADERS_B });

    await quickSwitchServerProfile(parkedB!);
    expect(currentApiBase()).toBe(SERVER_B);
    expect(serverHeaders(SERVER_B)).toEqual(HEADERS_B);
    expect(await loadSessionToken()).toBe("token-beta");
  });
});
