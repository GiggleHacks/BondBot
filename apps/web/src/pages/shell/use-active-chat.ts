import type { Bot, Group } from "@rakazo/contracts";
import { chatSnoozed, chatUserBubbleColors } from "@rakazo/core";
import { webDarkTokens } from "@rakazo/ui-tokens";
import { useMemo, useRef } from "react";
import { bondbotFeatures } from "../../lib/preferences/bondbot-features";
import type { ChatTarget } from "../../lib/query/query";

/** My messages keep one colour in every chat; the bot's colour tints the bot's own bubbles. */
export const FIXED_USER_BUBBLE = {
  background: webDarkTokens.chatUser,
  foreground: webDarkTokens.chatUserForeground,
};

/** My bubble in a bot's chat: the fixed colour, or a dark tint of the bot's colour when chosen. */
export function useUserBubble(bot: Pick<Bot, "color" | "id"> | undefined) {
  const tinted = bondbotFeatures.botTintedBubbles.use();
  return useMemo(() => {
    if (!bot) return undefined;
    return tinted ? chatUserBubbleColors(bot.color, bot.id) : FIXED_USER_BUBBLE;
  }, [bot?.color, bot?.id, tinted]);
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
  const userBubble = useUserBubble(active);
  const activeGroup = groups.find((group) => group.id === groupId);
  const activeBotId = useRef<string | undefined>(inGroup ? undefined : active?.id);
  activeBotId.current = inGroup ? undefined : active?.id;
  const activeGroupId = useRef<string | undefined>(groupId);
  activeGroupId.current = groupId;
  return { inGroup, routeChat, active, activeGroup, activeBotId, activeGroupId, userBubble };
}
