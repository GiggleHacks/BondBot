import { i18n } from "@lingui/core";
import { plural, t } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, BotSection, Group, Me, Space, ThreadSnapshot } from "@rakazo/contracts";
import type { RosterDropAction, RosterDropTarget } from "@rakazo/core/bot-sections";
import {
  BotAvatar,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  GroupAvatar,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@rakazo/ui-web";
import {
  ChevronDown,
  CircleAlert,
  Globe,
  Lock,
  Pencil,
  Settings,
  Trash2,
  Users,
} from "lucide-react";
import type { CSSProperties } from "react";
import { useCallback, useRef, useState } from "react";
import { AsleepMoon } from "../../../components/computers/AsleepMoon";
import { IconTooltip } from "../../../components/IconTooltip";
import { ModelBrandIcon } from "../../../components/ModelBrandIcon";
import {
  compactRosterStatusLabel,
  rosterHasUndismissedRunError,
  rosterWorkStatusLabel,
} from "../../../lib/chat/roster-status";
import { useExternalFileDrag } from "../../../lib/composer/use-external-file-drag";
import { ASLEEP_AVATAR_CLASS, ASLEEP_LABEL, isBotAsleep } from "../../../lib/computers/bot-asleep";
import { bondbotFeatures } from "../../../lib/preferences/bondbot-features";
import type { BotsSidebarDensity } from "../../../lib/preferences/bots-sidebar-density-pref";
import type { ChatMenuState } from "../chat/chat-context-menu";
import { ChatMenu } from "../chat/chat-context-menu";
import { useRedrawAtMidnight } from "../chat/use-redraw-at-midnight";
import type { DirectFileTarget } from "../composer/use-composer-actions";
import { ComputerVpnFlagChip, ComputerVpnPopover } from "../computer-vpn-control";
import type { ComputerVpnController } from "../use-computer-vpn";
import { isBotVpnBroken } from "../use-computer-vpn";
import type { RosterDropAction, RosterDropTarget } from "./roster-drop";
import type { sidebarGroupsForSpaces } from "./space-sidebar";
import { StopAllButton } from "./stop-all-button";
import { UnreadBadge } from "./unread-badge";
import type { BulkBotSelection } from "./use-bulk-bot-selection";

export function SidebarRoster({
  sidebarGroups,
  collapsedSidebarSections,
  bootstrapMe,
  botSections,
  spaces,
  rosterDropKey,
  setRosterDropKey,
  rosterDropAction,
  applyRosterDrop,
  openSpaceChat,
  openSpaceSettings,
  setRenameSectionTarget,
  setDeleteSectionTarget,
  toggleSidebarSection,
  inGroup,
  active,
  selectedBotIds,
  activeGroup,
  botsSidebarDensity,
  dismissedRunErrorIds,
  displayedRunError,
  draggedBotId,
  setDraggedBotId,
  chatMenu,
  reorderRosterBot,
  activeSnapshot,
  vpn,
  bulk,
  enteringBots,
  onDropFilesOnChat,
  mini = false,
}: {
  sidebarGroups: ReturnType<
    typeof sidebarGroupsForSpaces<Space["bots"][number], Space["groups"][number]>
  >;
  collapsedSidebarSections: ReadonlySet<string>;
  bootstrapMe: Pick<Me, "spaceId"> | null | undefined;
  botSections: BotSection[];
  spaces: Space[];
  rosterDropKey: string | null;
  setRosterDropKey: (key: string | null) => void;
  rosterDropAction: (target: RosterDropTarget, sameList: boolean) => RosterDropAction | null;
  applyRosterDrop: (target: RosterDropTarget, sameList: boolean, botIds: string[]) => void;
  openSpaceChat: (spaceId: string, path: string) => void;
  openSpaceSettings: (spaceId: string) => void;
  setRenameSectionTarget: (target: { section: BotSection; spaceId: string }) => void;
  setDeleteSectionTarget: (target: { section: BotSection; spaceId: string }) => void;
  toggleSidebarSection: (key: string) => void;
  inGroup: boolean;
  active: Pick<Bot, "id"> | undefined;
  /** Bots shown as selected: the open Multiview tiles, or the chat's bot alone. */
  selectedBotIds: ReadonlySet<string>;
  activeGroup: Pick<Group, "id"> | undefined;
  botsSidebarDensity: BotsSidebarDensity;
  dismissedRunErrorIds: ReadonlySet<string>;
  displayedRunError: string | null;
  draggedBotId: string | null;
  setDraggedBotId: (id: string | null) => void;
  chatMenu: ChatMenuState;
  reorderRosterBot: (sourceId: string, targetId: string, groupBotIds: string[]) => void;
  activeSnapshot: ThreadSnapshot | null;
  vpn?: ComputerVpnController;
  bulk?: BulkBotSelection;
  /** Newly created bot ids mapped to their stagger index for the pixelate-in entrance. */
  enteringBots?: ReadonlyMap<string, number>;
  onDropFilesOnChat?: (target: DirectFileTarget, files: FileList) => void;
  mini?: boolean;
}) {
  useRedrawAtMidnight();
  const [fileDropKey, setFileDropKey] = useState<string | null>(null);
  const fileDropKeyRef = useRef<string | null>(null);
  const updateFileDropKey = useCallback((next: string | null) => {
    if (fileDropKeyRef.current === next) return;
    fileDropKeyRef.current = next;
    setFileDropKey(next);
  }, []);
  const { isExternalFileDrag } = useExternalFileDrag(() => updateFileDropKey(null));
  const isExternalFileDropEvent = (dataTransfer: DataTransfer | null) =>
    Boolean(onDropFilesOnChat) && !draggedBotId && isExternalFileDrag(dataTransfer);
  // On a phone the list rows are bigger, like a messaging app's.
  const isPhone = typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
  const { t } = useLingui();
  return (
    <>
      {sidebarGroups.map((group, groupIndex) => {
        const collapsed = Boolean(group.title) && collapsedSidebarSections.has(group.key);
        const groupBotIds = group.bots.flatMap((item) =>
          item.kind === "bot" ? [item.chat.id] : [],
        );
        const settingsLabel = group.canOpenSpaceSettings
          ? t`Settings for ${group.spaceName}`
          : null;
        const chatCount = collapsed ? group.bots.length : 0;
        const tiles = group.tiles && !mini;
        const headerDropTarget: RosterDropTarget | null =
          group.spaceId === bootstrapMe?.spaceId &&
          !group.emptySpaceId &&
          (group.sectionId || group.key.endsWith("unassigned"))
            ? { kind: "section", sectionId: group.sectionId }
            : null;
        const headerDropKey = `header:${group.key}`;
        const section = group.sectionId
          ? (group.spaceId === bootstrapMe?.spaceId
              ? botSections
              : (spaces.find((space) => space.id === group.spaceId)?.botSections ?? [])
            ).find((item) => item.id === group.sectionId)
          : undefined;
        return (
          <Collapsible
            key={group.key}
            open={mini || !collapsed}
            onOpenChange={() => {
              if (!mini) toggleSidebarSection(group.key);
            }}
            data-sidebar-group={group.key}
            className={`flex flex-col gap-0.5 ${mini && groupIndex > 0 ? "mt-2 border-t border-sidebar-border pt-2" : ""}`}
          >
            {!mini && group.title ? (
              // biome-ignore lint/a11y/useSemanticElements: groups sidebar controls, not form fields; Move to remains the keyboard alternative.
              <div
                role="group"
                data-roster-drop={rosterDropKey === headerDropKey ? "true" : undefined}
                className={`group/header mt-2 grid rounded-lg ${rosterDropKey === headerDropKey ? "bg-sidebar-accent" : ""}`}
                onDragOver={(event) => {
                  if (!headerDropTarget || !rosterDropAction(headerDropTarget, false)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  if (rosterDropKey !== headerDropKey) setRosterDropKey(headerDropKey);
                }}
                onDragLeave={() => {
                  if (rosterDropKey === headerDropKey) setRosterDropKey(null);
                }}
                onDrop={(event) => {
                  if (!headerDropTarget) return;
                  event.preventDefault();
                  applyRosterDrop(headerDropTarget, false, groupBotIds);
                }}
              >
                <ContextMenu disabled={!section}>
                  <ContextMenuTrigger
                    render={group.emptySpaceId ? <button type="button" /> : <CollapsibleTrigger />}
                    className="col-start-1 row-start-1 flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-start text-body-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                    onClick={() => {
                      if (group.emptySpaceId) {
                        openSpaceChat(group.emptySpaceId, "/onboarding");
                      }
                    }}
                    onContextMenu={section ? (event) => event.currentTarget.focus() : undefined}
                    aria-description={
                      chatCount > 0
                        ? t`${plural(chatCount, { one: "# chat", other: "# chats" })}`
                        : undefined
                    }
                    aria-label={
                      (group.emptySpaceId
                        ? t`Open ${headerName(group)}`
                        : collapsed
                          ? t`Expand ${headerName(group)}`
                          : t`Collapse ${headerName(group)}`) +
                      // The button's own name is what is read, so the globe's meaning joins it.
                      (group.hasGuests ? `, ${t`Shared with guests`}` : "")
                    }
                  >
                    <span
                      className={`flex min-w-0 items-center gap-1.5 truncate ${settingsLabel ? "pe-7" : ""}`}
                    >
                      {/* People from outside the organization are marked even in a lone Space. */}
                      {group.hasGuests ? (
                        <Globe size={11} strokeWidth={2} aria-hidden="true" />
                      ) : group.showLock ? (
                        group.shared ? (
                          <Users size={11} strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <Lock size={11} strokeWidth={2} aria-hidden="true" />
                        )
                      ) : null}
                      <span className="truncate">{group.title}</span>
                      {group.subtitle ? (
                        <span className="ms-0.5 truncate text-muted-foreground">
                          {group.subtitle}
                        </span>
                      ) : null}
                    </span>
                    {group.emptySpaceId ? null : (
                      <span aria-hidden="true" className="grid shrink-0 place-items-center">
                        {chatCount > 0 ? (
                          <span className="col-start-1 row-start-1 hidden tabular-nums group-hover/header:invisible group-has-focus-visible/header:invisible [@media(hover:hover)_and_(pointer:fine)]:block">
                            {chatCount}
                          </span>
                        ) : null}
                        <ChevronDown
                          size={14}
                          strokeWidth={1.8}
                          className={`col-start-1 row-start-1 group-hover/header:visible group-has-focus-visible/header:visible motion-safe:transition-transform [@media(hover:hover)_and_(pointer:fine)]:invisible ${collapsed ? "-rotate-90 rtl:rotate-90" : ""}`}
                        />
                      </span>
                    )}
                  </ContextMenuTrigger>
                  {section ? (
                    <ContextMenuContent
                      aria-label={t`Actions for ${section.name}`}
                      className="w-[220px]"
                    >
                      <ContextMenuItem
                        onClick={() => setRenameSectionTarget({ section, spaceId: group.spaceId })}
                      >
                        <Pencil />
                        {t`Rename section`}
                      </ContextMenuItem>
                      <ContextMenuItem
                        variant="destructive"
                        onClick={() => setDeleteSectionTarget({ section, spaceId: group.spaceId })}
                      >
                        <Trash2 />
                        {t`Delete section`}
                      </ContextMenuItem>
                    </ContextMenuContent>
                  ) : null}
                </ContextMenu>
                {settingsLabel ? (
                  <IconTooltip label={settingsLabel}>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className={`col-start-1 row-start-1 self-center justify-self-end text-muted-foreground group-hover/header:pointer-events-auto group-hover/header:opacity-100 group-has-focus-visible/header:pointer-events-auto group-has-focus-visible/header:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:opacity-0 ${group.emptySpaceId ? "me-1" : "me-7"}`}
                      aria-label={settingsLabel}
                      onClick={() => openSpaceSettings(group.spaceId)}
                    >
                      <Settings className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                    </Button>
                  </IconTooltip>
                ) : null}
              </div>
            ) : null}
            <CollapsibleContent
              className={
                tiles ? "grid grid-cols-3 gap-x-1 gap-y-2 pt-1 pb-2" : "flex flex-col gap-0.5"
              }
            >
              {group.bots.map((item) => {
                const selected =
                  (item.kind === "bot" && !inGroup && selectedBotIds.has(item.chat.id)) ||
                  (item.kind === "group" && inGroup && activeGroup?.id === item.chat.id);
                const bulkSelected =
                  item.kind === "bot" && Boolean(bulk?.selectedIds.has(item.chat.id));
                const compact = botsSidebarDensity === "compact";
                const workStatusLabel =
                  item.kind === "bot" ? rosterWorkStatusLabel(item.chat.status) : null;
                const rowError =
                  item.kind === "bot" &&
                  (rosterHasUndismissedRunError(item.chat.runErrorId, dismissedRunErrorIds) ||
                    (active?.id === item.chat.id && Boolean(displayedRunError)));
                const botVpn =
                  item.kind === "bot" && vpn?.overview?.supported
                    ? vpn.overview.bots[item.chat.id]
                    : undefined;
                const vpnBroken = isBotVpnBroken(botVpn);
                const hasVpn = Boolean(botVpn);
                const compactStatusLabel =
                  (compact || mini || tiles) && item.kind === "bot"
                    ? rowError
                      ? t`Error`
                      : vpnBroken
                        ? botVpn?.state === "blocked"
                          ? "VPN blocked"
                          : "VPN dropped"
                        : compactRosterStatusLabel(item.chat.status)
                    : null;
                const previewLine =
                  workStatusLabel ??
                  (item.kind === "bot"
                    ? item.chat.preview || (item.chat.status !== "idle" ? item.chat.status : "")
                    : item.chat.preview ||
                      item.chat.members.map((member) => member.name).join(", "));
                const rosterLine = compact ? compactStatusLabel : previewLine;
                const rowDropTarget: RosterDropTarget | null =
                  item.chat.spaceId !== bootstrapMe?.spaceId
                    ? null
                    : item.kind === "bot"
                      ? { kind: "bot", chat: item.chat }
                      : {
                          kind: "group",
                          chat: {
                            id: item.chat.id,
                            memberIds: item.chat.members.map((member) => member.botId),
                          },
                        };
                const rowSameList =
                  Boolean(draggedBotId) && groupBotIds.includes(draggedBotId ?? "");
                const rowDropKey = `row:${item.kind}:${item.chat.id}`;
                const groupMembers =
                  item.kind === "group" && item.chat.id === activeSnapshot?.groupId
                    ? (activeSnapshot.members ?? item.chat.members)
                    : item.kind === "group"
                      ? item.chat.members
                      : [];
                const asleep = item.kind === "bot" && isBotAsleep(item.chat);
                const asleepId = `roster-asleep-${item.kind}-${item.chat.id}`;
                const avatarSize = tiles ? 56 : mini ? 40 : compact ? 28 : isPhone ? 48 : 38;
                const avatar =
                  item.kind === "bot" ? (
                    <BotAvatar
                      avatarSet={item.chat.avatarSet}
                      color={item.chat.color}
                      identity={item.chat.id}
                      size={avatarSize}
                      status={item.chat.status}
                      className={asleep ? ASLEEP_AVATAR_CLASS : undefined}
                    />
                  ) : (
                    <GroupAvatar members={groupMembers} size={avatarSize} />
                  );
                const chatTrigger = (
                  <ContextMenuTrigger
                    render={<button type="button" />}
                    draggable={item.kind === "bot" && !bulkSelected}
                    data-roster-bot-id={item.kind === "bot" ? item.chat.id : undefined}
                    data-roster-group-row={item.kind === "group" ? item.chat.id : undefined}
                    data-roster-bulk-selected={bulkSelected ? "true" : undefined}
                    data-roster-unread={item.chat.unread ? "true" : undefined}
                    data-roster-error={rowError && (compact || mini || tiles) ? "true" : undefined}
                    aria-current={selected ? "page" : undefined}
                    aria-label={mini ? item.chat.name : undefined}
                    aria-describedby={
                      [
                        (mini || tiles) && item.chat.unread
                          ? `roster-unread-${item.kind}-${item.chat.id}`
                          : null,
                        (mini || tiles) && compactStatusLabel
                          ? `roster-status-${item.kind}-${item.chat.id}`
                          : null,
                        asleep ? asleepId : null,
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                    aria-keyshortcuts={
                      item.kind === "bot" ? "Alt+ArrowUp Alt+ArrowDown" : undefined
                    }
                    onDragStart={(event) => {
                      if (item.kind !== "bot") return;
                      setDraggedBotId(item.chat.id);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", item.chat.id);
                    }}
                    onDragEnter={(event) => {
                      if (!isExternalFileDropEvent(event.dataTransfer)) return;
                      event.preventDefault();
                      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
                      updateFileDropKey(rowDropKey);
                    }}
                    onDragOver={(event) => {
                      if (isExternalFileDropEvent(event.dataTransfer)) {
                        event.preventDefault();
                        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
                        updateFileDropKey(rowDropKey);
                        return;
                      }
                      if (!rowDropTarget || !rosterDropAction(rowDropTarget, rowSameList)) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      if (rosterDropKey !== rowDropKey) setRosterDropKey(rowDropKey);
                    }}
                    onDragLeave={(event) => {
                      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                      if (fileDropKeyRef.current === rowDropKey) updateFileDropKey(null);
                      if (rosterDropKey === rowDropKey) setRosterDropKey(null);
                    }}
                    onDrop={(event) => {
                      if (isExternalFileDropEvent(event.dataTransfer)) {
                        event.preventDefault();
                        updateFileDropKey(null);
                        setRosterDropKey(null);
                        if (event.dataTransfer && event.dataTransfer.files.length > 0) {
                          onDropFilesOnChat?.(
                            {
                              kind: item.kind,
                              id: item.chat.id,
                              spaceId: item.chat.spaceId,
                              name: item.chat.name,
                              notifyOnFinish: item.kind === "bot" ? item.chat.notifyOnFinish : true,
                            },
                            event.dataTransfer.files,
                          );
                        }
                        return;
                      }
                      if (!rowDropTarget) return;
                      event.preventDefault();
                      applyRosterDrop(rowDropTarget, rowSameList, groupBotIds);
                    }}
                    onDragEnd={() => {
                      setDraggedBotId(null);
                      setRosterDropKey(null);
                      updateFileDropKey(null);
                    }}
                    data-roster-drop={rosterDropKey === rowDropKey ? "true" : undefined}
                    data-file-drop={fileDropKey === rowDropKey ? "true" : undefined}
                    onKeyDown={(event) => {
                      if (
                        item.kind !== "bot" ||
                        !event.altKey ||
                        (event.key !== "ArrowUp" && event.key !== "ArrowDown")
                      )
                        return;
                      const siblings = groupBotIds;
                      const index = siblings.indexOf(item.chat.id);
                      const target = siblings[index + (event.key === "ArrowUp" ? -1 : 1)];
                      if (!target) return;
                      event.preventDefault();
                      reorderRosterBot(item.chat.id, target, groupBotIds);
                    }}
                    onClick={(event) => {
                      if (
                        item.kind === "bot" &&
                        bulk?.handleBotClick(item.chat.id, event, active?.id)
                      ) {
                        return;
                      }
                      if (bulk?.consumeSuppressedClick()) return;
                      openSpaceChat(
                        item.chat.spaceId,
                        item.kind === "bot" ? `/app/${item.chat.id}` : `/app/g/${item.chat.id}`,
                      );
                    }}
                    // Focus the row so closing the menu returns focus here.
                    onContextMenu={(event) => {
                      if (item.kind === "bot") bulk?.handleBotContextMenu(item.chat.id);
                      event.currentTarget.focus();
                    }}
                    className={`relative flex items-center ${
                      tiles
                        ? "w-full min-w-0 flex-col gap-1.5 rounded-xl px-1 py-2"
                        : mini
                          ? "mx-auto size-12 justify-center rounded-xl"
                          : compact
                            ? `w-full min-h-11 gap-2 rounded-xl py-1.5 pe-2.5 ${hasVpn ? "ps-[40px]" : "ps-2.5"}`
                            : `w-full gap-3 rounded-xl py-[10px] pe-2.5 max-md:py-3 ${hasVpn ? "ps-[44px] max-md:ps-[50px]" : "ps-2.5"}`
                    } text-start ${
                      bulkSelected
                        ? "bg-primary/15 ring-1 ring-inset ring-primary/70"
                        : fileDropKey === rowDropKey
                          ? "bg-primary/15 ring-2 ring-inset ring-ring"
                          : selected || rosterDropKey === rowDropKey
                            ? "bg-sidebar-accent"
                            : "group-hover/row:bg-accent"
                    }`}
                  >
                    {asleep ? (
                      // Hidden from the row's name; read as its description.
                      <span id={asleepId} aria-hidden="true" className="sr-only">
                        {ASLEEP_LABEL}
                      </span>
                    ) : null}
                    {mini || tiles ? (
                      <span className="relative shrink-0">
                        {avatar}
                        {rowError ? (
                          <span
                            aria-hidden="true"
                            className="absolute -end-0.5 bottom-0 size-2 rounded-full bg-destructive ring-2 ring-sidebar"
                          />
                        ) : null}
                        {compactStatusLabel ? (
                          <span
                            className="sr-only"
                            id={`roster-status-${item.kind}-${item.chat.id}`}
                          >
                            {compactStatusLabel}
                          </span>
                        ) : null}
                        {item.chat.unread ? (
                          <>
                            <UnreadBadge
                              count={item.chat.unreadCount}
                              className="absolute -end-1 -top-0.5 ring-2 ring-sidebar"
                            />
                            <span
                              id={`roster-unread-${item.kind}-${item.chat.id}`}
                              className="sr-only"
                            >
                              <Trans> (unread)</Trans>
                            </span>
                          </>
                        ) : null}
                      </span>
                    ) : (
                      avatar
                    )}
                    {tiles ? (
                      <span
                        dir="auto"
                        className={`w-full truncate text-center text-body-sm text-foreground ${
                          item.chat.unread ? "font-semibold" : "font-medium"
                        }`}
                      >
                        {item.chat.name}
                      </span>
                    ) : null}
                    {tiles && item.woke ? (
                      <span data-roster-woke className="text-label font-medium text-foreground/75">
                        <Trans>Woke</Trans>
                      </span>
                    ) : !tiles && !mini ? (
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
                            {item.kind === "bot" ? (
                              <span className="contents max-md:hidden">
                                <ModelBrandIcon
                                  modelProvider={item.chat.modelProvider}
                                  modelId={item.chat.modelId}
                                />
                              </span>
                            ) : null}
                            <span
                              dir="auto"
                              data-roster-bot-name={item.kind === "bot" ? "" : undefined}
                              className={`max-w-full shrink-0 truncate text-body-sm text-foreground max-md:text-body-lg ${
                                item.chat.unread ? "font-semibold" : "font-medium"
                              }`}
                            >
                              {item.chat.name}
                            </span>
                            {asleep ? <AsleepMoon /> : null}
                            {item.chat.unread ? (
                              <span className="sr-only">
                                <Trans> (unread)</Trans>
                              </span>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {item.woke ? (
                              <span
                                data-roster-woke
                                className="text-label font-medium text-foreground/75"
                              >
                                <Trans>Woke</Trans>
                              </span>
                            ) : !compact ? (
                              <span
                                data-roster-time
                                className="text-label text-faint-foreground tabular-nums max-md:text-body-sm"
                              >
                                {formatRosterTime(item.chat.updatedAt)}
                              </span>
                            ) : null}
                            {item.chat.unread && compact ? (
                              <UnreadBadge count={item.chat.unreadCount} />
                            ) : null}
                          </div>
                        </div>
                        {compact ? (
                          compactStatusLabel ? (
                            <div
                              dir="auto"
                              data-roster-status={
                                rowError
                                  ? "error"
                                  : item.kind === "bot"
                                    ? item.chat.status
                                    : undefined
                              }
                              className={`mt-0.5 flex items-center gap-1 text-label ${
                                rowError
                                  ? "font-medium text-destructive"
                                  : workStatusLabel
                                    ? "font-semibold text-status-working"
                                    : "font-medium text-foreground/75"
                              }`}
                            >
                              {rowError ? <CircleAlert size={12} aria-hidden="true" /> : null}
                              <span>{compactStatusLabel}</span>
                            </div>
                          ) : null
                        ) : (
                          <div className="mt-1 flex items-center gap-2">
                            <div
                              dir="auto"
                              data-roster-preview={
                                !workStatusLabel && !vpnBroken ? "true" : undefined
                              }
                              data-roster-vpn-alert={vpnBroken ? botVpn?.state : undefined}
                              className={`min-w-0 flex-1 truncate text-label max-md:text-body-sm ${
                                vpnBroken && !workStatusLabel
                                  ? botVpn?.state === "blocked"
                                    ? "font-medium text-destructive"
                                    : "font-medium text-warning"
                                  : workStatusLabel
                                    ? "font-semibold text-status-working"
                                    : item.chat.unread
                                      ? "font-medium text-foreground/75"
                                      : "text-muted-foreground"
                              }`}
                            >
                              {vpnBroken && !workStatusLabel
                                ? botVpn?.state === "blocked"
                                  ? "VPN stopped working"
                                  : "VPN dropped"
                                : rosterLine}
                            </div>
                            {item.chat.unread ? (
                              <UnreadBadge count={item.chat.unreadCount} />
                            ) : null}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </ContextMenuTrigger>
                );
                const enterIndex =
                  item.kind === "bot" ? enteringBots?.get(item.chat.id) : undefined;
                return (
                  <div
                    key={`${item.kind}:${item.chat.id}`}
                    data-bot-entering={enterIndex !== undefined ? "true" : undefined}
                    className={`group/row relative ${enterIndex !== undefined ? "rk-bot-pixel-enter" : ""}`}
                    style={{
                      opacity: item.kind === "bot" && draggedBotId === item.chat.id ? 0.55 : 1,
                      ...(enterIndex !== undefined
                        ? ({ "--rk-enter-delay": `${enterIndex * 90}ms` } as CSSProperties)
                        : {}),
                    }}
                  >
                    {enterIndex !== undefined && item.kind === "bot" ? (
                      <BotPixelEnterSparks color={item.chat.color} />
                    ) : null}
                    <ChatMenu
                      target={{ kind: item.kind, id: item.chat.id }}
                      state={chatMenu}
                      disabled={
                        item.chat.spaceId !== bootstrapMe?.spaceId &&
                        !(
                          bulkSelected &&
                          ((bulk?.selectedIds.size ?? 0) >= 2 || Boolean(bulk?.allSelected))
                        )
                      }
                    >
                      {mini ? (
                        <Tooltip>
                          <TooltipTrigger render={chatTrigger} />
                          <TooltipContent
                            side="inline-end"
                            sideOffset={8}
                            arrow={false}
                            className="w-64 max-w-64 flex-col items-stretch gap-1 rounded-xl border border-border bg-popover px-3 py-2.5 text-popover-foreground shadow-md"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              {item.kind === "bot" ? (
                                <BotAvatar
                                  avatarSet={item.chat.avatarSet}
                                  color={item.chat.color}
                                  identity={item.chat.id}
                                  size={18}
                                  status={item.chat.status}
                                />
                              ) : (
                                <GroupAvatar members={groupMembers} size={18} />
                              )}
                              <span
                                dir="auto"
                                className="truncate text-body-sm font-medium text-foreground"
                              >
                                {item.chat.name}
                              </span>
                            </span>
                            {compactStatusLabel || previewLine ? (
                              <span
                                dir="auto"
                                className={`line-clamp-2 text-body-sm ${
                                  rowError
                                    ? "text-destructive"
                                    : workStatusLabel
                                      ? "font-medium text-status-working"
                                      : compactStatusLabel
                                        ? "font-medium text-foreground"
                                        : "text-muted-foreground"
                                }`}
                              >
                                {compactStatusLabel ?? previewLine}
                              </span>
                            ) : null}
                          </TooltipContent>
                        </Tooltip>
                      ) : (
                        chatTrigger
                      )}
                    </ChatMenu>
                    {hasVpn ? (
                      <ComputerVpnPopover
                        botId={item.chat.id}
                        botName={item.chat.name}
                        vpn={vpn!}
                        side="right"
                        align="start"
                        trigger={
                          <button
                            type="button"
                            aria-label={`VPN for ${item.chat.name}`}
                            onClick={(event) => event.stopPropagation()}
                            className={`absolute z-10 opacity-90 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              mini || tiles
                                ? "bottom-0.5 start-0.5 rounded-full bg-sidebar"
                                : "start-2 top-1/2 -translate-y-1/2 rounded-full"
                            }`}
                          >
                            <ComputerVpnFlagChip botVpn={botVpn} overview={vpn!.overview} compact />
                            {vpn!.opsec?.some(
                              (warning) =>
                                warning.kind !== "leak" && warning.botIds.includes(item.chat.id),
                            ) ? (
                              <span
                                data-testid="roster-opsec-warning"
                                title="Privacy warning: open to see it"
                                className="absolute -end-0.5 -top-0.5 size-2 rounded-[1px] bg-amber-400 ring-1 ring-sidebar"
                              />
                            ) : null}
                          </button>
                        }
                      />
                    ) : null}
                  </div>
                );
              })}
            </CollapsibleContent>
          </Collapsible>
        );
      })}
      {bondbotFeatures.stopAllButton.use() ? (
        <StopAllButton
          mini={mini}
          bots={sidebarGroups.flatMap((group) =>
            group.bots.flatMap((item) => (item.kind === "bot" ? [item.chat] : [])),
          )}
        />
      ) : null}
    </>
  );
}

/** Pixel squares that burst out while a newly created bot row materializes. */
function BotPixelEnterSparks({ color }: { color: string }) {
  const head = color.split("::")[0]?.trim() ?? "";
  const sparkColor = /^#[0-9a-fA-F]{3,8}$/.test(head) ? head : "var(--primary)";
  return (
    <span
      aria-hidden="true"
      className="rk-bot-pixel-sparks pointer-events-none absolute inset-y-0 start-2 z-20 flex items-center"
    >
      {PIXEL_SPARKS.map((spark) => (
        <span
          key={`${spark.left}:${spark.top}`}
          className="rk-bot-pixel-spark absolute size-1 rounded-none"
          style={
            {
              left: spark.left,
              top: spark.top,
              backgroundColor: sparkColor,
              "--rk-px-x": spark.x,
              "--rk-px-y": spark.y,
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}

const PIXEL_SPARKS = [
  { x: "-8px", y: "-10px", left: "4px", top: "6px" },
  { x: "10px", y: "-12px", left: "14px", top: "4px" },
  { x: "-12px", y: "4px", left: "2px", top: "14px" },
  { x: "14px", y: "8px", left: "18px", top: "18px" },
  { x: "4px", y: "12px", left: "10px", top: "22px" },
  { x: "18px", y: "-4px", left: "24px", top: "12px" },
] as const;

/** A space section header's name as one phrase, for accessible labels. */
function headerName(group: { title?: string | null; subtitle?: string }): string {
  return group.subtitle ? `${group.title}, ${group.subtitle}` : (group.title ?? "");
}

export function formatRosterTime(isoDate?: string | null, now = new Date()): string {
  if (!isoDate) return "";
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return "";
    const locale = i18n.locale || "en";
    const isToday =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    if (isToday) {
      return d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
    }
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday =
      d.getDate() === yesterday.getDate() &&
      d.getMonth() === yesterday.getMonth() &&
      d.getFullYear() === yesterday.getFullYear();
    if (isYesterday) return t`Yesterday`;
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfThatDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const dayDiff = Math.round((startOfToday - startOfThatDay) / (1000 * 60 * 60 * 24));
    if (dayDiff >= 2 && dayDiff < 7) {
      return d.toLocaleDateString(locale, { weekday: "short" });
    }
    return d.toLocaleDateString(locale, { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}
