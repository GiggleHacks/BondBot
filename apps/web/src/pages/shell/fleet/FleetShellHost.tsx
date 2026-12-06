import type { Bot } from "@rakazo/contracts";
import { useCallback, useState } from "react";
import { multiviewOpenPreference } from "../../../lib/preferences/multiview-pref";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import type { MultiviewTiles } from "../multiview/use-multiview-tiles";
import type { ComputerVpnController } from "../use-computer-vpn";
import { ApprovalsInboxDrawer, useFleetInbox } from "./ApprovalsInboxDrawer";
import { FleetStatusTicker } from "./FleetStatusTicker";
import { MissionControlModal } from "./MissionControlModal";
import { useFleetOverview } from "./use-fleet-overview";

/**
 * Coordinates Fleet Mission Control, Fleet Wall shortcut, and the Needs You Inbox
 * for the active shell without bloating Shell.tsx.
 */
export function useFleetShell({
  bots,
  vpn,
  multiview,
  openBot,
  openSpaceChat,
  openComputer,
  currentSpaceId,
}: {
  bots: readonly Bot[];
  vpn: ComputerVpnController;
  multiview: MultiviewTiles;
  openBot: (botId: string) => void;
  openSpaceChat: (spaceId: string, path: string) => void;
  openComputer: (botId?: string, takeControl?: boolean) => Promise<boolean>;
  currentSpaceId: string | undefined;
}) {
  const [missionOpen, setMissionOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);

  const fleet = useFleetOverview({ enabled: missionOpen, bots, vpn });
  const inbox = useFleetInbox({ enabled: inboxOpen });

  const openFleetWall = useCallback(() => {
    multiview.updateConfig((prev) => ({
      ...prev,
      wallGridMode: prev.wallGridMode ?? 9,
    }));
    multiviewOpenPreference.set(true);
  }, [multiview]);

  const jumpToChat = useCallback(
    (botId: string, spaceId?: string) => {
      multiviewOpenPreference.set(false);
      if (spaceId && currentSpaceId && spaceId !== currentSpaceId) {
        openSpaceChat(spaceId, `/app/${botId}`);
      } else {
        openBot(botId);
      }
    },
    [currentSpaceId, openBot, openSpaceChat],
  );

  const openInMultiview = useCallback(
    (botId: string) => {
      multiview.updateConfig((prev) => {
        const nextIds = prev.tileBotIds.includes(botId)
          ? prev.tileBotIds
          : [botId, ...prev.tileBotIds].slice(0, 4);
        return {
          ...prev,
          wallGridMode: null,
          tileBotIds: nextIds,
        };
      });
      multiviewOpenPreference.set(true);
    },
    [multiview],
  );

  const takeoverBot = useCallback(
    (botId: string, spaceId?: string) => {
      if (spaceId && currentSpaceId && spaceId !== currentSpaceId) {
        multiviewOpenPreference.set(false);
        openSpaceChat(spaceId, `/app/${botId}`);
        return;
      }
      void openComputer(botId, true);
    },
    [currentSpaceId, openComputer, openSpaceChat],
  );

  const ticker = (
    <FleetStatusTicker
      overview={fleet.overview}
      inboxCount={inbox.items.length}
      onOpenMissionControl={() => setMissionOpen(true)}
      onOpenFleetWall={openFleetWall}
      onOpenInbox={() => setInboxOpen(true)}
    />
  );

  return {
    ticker,
    missionOpen,
    setMissionOpen,
    inboxOpen,
    setInboxOpen,
    fleet,
    inbox,
    jumpToChat,
    openInMultiview,
    takeoverBot,
  };
}

export function FleetOverlays({
  fleetShell,
  bots,
  rpc,
}: {
  fleetShell: ReturnType<typeof useFleetShell>;
  bots: readonly Bot[];
  rpc: ReturnType<typeof createSpaceRpc>;
}) {
  return (
    <>
      <MissionControlModal
        open={fleetShell.missionOpen}
        onOpenChange={fleetShell.setMissionOpen}
        overview={fleetShell.fleet.overview}
        loading={fleetShell.fleet.loading}
        bots={bots}
        rpc={rpc}
        onRefresh={fleetShell.fleet.refresh}
        onJumpToChat={fleetShell.jumpToChat}
        onOpenInMultiview={fleetShell.openInMultiview}
      />
      <ApprovalsInboxDrawer
        open={fleetShell.inboxOpen}
        onOpenChange={fleetShell.setInboxOpen}
        items={fleetShell.inbox.items}
        loading={fleetShell.inbox.loading}
        onRefresh={fleetShell.inbox.refresh}
        onItemsResolved={(resolvedIds) => {
          const resolved = new Set(resolvedIds);
          fleetShell.inbox.setItems((prev) => prev.filter((item) => !resolved.has(item.id)));
        }}
        onTakeoverBot={fleetShell.takeoverBot}
      />
    </>
  );
}
