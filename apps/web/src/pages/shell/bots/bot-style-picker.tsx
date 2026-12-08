import { Trans, useLingui } from "@lingui/react/macro";
import type { BotAvatarFamily, BotAvatarSet } from "@rakazo/contracts";
import { BOT_AVATAR_FAMILIES, BOT_AVATAR_SET_LIST, BOT_COLORS } from "@rakazo/contracts";
import {
  BotAvatar,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@rakazo/ui-web";
import { ChevronDown } from "lucide-react";
import { useState } from "react";

export function useBotAvatarFamilyLabels(): Record<BotAvatarFamily, string> {
  const { t } = useLingui();
  return {
    classic: t`Classic`,
    spirits: t`Spirits`,
    critters: t`Critters`,
    companions: t`Companions`,
    charms: t`Charms`,
    crew: t`Crew`,
    playful: t`Playful`,
  };
}

/** A live preview of every set in this bot's colour, grouped by family. */
export function BotStylePicker({
  value,
  color,
  identity,
  named = false,
  onChange,
}: {
  value: BotAvatarSet;
  color: string;
  identity?: string;
  /** Large tiles with each set's name under it, for choosing from a full gallery. */
  named?: boolean;
  onChange: (set: BotAvatarSet) => void;
}) {
  const families = useBotAvatarFamilyLabels();
  return (
    <div className={named ? "flex flex-col gap-3" : "space-y-1"} data-testid="bot-style-picker">
      {BOT_AVATAR_FAMILIES.map((family) => (
        <fieldset
          key={family}
          className={cn("m-0 min-w-0 border-0 p-0", !named && "flex items-center gap-2")}
        >
          <legend className="sr-only">{families[family]}</legend>
          <span
            aria-hidden="true"
            className={cn(
              "text-caption text-muted-foreground",
              named ? "mb-1 block" : "w-20 shrink-0",
            )}
          >
            {families[family]}
          </span>
          <div className={named ? "grid grid-cols-3 gap-2 sm:grid-cols-6" : "flex flex-wrap gap-1"}>
            {BOT_AVATAR_SET_LIST.filter((set) => set.family === family).map((set) => {
              const selected = set.id === value;
              return (
                <button
                  key={set.id}
                  type="button"
                  title={named ? undefined : set.name}
                  aria-label={set.name}
                  aria-pressed={selected}
                  onClick={() => {
                    if (named || !selected) onChange(set.id);
                  }}
                  className={cn(
                    "flex items-center justify-center rounded-lg transition-[transform,background-color] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    named ? "flex-col gap-1 py-2" : "size-10",
                    selected ? "bg-secondary ring-2 ring-foreground" : "hover:bg-secondary",
                  )}
                >
                  <BotAvatar
                    color={color}
                    avatarSet={set.id}
                    identity={identity}
                    activity="idle"
                    size={named ? 44 : 30}
                  />
                  {named ? <span className="text-caption">{set.name}</span> : null}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

// The account's style has no bot of its own to borrow a colour from.
const GALLERY_COLOR = BOT_COLORS[5]!;

/** The account's default style: the current one, opening a gallery of every set. */
export function BotStyleGallery({
  value,
  labelledBy,
  onChange,
}: {
  value: BotAvatarSet;
  labelledBy: string;
  onChange: (set: BotAvatarSet) => void;
}) {
  const [open, setOpen] = useState(false);
  const name = BOT_AVATAR_SET_LIST.find((set) => set.id === value)?.name;
  const valueId = `${labelledBy}-value`;
  return (
    <>
      <Button
        variant="outline"
        type="button"
        className="w-56 max-w-full justify-start"
        aria-labelledby={`${labelledBy} ${valueId}`}
        aria-haspopup="dialog"
        data-testid="bot-style-select"
        onClick={() => setOpen(true)}
      >
        <BotAvatar color={GALLERY_COLOR} avatarSet={value} activity="idle" size={22} />
        <span id={valueId} className="me-auto truncate">
          {name}
        </span>
        <ChevronDown className="text-muted-foreground" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
          data-testid="bot-style-gallery"
        >
          <DialogHeader>
            <DialogTitle>
              <Trans>Bot style</Trans>
            </DialogTitle>
          </DialogHeader>
          <BotStylePicker
            named
            value={value}
            color={GALLERY_COLOR}
            onChange={(next) => {
              setOpen(false);
              if (next !== value) onChange(next);
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
