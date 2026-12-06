// @vitest-environment jsdom

import type { Bot } from "@rakazo/contracts";
import { webDarkTokens } from "@rakazo/ui-tokens";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIXED_USER_BUBBLE, useUserBubble } from "./use-active-chat";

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
  it("matches the shared fixed theme token so user bubbles keep one colour across themes and chats", () => {
    expect(FIXED_USER_BUBBLE).toEqual({
      background: webDarkTokens.chatUser,
      foreground: webDarkTokens.chatUserForeground,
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
});
