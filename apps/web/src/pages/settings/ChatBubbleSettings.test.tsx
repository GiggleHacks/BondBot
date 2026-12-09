// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  areColorsTooClose,
  chatBubbleThemePreference,
  chatSurfaceTokens,
  DEFAULT_CHAT_BUBBLE_THEME,
} from "../../lib/preferences/chat-bubble-colors";
import { ChatBubbleSettings } from "./ChatBubbleSettings";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function mount() {
  act(() => root.render(<ChatBubbleSettings chatPalette="off" />));
}

describe("ChatBubbleSettings", () => {
  it("renders a live preview of human vs bot bubbles with distinct colors", () => {
    mount();
    const userBubble = container.querySelector<HTMLElement>(
      '[data-testid="chat-bubble-preview-user"]',
    )!;
    const botBubble = container.querySelector<HTMLElement>(
      '[data-testid="chat-bubble-preview-bot"]',
    )!;
    expect(userBubble.style.backgroundColor).toBe("rgb(43, 82, 120)");
    expect(botBubble.style.backgroundColor).toBe("rgb(24, 37, 51)");
    expect(userBubble.style.backgroundColor).not.toBe(botBubble.style.backgroundColor);
  });

  it("lets the user pick a preset look and updates the preview", () => {
    mount();
    const daylight = container.querySelector<HTMLButtonElement>(
      '[data-testid="chat-bubble-preset-daylight"]',
    )!;
    act(() => daylight.click());

    expect(chatBubbleThemePreference.get().preset).toBe("daylight");
    const preview = container.querySelector<HTMLElement>('[data-testid="chat-bubble-preview"]')!;
    expect(preview.style.backgroundColor).toBe("rgb(230, 235, 238)");

    const whatsapp = container.querySelector<HTMLButtonElement>(
      '[data-testid="chat-bubble-preset-whatsapp"]',
    )!;
    act(() => whatsapp.click());

    expect(chatBubbleThemePreference.get().preset).toBe("whatsapp");
    expect(preview.style.backgroundColor).toBe("rgb(22, 23, 23)");
    const userBubble = container.querySelector<HTMLElement>(
      '[data-testid="chat-bubble-preview-user"]',
    )!;
    expect(userBubble.style.backgroundColor).toBe("rgb(20, 77, 55)");
  });

  it("keeps the bot bubble a different color if the user sets human bubble to match it", () => {
    mount();
    const userPicker = container.querySelector<HTMLInputElement>(
      '[data-testid="color-picker-user-bg"]',
    )!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        userPicker,
        DEFAULT_CHAT_BUBBLE_THEME.botBackground,
      );
      userPicker.dispatchEvent(new Event("input", { bubbles: true }));
      userPicker.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const theme = chatBubbleThemePreference.get();
    expect(theme.userBackground).toBe(DEFAULT_CHAT_BUBBLE_THEME.botBackground);
    expect(theme.botBackground).not.toBe(theme.userBackground);
    expect(areColorsTooClose(theme.userBackground, theme.botBackground)).toBe(false);
  });

  it("sets light primary, secondary, link, and glass surface tokens for light backgrounds", () => {
    const tokens = chatSurfaceTokens("#e6ebee")!;
    expect(tokens.colorScheme).toBe("light");
    expect(tokens["--foreground"]).toBe("#1c1c1c");
    expect(tokens["--secondary-foreground"]).toBe("#1c1c1c");
    expect(tokens["--primary"]).toBe("#1c1c1c");
    expect(tokens["--primary-foreground"]).toBe("#fcfcfc");
    expect(tokens["--glass-tint"]).toBe("#e6ebee");
    expect(tokens["--link"]).toBe("#0b6dd3");
  });
});
