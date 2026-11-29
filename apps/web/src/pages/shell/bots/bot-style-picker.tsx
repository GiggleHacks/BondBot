import { useLingui } from "@lingui/react/macro";
import type { BotAvatarFamily, BotAvatarSet } from "@rakazo/contracts";
import { BOT_AVATAR_FAMILIES, BOT_AVATAR_SET_LIST } from "@rakazo/contracts";
import { BotAvatar } from "@rakazo/ui-web";

export function useBotAvatarFamilyLabels(): Record<BotAvatarFamily, string> {
  const { t } = useLingui();
  return {
    classic: t`Classic`,
    aliens: t`Aliens`,
    robots: t`Evil robots`,
    ghosts: t`Ghosts`,
    constructs: t`Constructs`,
  };
}

/** Every set's name as a list option, with its family where the name alone could be anything. */
export function useBotAvatarSetOptions(): { value: BotAvatarSet; label: string }[] {
  const families = useBotAvatarFamilyLabels();
  return BOT_AVATAR_SET_LIST.map((set) => ({
    value: set.id,
    label: set.family === "classic" ? set.name : `${families[set.family]}: ${set.name}`,
  }));
}

/** A live preview of every set in this bot's colour, grouped by family. */
export function BotStylePicker({
  value,
  color,
  identity,
  onChange,
}: {
  value: BotAvatarSet;
  color: string;
  identity?: string;
  onChange: (set: BotAvatarSet) => void;
}) {
  const families = useBotAvatarFamilyLabels();
  return (
    <div className="space-y-1" data-testid="bot-style-picker">
      {BOT_AVATAR_FAMILIES.map((family) => (
        <fieldset key={family} className="m-0 flex min-w-0 items-center gap-2 border-0 p-0">
          <legend className="sr-only">{families[family]}</legend>
          <span aria-hidden="true" className="w-20 shrink-0 text-caption text-muted-foreground">
            {families[family]}
          </span>
          <div className="flex flex-wrap gap-1">
            {BOT_AVATAR_SET_LIST.filter((set) => set.family === family).map((set) => {
              const selected = set.id === value;
              return (
                <button
                  key={set.id}
                  type="button"
                  title={set.name}
                  aria-label={set.name}
                  aria-pressed={selected}
                  onClick={() => {
                    if (!selected) onChange(set.id);
                  }}
                  className={`flex size-10 items-center justify-center rounded-lg transition-[transform,background-color] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    selected ? "bg-secondary ring-2 ring-foreground" : "hover:bg-secondary"
                  }`}
                >
                  <BotAvatar
                    color={color}
                    avatarSet={set.id}
                    identity={identity}
                    activity="idle"
                    size={30}
                  />
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
