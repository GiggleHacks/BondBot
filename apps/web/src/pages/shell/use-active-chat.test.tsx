// @vitest-environment jsdom

import type { Bot, Group } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chatBubbleThemePreference,
  DEFAULT_CHAT_BUBBLE_THEME,
} from "../../lib/preferences/chat-bubble-colors";
import { FIXED_USER_BUBBLE, useActiveChat, useUserBubble } from "./use-active-chat";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  localStorage.clear();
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

describe("useUserBubble", () => {
  it("uses the universal Telegram-style color regardless of bot color", () => {
    expect(FIXED_USER_BUBBLE).toEqual({
      background: DEFAULT_CHAT_BUBBLE_THEME.userBackground,
      foreground: DEFAULT_CHAT_BUBBLE_THEME.userForeground,
    });

    let bubble: ReturnType<typeof useUserBubble>;
    function Harness({ bot }: { bot: Pick<Bot, "id" | "color"> }) {
      bubble = useUserBubble(bot);
      return null;
    }

    act(() => {
      root.render(<Harness bot={{ id: "bot-a", color: "#3B82F6" }} />);
    });
    expect(bubble).toEqual(FIXED_USER_BUBBLE);

    act(() => {
      root.render(<Harness bot={{ id: "bot-b", color: "#FF781C" }} />);
    });
    expect(bubble).toEqual(FIXED_USER_BUBBLE);
  });

  it("follows customized BondBot chat colors in both bot and group chats", () => {
    act(() => {
      chatBubbleThemePreference.set({
        preset: "custom",
        userBackground: "#0b63d6",
        userForeground: "#ffffff",
        botBackground: "#202c33",
        botForeground: "#e9edef",
        chatBackground: "#0b141a",
      });
    });

    let result: ReturnType<typeof useActiveChat> | undefined;
    const bots = [
      {
        id: "bot-a",
        name: "Alpha",
        color: "#FF781C",
        status: "idle",
        unread: false,
        updatedAt: "",
      },
    ] as unknown as Bot[];
    const groups = [
      { id: "group-1", name: "Team", members: [], unread: false, updatedAt: "" },
    ] as unknown as Group[];

    function Probe({ botId, groupId }: { botId?: string; groupId?: string }) {
      result = useActiveChat({ botId, groupId, startChat: undefined, bots, groups, now: 0 });
      return null;
    }

    act(() => root.render(<Probe botId="bot-a" />));
    expect(result?.userBubble).toEqual({ background: "#0b63d6", foreground: "#ffffff" });
    expect(result?.botBubble).toEqual({ background: "#202c33", foreground: "#e9edef" });
    expect(result?.chatBackground).toBe("#0b141a");

    act(() => root.render(<Probe groupId="group-1" />));
    expect(result?.userBubble).toEqual({ background: "#0b63d6", foreground: "#ffffff" });
    expect(result?.botBubble).toEqual({ background: "#202c33", foreground: "#e9edef" });
  });
});
