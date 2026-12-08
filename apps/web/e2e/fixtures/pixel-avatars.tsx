import "../../src/styles.css";
import { I18nProvider } from "@lingui/react";
import type { BotAvatarSet } from "@rakazo/contracts";
import { BOT_AVATAR_SET_LIST, CHARACTER_BOT_AVATAR_SETS } from "@rakazo/contracts";
import type { LogoAvatarActivity } from "@rakazo/core";
import { BotAvatar } from "@rakazo/ui-web";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { bootstrapI18n, i18n } from "../../src/lib/locale/i18n";
import { BotStylePicker } from "../../src/pages/shell/bots/bot-style-picker";

const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get("theme") === "light" ? "light" : "dark";
const COLOR = "#2A92FE";
const POSES: { activity: LogoAvatarActivity; name: string }[] = [
  { activity: "idle", name: "Idle" },
  { activity: "thinking", name: "Looking around" },
  { activity: "writing", name: "Working" },
];
const NAMES = Object.fromEntries(BOT_AVATAR_SET_LIST.map((set) => [set.id, set.name]));

function CharacterAvatars() {
  const [set, setSet] = useState<BotAvatarSet>("hoodie");
  return (
    <main className="flex gap-8 bg-background p-6 text-foreground" style={{ width: 1180 }}>
      <section aria-label="Character sets" className="grid flex-1 grid-cols-3 gap-3">
        {CHARACTER_BOT_AVATAR_SETS.map((id) => (
          <article
            key={id}
            aria-label={NAMES[id]}
            className="space-y-2 rounded-xl border border-border bg-card p-3"
          >
            <h2 className="text-body-sm font-medium">{NAMES[id]}</h2>
            <div className="flex flex-wrap items-end gap-2">
              {POSES.map((pose) => (
                <BotAvatar
                  key={pose.activity}
                  color={COLOR}
                  avatarSet={id}
                  identity={`${id}-${pose.activity}`}
                  activity={pose.activity}
                  size={56}
                />
              ))}
              <BotAvatar color={COLOR} avatarSet={id} identity={id} activity="idle" size={24} />
            </div>
          </article>
        ))}
      </section>
      <section aria-label="Style picker" className="w-[320px] shrink-0 space-y-3">
        <BotAvatar color={COLOR} avatarSet={set} identity="picked" activity="writing" size={78} />
        <BotStylePicker value={set} color={COLOR} identity="picked" onChange={setSet} />
      </section>
    </main>
  );
}

await bootstrapI18n("en");
createRoot(document.getElementById("root")!).render(
  <I18nProvider i18n={i18n}>
    <CharacterAvatars />
  </I18nProvider>,
);
