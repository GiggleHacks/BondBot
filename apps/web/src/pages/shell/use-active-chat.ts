import type { Bot, Group } from "@rakazo/contracts";
import { chatSnoozed } from "@rakazo/core";
import { useMemo, useRef } from "react";
import {
  chatBubbleThemePreference,
  DEFAULT_CHAT_BUBBLE_THEME,
} from "../../lib/preferences/chat-bubble-colors";
import type { ChatTarget } from "../../lib/query/query";

/** Default universal Telegram-style color for your bubbles; bot bubbles stay distinct. */
export const FIXED_USER_BUBBLE = {
  background: DEFAULT_CHAT_BUBBLE_THEME.userBackground,
  foreground: DEFAULT_CHAT_BUBBLE_THEME.userForeground,
};

/** My bubble in any chat, following the user's chosen BondBot chat colors (never per-bot). */
export function useUserBubble(bot: Pick<Bot, "color" | "id"> | undefined, hasChat = Boolean(bot)) {
  const theme = chatBubbleThemePreference.use();
  return useMemo(() => {
    if (!hasChat) return undefined;
    return { background: theme.userBackground, foreground: theme.userForeground };
  }, [hasChat, theme.userBackground, theme.userForeground]);
}

/** Bot bubble colors and optional chat background override from BondBot settings. */
export function useChatBubbleColors() {
  const theme = chatBubbleThemePreference.use();
  return useMemo(
    () => ({
      userBubble: { background: theme.userBackground, foreground: theme.userForeground },
      botBubble: { background: theme.botBackground, foreground: theme.botForeground },
      chatBackground: theme.chatBackground,
    }),
    [
      theme.userBackground,
      theme.userForeground,
      theme.botBackground,
      theme.botForeground,
      theme.chatBackground,
    ],
  );
}

/** The chat the shell shows: the one the route names, or one to stand in for it. */
export function useActiveChat({
  botId,
  groupId,
  startChat,
  bots,
  groups,
  now,
}: {
  botId: string | undefined;
  groupId: string | undefined;
  /** The chat reopened from cache when the shell started. */
  startChat: ChatTarget | undefined;
  bots: Bot[];
  groups: Group[];
  now: number;
}) {
  const inGroup = Boolean(groupId);
  // Until the route names the chat reopened from cache, that chat stands in for it.
  const routeChat = botId || groupId ? undefined : startChat;
  const active =
    inGroup || routeChat?.groupId
      ? undefined
      : (bots.find((b) => b.id === (botId ?? routeChat?.botId)) ??
        // With no chat named, open one that's in the list, not a snoozed one.
        bots.find((b) => !chatSnoozed(b, now)) ??
        bots[0]);
  const hasChat = Boolean(active) || inGroup;
  const { userBubble: chosenUser, botBubble: chosenBot, chatBackground } = useChatBubbleColors();
  const userBubble = hasChat ? chosenUser : undefined;
  const botBubble = hasChat ? chosenBot : undefined;
  const activeGroup = groups.find((group) => group.id === groupId);
  const activeBotId = useRef<string | undefined>(inGroup ? undefined : active?.id);
  activeBotId.current = inGroup ? undefined : active?.id;
  const activeGroupId = useRef<string | undefined>(groupId);
  activeGroupId.current = groupId;
  return {
    inGroup,
    routeChat,
    active,
    activeGroup,
    activeBotId,
    activeGroupId,
    userBubble,
    botBubble,
    chatBackground: hasChat ? chatBackground : null,
  };
}
