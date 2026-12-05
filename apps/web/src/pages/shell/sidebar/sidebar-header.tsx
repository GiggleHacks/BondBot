import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@rakazo/ui-web";
import { CheckSquare, LayoutGrid, Plus, Search } from "lucide-react";
import { BondBotMark } from "../../../components/BondBotMark";
import { IconTooltip } from "../../../components/IconTooltip";
import { WindowChrome } from "../../../components/WindowChrome";
import { desktopBridge, windowChromeKind } from "../../../lib/platform/desktop";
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
  allSelected = false,
  hasSelection = false,
  hasSelectableBots,
  onToggleSelectAll,
  bots,
  setMobileSidebarOpen,
  setPanel,
  navigate,
  setNewSpaceOpen,
  openAgentImport,
  setCreateBotOpen,
}: {
  mini?: boolean;
  createMenuOpen: boolean;
  setCreateMenuOpen: (open: boolean) => void;
  multiviewOpen?: boolean;
  onToggleMultiview?: () => void;
  searchOpen?: boolean;
  onSearch?: () => void;
  allSelected?: boolean;
  hasSelection?: boolean;
  hasSelectableBots?: boolean;
  onToggleSelectAll?: () => void;
  bots: Bot[];
  setMobileSidebarOpen: (open: boolean) => void;
  setPanel: (panel: Panel) => void;
  navigate: (path: string) => void;
  setNewSpaceOpen: (open: boolean) => void;
  openAgentImport: () => void;
  setCreateBotOpen: (open: boolean) => void;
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
      className={`app-drag flex items-center ${mini ? `flex-col gap-1 px-0 pb-3 ${hasWindowChrome && !rail ? "pt-5" : "pt-2"}` : "justify-between px-3 pt-2.5 pb-3"}`}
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
              size="icon"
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
        {onToggleSelectAll && !mini && !searchOpen && (hasSelectableBots ?? bots.length > 0) ? (
          <IconTooltip
            label={allSelected ? t`Clear selection` : t`Select all bots`}
            side={labelSide}
          >
            <Button
              variant="floating"
              size="icon"
              aria-label={allSelected ? t`Clear selection` : t`Select all bots`}
              aria-pressed={allSelected}
              data-testid="sidebar-select-toggle"
              onClick={onToggleSelectAll}
              className={`app-no-drag ${
                allSelected
                  ? "text-primary ring-1 ring-primary/60"
                  : hasSelection
                    ? "text-primary"
                    : ""
              }`}
            >
              <CheckSquare className={ICON} strokeWidth={STROKE} aria-hidden="true" />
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
        <Popover open={createMenuOpen} onOpenChange={setCreateMenuOpen}>
          <IconTooltip label={t`Create`} side={labelSide}>
            <PopoverTrigger
              render={
                <Button
                  variant={mini ? "ghost" : "floating"}
                  size="icon"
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
              <BotCreatePicker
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
