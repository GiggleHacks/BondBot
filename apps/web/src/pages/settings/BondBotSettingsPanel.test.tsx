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

import { screenBackdropPreference } from "../../components/screen-backdrop/screen-backdrop-pref";
import { themeMotionPreference } from "../../components/theme-backdrop/theme-motion-pref";
import { bondbotFeatures } from "../../lib/preferences/bondbot-features";
import { mutedChatSoundsPreference } from "../../lib/preferences/chat-sound-mutes-pref";
import { typingEffectPreference } from "../../lib/preferences/chat-style-prefs";
import { QueryUserProvider } from "../../lib/query/query";
import { reasoningPreference } from "../../lib/reasoning-preference";
import { BondBotSettingsPanel } from "./BondBotSettingsPanel";

function resetFeaturePreferences() {
  localStorage.clear();
  for (const pref of Object.values(bondbotFeatures)) pref.set(true);
  reasoningPreference.set(true);
  typingEffectPreference.set(true);
  screenBackdropPreference.set(true);
  themeMotionPreference.set("on");
  localStorage.clear();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  resetFeaturePreferences();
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

const FEATURE_SWITCH_TEST_IDS = [
  "bondbot-feature-quickModelSwitcher",
  "bondbot-feature-multiview",
  "bondbot-feature-dockedScreen",
  "bondbot-feature-connectionBars",
  "bondbot-feature-hostStats",
  "bondbot-feature-stopAllButton",
  "bondbot-feature-largeUploads",
  "bondbot-feature-voiceNotes",
  "reasoning-toggle",
  "typing-effect-toggle",
  "bondbot-feature-foldLongMessages",
  "screen-backdrop-toggle",
  "theme-motion-toggle",
  "bondbot-feature-forceAvatarMotion",
] as const;

it("defaults all BondBot features and effects to on and persists toggles", async () => {
  expect(bondbotFeatures.multiview.get()).toBe(true);
  expect(reasoningPreference.get()).toBe(true);
  expect(typingEffectPreference.get()).toBe(true);
  expect(screenBackdropPreference.get()).toBe(true);
  expect(themeMotionPreference.get()).toBe("on");

  const view = await mountPanel();
  const masterSwitch = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="bondbot-features-master-toggle"]',
  );
  expect(masterSwitch?.getAttribute("aria-checked")).toBe("true");
  for (const testId of FEATURE_SWITCH_TEST_IDS) {
    const toggle = view.container.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
    expect(toggle?.getAttribute("aria-checked")).toBe("true");
  }

  const multiviewSwitch = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="bondbot-feature-multiview"]',
  );
  const turnAllOnButton = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="bondbot-features-turn-all-on"]',
  );
  expect(turnAllOnButton?.disabled).toBe(true);
  await act(async () => multiviewSwitch?.click());
  expect(bondbotFeatures.multiview.get()).toBe(false);
  expect(localStorage.getItem("bondbot.feature.multiview")).toBe("off");
  expect(masterSwitch?.getAttribute("aria-checked")).toBe("false");
  expect(turnAllOnButton?.disabled).toBe(false);

  await act(async () => turnAllOnButton?.click());
  expect(bondbotFeatures.multiview.get()).toBe(true);
  expect(masterSwitch?.getAttribute("aria-checked")).toBe("true");
  expect(turnAllOnButton?.disabled).toBe(true);
  await view.cleanup();
});

it("turns every BondBot feature and effect on or off at once from the master toggle", async () => {
  for (const pref of Object.values(bondbotFeatures)) pref.set(false);
  reasoningPreference.set(false);
  typingEffectPreference.set(false);
  screenBackdropPreference.set(false);
  themeMotionPreference.set("off");

  const view = await mountPanel();
  const masterSwitch = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="bondbot-features-master-toggle"]',
  );
  expect(masterSwitch?.getAttribute("aria-checked")).toBe("false");

  await act(async () => masterSwitch?.click());
  expect(masterSwitch?.getAttribute("aria-checked")).toBe("true");
  for (const testId of FEATURE_SWITCH_TEST_IDS) {
    const toggle = view.container.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
    expect(toggle?.getAttribute("aria-checked")).toBe("true");
  }
  expect(bondbotFeatures.multiview.get()).toBe(true);
  expect(reasoningPreference.get()).toBe(true);
  expect(typingEffectPreference.get()).toBe(true);
  expect(screenBackdropPreference.get()).toBe(true);
  expect(themeMotionPreference.get()).toBe("on");

  await act(async () => masterSwitch?.click());
  expect(masterSwitch?.getAttribute("aria-checked")).toBe("false");
  for (const testId of FEATURE_SWITCH_TEST_IDS) {
    const toggle = view.container.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
    expect(toggle?.getAttribute("aria-checked")).toBe("false");
  }
  expect(bondbotFeatures.multiview.get()).toBe(false);
  expect(themeMotionPreference.get()).toBe("off");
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
