import { useLingui } from "@lingui/react/macro";
import type { Me } from "@rakazo/contracts";
import { APPEARANCE_PREFERENCES } from "@rakazo/ui-tokens";
import {
  Import,
  Keyboard,
  LayoutTemplate,
  Lock,
  Moon,
  Plug,
  Plus,
  ScrollText,
  Users,
} from "lucide-react";
import { computersAreUnavailable } from "../../lib/computers/computer-sandbox";
import { desktopBridge } from "../../lib/platform/desktop";
import type { AppearancePreference } from "../../lib/preferences/ui-appearance";
import {
  getUiAppearancePreference,
  setUiAppearance,
  uiAppearancePreference,
} from "../../lib/preferences/ui-appearance";
import { useMemberLimits } from "../../lib/spaces/space-policy";
import { useAppearanceLabel } from "../settings/appearance-pickers";
import { useSettingsNavItems } from "../settings/settings-nav";
import type { CommandPaletteAction } from "./command-palette";
import type { SettingsSection, ShellOverlay } from "./shell-overlay-url";

/** What the command menu offers: create, connect, settings sections, and appearance. */
export function usePaletteActions({
  me,
  messagingEnabled,
  onNewBot,
  onNewGroup,
  onNewSpace,
  onShortcuts,
  setOverlay,
  openSettings,
}: {
  me: Me | null | undefined;
  messagingEnabled: boolean;
  onNewBot: () => void;
  onNewGroup: () => void;
  onNewSpace: () => void;
  onShortcuts: () => void;
  setOverlay: (overlay: ShellOverlay) => void;
  openSettings: (section: SettingsSection) => void;
}): CommandPaletteAction[] {
  const { t } = useLingui();
  const appearanceLabel = useAppearanceLabel();
  const settingsNavItems = useSettingsNavItems({
    messaging: messagingEnabled,
    wallet: Boolean(me?.paymentWalletProvider),
    computer: me?.computerSettingsEnabled === true && computersAreUnavailable(me?.sandboxProvider),
    vpn: true,
    billing: me?.billingEnabled === true,
    updates: Boolean(desktopBridge()?.update),
    labs: Boolean(me?.labsAvailable.length),
  });
  // The sidebar disables the same choice where only the Space's owner can create bots.
  const { botsLocked } = useMemberLimits();
  return [
    ...(botsLocked
      ? []
      : [
          {
            id: "new-bot",
            label: t`New bot`,
            icon: Plus,
            onSelect: onNewBot,
          },
        ]),
    {
      id: "new-group",
      label: t`New group chat`,
      icon: Users,
      onSelect: onNewGroup,
    },
    {
      id: "new-space",
      label: t`New private space`,
      icon: Lock,
      onSelect: onNewSpace,
    },
    {
      id: "integrations",
      label: t`Connect apps`,
      icon: Plug,
      onSelect: () => setOverlay({ kind: "integrations" }),
    },
    {
      id: "bot-templates",
      label: t`Bot templates`,
      icon: LayoutTemplate,
      onSelect: () => setOverlay({ kind: "templates" }),
    },
    {
      id: "import-agent",
      label: t`Import an agent`,
      icon: Import,
      onSelect: () => setOverlay({ kind: "import" }),
    },
    {
      id: "keyboard-shortcuts",
      label: t`Keyboard shortcuts`,
      icon: Keyboard,
      onSelect: onShortcuts,
    },
    {
      id: "skills",
      label: t`Skills`,
      icon: ScrollText,
      onSelect: () => setOverlay({ kind: "skills" }),
    },
    ...settingsNavItems.map(({ id, label, icon }) => ({
      id: `settings-${id}`,
      label: t`Settings: ${label}`,
      icon,
      onSelect: () => openSettings(id),
    })),
    ...APPEARANCE_PREFERENCES.map((value) => ({
      value,
      label: appearanceLabel(value),
      icon: Moon,
    })).map(({ value, label, icon }) => ({
      id: `appearance-${value}`,
      label: t`Appearance: ${label}`,
      icon,
      checked: uiAppearancePreference.get() === value,
      onSelect: () => uiAppearancePreference.set(value),
    })),
  ];
}
