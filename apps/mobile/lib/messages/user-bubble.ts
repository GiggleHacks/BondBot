import type { ColorTokens } from "@rakazo/ui-tokens";

export type UserBubble = { background: string; foreground: string };

/** Your bubbles keep one universal color across every chat. */
export const FIXED_USER_BUBBLE: UserBubble = { background: "#2B5278", foreground: "#FFFFFF" };

/** Apply the universal user bubble override onto the active theme tokens. */
export function withUserBubble(
  tokens: ColorTokens,
  userBubble: UserBubble | undefined,
): ColorTokens {
  return userBubble
    ? { ...tokens, chatUser: userBubble.background, chatUserForeground: userBubble.foreground }
    : tokens;
}
