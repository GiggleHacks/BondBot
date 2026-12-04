import { useLingui } from "@lingui/react/macro";
import type { BotAvatarFamily } from "@rakazo/contracts";
import { BOT_AVATAR_SET_LIST } from "@rakazo/contracts";

/** Every bot avatar set as a menu choice, with its family where the name alone could be anything. */
export function useBotAvatarSetChoices(): { key: string; label: string }[] {
  const { t } = useLingui();
  const families: Record<Exclude<BotAvatarFamily, "classic">, string> = {
    aliens: t`Aliens`,
    ghosts: t`Ghosts`,
    operators: t`Operators`,
  };
  return BOT_AVATAR_SET_LIST.map((set) => ({
    key: set.id,
    label: set.family === "classic" ? set.name : `${families[set.family]}: ${set.name}`,
  }));
}
