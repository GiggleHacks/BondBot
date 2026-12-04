// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { previewCueMock, previewVoiceMock, stopPreviewMock, rpcMock } = vi.hoisted(() => ({
  previewCueMock: vi.fn(async () => 400),
  previewVoiceMock: vi.fn(async () => 500),
  stopPreviewMock: vi.fn(),
  rpcMock: {
    me: vi.fn(async () => ({
      chatPreferences: {
        notificationSounds: false,
        streamReplies: true,
        composerModelPicker: true,
      },
    })),
    preferences: {
      update: vi.fn(async ({ chatPreferences }: { chatPreferences: Record<string, boolean> }) => ({
        chatPreferences: {
          notificationSounds: Boolean(chatPreferences.notificationSounds),
          streamReplies: true,
          composerModelPicker: true,
        },
      })),
    },
  },
}));

vi.mock("../../lib/sounds/chat-sounds", () => ({
  chatSounds: {
    previewCue: previewCueMock,
    previewVoice: previewVoiceMock,
    stopPreview: stopPreviewMock,
  },
}));

vi.mock("../../lib/query/rpc", () => ({
  rpc: rpcMock,
  rpcForSpace: () => rpcMock,
  createSpaceRpc: () => rpcMock,
  selectedSpaceId: () => null,
}));

import { bondbotFeatures } from "../../lib/preferences/bondbot-features";
import { mutedChatSoundsPreference } from "../../lib/preferences/chat-sound-mutes-pref";
import { QueryUserProvider } from "../../lib/query/query";
import { BondBotSettingsPanel } from "./BondBotSettingsPanel";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  for (const pref of Object.values(bondbotFeatures)) pref.set(false);
  mutedChatSoundsPreference.set([]);
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function mountPanel() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <QueryUserProvider value="user-1">
          <BondBotSettingsPanel />
        </QueryUserProvider>
      </QueryClientProvider>,
    );
  });
  return {
    container,
    async cleanup() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it("defaults optional BondBot features to off and persists toggles", async () => {
  const view = await mountPanel();
  const multiviewSwitch = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="bondbot-feature-multiview"]',
  );
  expect(multiviewSwitch).not.toBeNull();
  expect(multiviewSwitch?.getAttribute("aria-checked")).toBe("false");

  await act(async () => multiviewSwitch?.click());
  expect(bondbotFeatures.multiview.get()).toBe(true);
  expect(localStorage.getItem("bondbot.feature.multiview")).toBe("on");
  await view.cleanup();
});

it("auditions cues and synthesized thinking/typing voices even while sounds are disabled", async () => {
  const view = await mountPanel();

  const sentPlay = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="sound-preview-sent"]',
  );
  expect(sentPlay).not.toBeNull();
  await act(async () => sentPlay?.click());
  expect(previewCueMock).toHaveBeenCalledWith("sent");

  const radarPlay = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="sound-preview-thinking-radar-blip"]',
  );
  expect(radarPlay).not.toBeNull();
  await act(async () => radarPlay?.click());
  expect(previewVoiceMock).toHaveBeenCalledWith("thinking", 0);

  const typingPlay = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="sound-preview-typing-pin-drop"]',
  );
  expect(typingPlay).not.toBeNull();
  await act(async () => typingPlay?.click());
  expect(previewVoiceMock).toHaveBeenCalledWith("typing", 0);

  await view.cleanup();
  expect(stopPreviewMock).toHaveBeenCalled();
});
