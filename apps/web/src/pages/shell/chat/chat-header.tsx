import { useLingui } from "@lingui/react/macro";
import type { Bot, Group, ThreadSnapshot } from "@rakazo/contracts";
import { MEETING_CALENDAR_RETURN_PARAM } from "@rakazo/contracts";
import {
  BotAvatar,
  Button,
  GroupAvatar,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@rakazo/ui-web";
import { ChevronLeft, Ellipsis, Gift, LayoutGrid, Monitor, Phone, Video } from "lucide-react";
import { lazy, Suspense, useEffect, useId, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useBilling } from "../../../components/billing/SubscriptionGate";
import { ConnectionBars } from "../../../components/ConnectionBars";
import { AsleepMoon } from "../../../components/computers/AsleepMoon";
import { IconTooltip } from "../../../components/IconTooltip";
import { ModelBrandIcon, modelBrandKey } from "../../../components/ModelBrandIcon";
import { ModelSwitcher } from "../../../components/ModelSwitcher";
import { InviteDialog } from "../../../components/spaces/InviteDialog";
import { WindowChrome } from "../../../components/WindowChrome";
import { ASLEEP_AVATAR_CLASS, ASLEEP_LABEL, isBotAsleep } from "../../../lib/computers/bot-asleep";
import { desktopBridge, windowChromeKind } from "../../../lib/platform/desktop";
import { bondbotFeatures } from "../../../lib/preferences/bondbot-features";
import { ComputerVpnFlagChip, ComputerVpnPopover } from "../computer-vpn-control";
import type { ComputerVpnController } from "../use-computer-vpn";
import { MessagePinsMenu } from "./message-pins";

const MeetingsDialog = lazy(() => import("../meetings/meetings-dialog"));

/** The floating header over the transcript: navigation, the chat's name, call and invite. */
export function ChatHeader({
  inGroup,
  active,
  activeGroup,
  activeSnapshot,
  phoneCallsEnabled,
  meetingsEnabled,
  voiceReady,
  inCall,
  panelOpen,
  onOpenNavigation,
  onTogglePanel,
  onCall,
  vpn,
  screenDocked = false,
  onToggleScreenDock,
  multiviewOpen = false,
  onToggleMultiview,
  onSwitchModel,
}: {
  inGroup: boolean;
  active: Bot | undefined;
  activeGroup: Group | undefined;
  activeSnapshot: ThreadSnapshot | null;
  phoneCallsEnabled: boolean;
  meetingsEnabled?: boolean;
  /** False while the voice status loads or no voice is connected; the button then opens voice settings. */
  voiceReady: boolean;
  inCall: boolean;
  panelOpen: boolean;
  onOpenNavigation: () => void;
  onTogglePanel: () => void;
  onCall: (bot: Bot) => void;
  vpn?: ComputerVpnController;
  /** The screen docked above the chat is showing. */
  screenDocked?: boolean;
  /** Shows or hides the docked screen; left out where there is nothing to dock. */
  onToggleScreenDock?: () => void;
  multiviewOpen?: boolean;
  onToggleMultiview?: () => void;
  /** Saves a model switch for the chat's bot; resolves only once it is saved. */
  onSwitchModel?: (choice: {
    provider: string;
    modelId: string;
  }) => Promise<{ provider: string; modelId: string } | undefined>;
}) {
  const { t } = useLingui();
  const referral = useBilling().status?.referral;
  const [inviteOpen, setInviteOpen] = useState(false);
  const macChrome = windowChromeKind(desktopBridge()) === "darwin";
  const connectionBarsEnabled = bondbotFeatures.connectionBars.use();
  const quickModelSwitcherEnabled = bondbotFeatures.quickModelSwitcher.use();
  const asleepId = useId();
  const asleep =
    !inGroup &&
    Boolean(active) &&
    isBotAsleep(
      active!,
      activeSnapshot?.computer?.botId === active!.id ? activeSnapshot.computer.state : undefined,
    );
  return (
    <div
      data-testid="chat-header"
      className="pointer-events-none absolute inset-x-0 top-0 z-10 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3 pt-2 pb-3 md:grid-cols-[1fr_minmax(0,auto)_1fr] md:px-[22px] [&_button]:pointer-events-auto"
    >
      <div className="flex items-center gap-2">
        {macChrome ? <WindowChrome className="md:hidden" /> : null}
        <Button
          variant="floating"
          size="icon-lg"
          data-navigation-trigger=""
          aria-label="Back to chats"
          onClick={onOpenNavigation}
          className="app-no-drag md:hidden"
        >
          <ChevronLeft strokeWidth={1.75} className="size-5" />
        </Button>
        <MessagePinsMenu />
      </div>
      <div className="flex max-w-full min-w-0 items-center justify-self-center gap-1.5">
        {!inGroup && active && vpn?.overview?.supported && vpn.overview.bots[active.id] ? (
          <ComputerVpnPopover
            botId={active.id}
            botName={active.name}
            vpn={vpn}
            side="bottom"
            align="center"
            trigger={
              <Button
                variant="floating"
                size="lg"
                aria-label={`VPN settings for ${active.name}`}
                className="app-no-drag rounded-full px-1.5 max-md:hidden"
              >
                <ComputerVpnFlagChip
                  botVpn={vpn.overview.bots[active.id]}
                  overview={vpn.overview}
                  iconsOnly
                />
              </Button>
            }
          />
        ) : null}
        {quickModelSwitcherEnabled &&
        !inGroup &&
        active &&
        modelBrandKey(active.modelProvider, active.modelId) ? (
          onSwitchModel ? (
            <div className="contents max-md:hidden">
              <ModelSwitcher bot={active} onSwitch={onSwitchModel} />
            </div>
          ) : (
            <Button
              variant="floating"
              size="icon-lg"
              data-testid="header-model-chip"
              aria-label={`Model: ${active.modelId ?? ""}`}
              onClick={onTogglePanel}
              className="app-no-drag shrink-0 rounded-full p-0 max-md:hidden"
            >
              <ModelBrandIcon
                modelProvider={active.modelProvider}
                modelId={active.modelId}
                className="size-[18px]"
              />
            </Button>
          )
        ) : null}
        {asleep ? (
          <span id={asleepId} aria-hidden="true" className="sr-only">
            {ASLEEP_LABEL}
          </span>
        ) : null}
        {/* With no bot or group the chip has nothing to open, so it is left out. */}
        {inGroup || active ? (
          <Button
            variant="floating"
            data-testid="bot-settings-trigger"
            aria-expanded={panelOpen}
            aria-describedby={asleep ? asleepId : undefined}
            onClick={onTogglePanel}
            className="app-no-drag h-auto max-w-full min-w-0 gap-2 py-1 ps-1 pe-3.5"
          >
            {inGroup ? (
              <GroupAvatar
                members={activeSnapshot?.members ?? activeGroup?.members ?? []}
                size={26}
              />
            ) : active ? (
              <BotAvatar
                avatarSet={active.avatarSet}
                color={active.color}
                identity={active.id}
                size={26}
                status={active.status}
                className={asleep ? ASLEEP_AVATAR_CLASS : undefined}
              />
            ) : null}
            <span className="min-w-0">
              <span className="block truncate text-body-lg font-medium text-foreground" dir="auto">
                {inGroup
                  ? (activeGroup?.name ?? activeSnapshot?.groupName ?? t`Group`)
                  : active?.name}
              </span>
            </span>
            {asleep ? <AsleepMoon /> : null}
          </Button>
        ) : null}
      </div>
      <div className="flex items-center justify-self-end gap-2">
        {connectionBarsEnabled ? <ConnectionBars /> : null}
        <MobileHeaderMenu
          inGroup={inGroup}
          active={active}
          vpn={vpn}
          onToggleMultiview={onToggleMultiview}
          screenDocked={screenDocked}
          onToggleScreenDock={onToggleScreenDock}
          phoneCallsEnabled={phoneCallsEnabled}
          inCall={inCall}
          onCall={onCall}
          meetingsEnabled={meetingsEnabled}
          hasInvite={Boolean(referral)}
          onInvite={() => setInviteOpen(true)}
        />
        <div className="flex items-center gap-2 max-md:hidden">
          {onToggleMultiview ? (
            <IconTooltip label={t`Multiview`}>
              <Button
                variant="floating"
                size="icon-lg"
                data-testid="multiview-toggle"
                aria-label={t`Multiview`}
                aria-pressed={multiviewOpen}
                onClick={onToggleMultiview}
                className="app-no-drag"
              >
                <LayoutGrid strokeWidth={1.75} className="size-4.5" />
              </Button>
            </IconTooltip>
          ) : null}
          {onToggleScreenDock && !inGroup && active ? (
            <IconTooltip label={screenDocked ? t`Hide screen` : t`Show screen`}>
              <Button
                variant="floating"
                size="icon-lg"
                data-testid="screen-dock-toggle"
                aria-label={screenDocked ? t`Hide screen` : t`Show screen`}
                aria-pressed={screenDocked}
                onClick={onToggleScreenDock}
                className={`app-no-drag ${screenDocked ? "text-success ring-1 ring-success/60" : ""}`}
              >
                <Monitor strokeWidth={1.75} className="size-4.5" />
              </Button>
            </IconTooltip>
          ) : null}
          {phoneCallsEnabled && !inGroup && active ? (
            <IconTooltip label={inCall ? t`Open call` : t`Call`}>
              <Button
                variant="floating"
                size="icon-lg"
                data-testid="call-button"
                aria-label={inCall ? t`Open call` : t`Call`}
                onClick={() => onCall(active)}
                data-active={inCall ? "" : undefined}
                data-voice-ready={voiceReady ? "" : undefined}
                className="app-no-drag"
              >
                <Phone strokeWidth={1.75} className="size-4.5" />
              </Button>
            </IconTooltip>
          ) : null}
          {meetingsEnabled && !inGroup && active ? (
            <MeetingsControl key={active.id} botId={active.id} />
          ) : null}
          {referral && !inGroup && active ? (
            <IconTooltip label={t`Invite a friend`}>
              <Button
                variant="floating"
                size="icon-lg"
                aria-label={t`Invite a friend`}
                onClick={() => setInviteOpen(true)}
                className="app-no-drag"
              >
                <Gift strokeWidth={1.75} className="size-4.5" />
              </Button>
            </IconTooltip>
          ) : null}
        </div>
      </div>
      {referral ? (
        <InviteDialog referral={referral} open={inviteOpen} onOpenChange={setInviteOpen} />
      ) : null}
    </div>
  );
}

function MeetingsControl({ botId, row = false }: { botId: string; row?: boolean }) {
  const { t } = useLingui();
  const { botId: routeBotId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const returningToCalendar =
    routeBotId === botId && searchParams.get(MEETING_CALENDAR_RETURN_PARAM) === "1";
  const [view, setView] = useState<"closed" | "meetings" | "calendar">(
    returningToCalendar ? "calendar" : "closed",
  );
  useEffect(() => {
    if (!returningToCalendar) return;
    const next = new URLSearchParams(searchParams);
    next.delete(MEETING_CALENDAR_RETURN_PARAM);
    setSearchParams(next, { replace: true });
  }, [returningToCalendar, searchParams, setSearchParams]);
  return (
    <>
      {row ? (
        <button
          type="button"
          onClick={() => setView("meetings")}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start text-body text-foreground hover:bg-accent"
        >
          <Video strokeWidth={1.75} className="size-5" />
          Meetings
        </button>
      ) : (
        <IconTooltip label={t`Meetings`}>
          <Button
            variant="floating"
            size="icon-lg"
            aria-label={t`Meetings`}
            onClick={() => setView("meetings")}
            className="app-no-drag"
          >
            <Video strokeWidth={1.75} className="size-4.5" />
          </Button>
        </IconTooltip>
      )}
      {view !== "closed" ? (
        <Suspense>
          <MeetingsDialog
            botId={botId}
            showCalendar={view === "calendar"}
            onClose={() => setView("closed")}
          />
        </Suspense>
      ) : null}
    </>
  );
}

/** On a phone the header keeps the back arrow, the name and one ... button; the rest lives here. */
function MobileHeaderMenu({
  inGroup,
  active,
  vpn,
  onToggleMultiview,
  screenDocked,
  onToggleScreenDock,
  phoneCallsEnabled,
  inCall,
  onCall,
  meetingsEnabled,
  hasInvite,
  onInvite,
}: {
  inGroup: boolean;
  active: Bot | undefined;
  vpn?: ComputerVpnController;
  onToggleMultiview?: () => void;
  screenDocked: boolean;
  onToggleScreenDock?: () => void;
  phoneCallsEnabled: boolean;
  inCall: boolean;
  onCall: (bot: Bot) => void;
  meetingsEnabled?: boolean;
  hasInvite: boolean;
  onInvite: () => void;
}) {
  const [open, setOpen] = useState(false);
  const row =
    "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start text-body text-foreground hover:bg-accent";
  const run = (fn?: () => void) => () => {
    setOpen(false);
    fn?.();
  };
  const overview = vpn?.overview;
  const vpnBot = !inGroup && active && overview?.supported ? overview.bots[active.id] : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="floating" size="icon-lg" className="app-no-drag md:hidden" />}
        data-testid="header-more"
        aria-label="More"
      >
        <Ellipsis strokeWidth={1.75} className="size-5" />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        data-testid="header-more-panel"
        className="app-no-drag w-[min(260px,calc(100vw-24px))] gap-0 p-1.5"
      >
        {vpnBot && active && vpn && overview ? (
          <ComputerVpnPopover
            botId={active.id}
            botName={active.name}
            vpn={vpn}
            side="left"
            align="start"
            trigger={
              <button type="button" className={row}>
                <ComputerVpnFlagChip botVpn={vpnBot} overview={overview} iconsOnly />
                VPN
              </button>
            }
          />
        ) : null}
        {onToggleMultiview ? (
          <button type="button" className={row} onClick={run(onToggleMultiview)}>
            <LayoutGrid strokeWidth={1.75} className="size-5" />
            Multiview
          </button>
        ) : null}
        {onToggleScreenDock && !inGroup && active ? (
          <button type="button" className={row} onClick={run(onToggleScreenDock)}>
            <Monitor strokeWidth={1.75} className="size-5" />
            {screenDocked ? "Hide screen" : "Show screen"}
          </button>
        ) : null}
        {phoneCallsEnabled && !inGroup && active ? (
          <button type="button" className={row} onClick={run(() => onCall(active))}>
            <Phone strokeWidth={1.75} className="size-5" />
            {inCall ? "Open call" : "Call"}
          </button>
        ) : null}
        {meetingsEnabled && !inGroup && active ? (
          <MeetingsControl key={active.id} botId={active.id} row />
        ) : null}
        {hasInvite && !inGroup && active ? (
          <button type="button" className={row} onClick={run(onInvite)}>
            <Gift strokeWidth={1.75} className="size-5" />
            Invite a friend
          </button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
