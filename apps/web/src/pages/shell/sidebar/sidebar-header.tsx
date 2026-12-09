import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@rakazo/ui-web";
import { Activity, Bell, LayoutGrid, Plus, Search } from "lucide-react";
import type { ComponentProps } from "react";
import { BondBotMark } from "../../../components/BondBotMark";
import { IconTooltip } from "../../../components/IconTooltip";
import { WindowChrome } from "../../../components/WindowChrome";
import { desktopBridge, windowChromeKind } from "../../../lib/platform/desktop";
import { useMemberLimits } from "../../../lib/spaces/space-policy";
import { useAppRail } from "../app-rail";
import { BotCreatePicker } from "../bots/bot-picker";
import type { Panel } from "../right-panel-state";

// A size class, since the Button sizes any svg without one to 16px.
const ICON = "size-4";
const STROKE = 1.75;

export function SidebarHeader({
  mini = false,
  createMenuOpen,
  setCreateMenuOpen,
  multiviewOpen = false,
  onToggleMultiview,
  searchOpen = false,
  onSearch,
  bots,
  setMobileSidebarOpen,
  setPanel,
  navigate,
  setNewSpaceOpen,
  openAgentImport,
  setCreateBotOpen,
  onOpenMissionControl,
  onOpenInbox,
  inboxCount = 0,
}: {
  mini?: boolean;
  createMenuOpen: boolean;
  setCreateMenuOpen: (open: boolean) => void;
  multiviewOpen?: boolean;
  onToggleMultiview?: () => void;
  searchOpen?: boolean;
  onSearch?: () => void;
  bots: Bot[];
  setMobileSidebarOpen: (open: boolean) => void;
  setPanel: (panel: Panel) => void;
  navigate: (path: string) => void;
  setNewSpaceOpen: (open: boolean) => void;
  openAgentImport: () => void;
  setCreateBotOpen: (open: boolean) => void;
  onOpenMissionControl?: () => void;
  onOpenInbox?: () => void;
  inboxCount?: number;
}) {
  const { t } = useLingui();
  const chromeKind = windowChromeKind(desktopBridge());
  const hasWindowChrome = chromeKind !== "none";
  // The rail holds the window controls from md up; the phone drawer still needs them.
  const rail = useAppRail();
  // In the icon rail the actions stack, so a label above or below covers its neighbour.
  const labelSide = mini ? "inline-end" : undefined;
  // In the rail the buttons share the bot tiles' box, so hover shapes line up. Elsewhere they
  // float like the chat header's.
  const railTile = mini ? "size-12 rounded-xl text-muted-foreground" : "";
  return (
    <div
      className={`app-drag flex items-center ${mini ? `flex-col gap-1 px-0 ${hasWindowChrome && !rail ? "pt-5 pb-3" : "pt-0.5 pb-4.5"}` : "justify-between px-3 pt-2 pb-2.5"}`}
    >
      <div className={`flex items-center ${mini ? "flex-col gap-2" : "gap-2"}`}>
        {hasWindowChrome ? <WindowChrome className={rail ? "md:hidden" : undefined} /> : null}
        <BondBotMark mini={mini} />
      </div>
      {/* Fits beside the macOS window controls at the narrowest sidebar width. */}
      <div className={`relative flex items-center gap-1 ${mini ? "flex-col" : ""}`}>
        {onSearch && !mini ? (
          <IconTooltip label={t`Search`} side={labelSide}>
            <Button
              variant="floating"
              size="icon-lg"
              aria-label={t`Search`}
              aria-pressed={searchOpen}
              data-testid="sidebar-search-trigger"
              onClick={onSearch}
              className="app-no-drag max-md:hidden"
            >
              <Search className={ICON} strokeWidth={STROKE} aria-hidden="true" />
            </Button>
          </IconTooltip>
        ) : null}
        {onToggleMultiview && mini ? (
          <IconTooltip label={t`Multiview`} side={labelSide}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t`Multiview`}
              aria-pressed={multiviewOpen}
              data-testid="sidebar-multiview-trigger"
              onClick={onToggleMultiview}
              className={`app-no-drag ${railTile} ${multiviewOpen ? "text-foreground ring-1 ring-border" : ""}`}
            >
              <LayoutGrid className={ICON} strokeWidth={STROKE} aria-hidden="true" />
            </Button>
          </IconTooltip>
        ) : null}
        {onOpenMissionControl && !mini ? (
          <IconTooltip label="Mission Control" side={labelSide}>
            <Button
              variant="floating"
              size="icon"
              aria-label="Mission Control"
              data-testid="open-mission-control-btn"
              onClick={onOpenMissionControl}
              className="app-no-drag max-md:hidden"
            >
              <Activity className={ICON} strokeWidth={STROKE} aria-hidden="true" />
            </Button>
          </IconTooltip>
        ) : null}
        {onOpenInbox && !mini ? (
          <IconTooltip label="Approvals Inbox" side={labelSide}>
            <Button
              variant="floating"
              size="icon"
              aria-label="Approvals Inbox"
              data-testid="open-approvals-inbox-btn"
              onClick={onOpenInbox}
              className="app-no-drag relative max-md:hidden"
            >
              <Bell className={ICON} strokeWidth={STROKE} aria-hidden="true" />
              {inboxCount > 0 ? (
                <span
                  data-testid="fleet-inbox-badge"
                  className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-amber-500 px-1 text-center text-caption font-bold leading-4 text-zinc-950 tabular-nums"
                >
                  {inboxCount}
                </span>
              ) : null}
            </Button>
          </IconTooltip>
        ) : null}
        <Popover open={createMenuOpen} onOpenChange={setCreateMenuOpen}>
          <IconTooltip label={t`Create`} side={labelSide}>
            <PopoverTrigger
              render={
                <Button
                  variant={mini ? "ghost" : "floating"}
                  size="icon-lg"
                  className={`app-no-drag ${railTile}`}
                />
              }
              aria-label={t`Create`}
              data-testid="create-menu-trigger"
            >
              <Plus className={ICON} strokeWidth={STROKE} aria-hidden="true" />
            </PopoverTrigger>
          </IconTooltip>
          {/* Unmount with the state change so the panel it opens never coexists with the menu. */}
          {createMenuOpen ? (
            <PopoverContent
              align="end"
              className="app-no-drag w-auto gap-0 overflow-hidden p-0 data-closed:animate-none"
            >
              <PolicyBotCreatePicker
                bots={bots}
                onCreateBot={() => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  setCreateBotOpen(true);
                }}
                onImportAgent={() => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  openAgentImport();
                }}
                onOpenBot={(id) => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  navigate(`/app/${id}`);
                }}
                onCreateGroup={() => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  setPanel("create-group");
                }}
                onCreateSpace={() => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  setNewSpaceOpen(true);
                }}
              />
            </PopoverContent>
          ) : null}
        </Popover>
      </div>
    </div>
  );
}

/** Mounted with the menu, so the Space's policy is read only once it opens. */
function PolicyBotCreatePicker(
  props: Omit<ComponentProps<typeof BotCreatePicker>, "createLocked">,
) {
  return <BotCreatePicker {...props} createLocked={useMemberLimits().botsLocked} />;
}
