import { isOperatorBotAvatarSet, isPixelBotAvatarSet } from "@rakazo/contracts";
import { notificationAvatarSource } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";

type AvatarBot = { id: string; color: string; avatarSet?: string | null };

const ICON_SIZE = 96;
const icons = new Map<string, { key: string; icon?: string }>();

const avatarKey = (bot: AvatarBot) => `${bot.avatarSet ?? ""}\n${bot.color}`;

// Chromium and Electron do not reliably draw SVG notification icons.
export function rasterizeAvatar(source: string, size = ICON_SIZE): Promise<string | undefined> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext("2d");
        if (!context) return resolve(undefined);
        context.drawImage(image, 0, 0, size, size);
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(undefined);
      }
    };
    image.onerror = () => resolve(undefined);
    image.src = source;
  });
}

/** Renders these bots' icons ahead of their notifications and forgets every other bot. */
export function prepareNotificationIcons(bots: readonly AvatarBot[]) {
  const ids = new Set(bots.map((bot) => bot.id));
  for (const id of icons.keys()) if (!ids.has(id)) icons.delete(id);
  for (const bot of bots) {
    const key = avatarKey(bot);
    if (icons.get(bot.id)?.key === key) continue;
    const entry: { key: string; icon?: string } = { key };
    icons.set(bot.id, entry);
    const settle = (source: string) => {
      if (!source.startsWith("data:image/svg+xml,")) {
        entry.icon = source;
        return;
      }
      void rasterizeAvatar(source).then((icon) => {
        entry.icon = icon;
      });
    };
    if (isOperatorBotAvatarSet(bot.avatarSet)) {
      // The Operator drawings load only once a bot wears one.
      void bestEffort(
        "load operator avatars",
        import("@rakazo/core/operator-avatars").then(({ operatorAvatarSvg }) =>
          settle(notificationAvatarSource(bot, undefined, operatorAvatarSvg)),
        ),
      );
      continue;
    }
    if (!isPixelBotAvatarSet(bot.avatarSet)) {
      settle(notificationAvatarSource(bot));
      continue;
    }
    // Pixel designs load only once a bot wears one.
    void bestEffort(
      "load pixel avatar designs",
      import("@rakazo/core/pixel-avatars").then(({ PIXEL_AVATAR_DESIGNS }) =>
        settle(notificationAvatarSource(bot, PIXEL_AVATAR_DESIGNS)),
      ),
    );
  }
}

/** The bot's prepared avatar, or undefined to keep the browser default. */
export function notificationIcon(bot: AvatarBot): string | undefined {
  const entry = icons.get(bot.id);
  return entry?.key === avatarKey(bot) ? entry.icon : undefined;
}
