import type { BotSection } from "@rakazo/contracts";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@rakazo/ui-web";
import { Archive, Bell, BellDot, Cpu, Folder, Pin, Send, Trash2 } from "lucide-react";
import type { BulkBotTarget } from "./bulk-bot-actions";

/** Right-click context menu for 2+ selected bots in the sidebar roster. */
export function BulkBotContextMenu({
  bots,
  sections,
  activeSpaceId,
  onClose: _onClose,
  onChangeModel,
  onSendPrompt,
  onMoveToSection,
  onTogglePinned,
  onToggleUnread,
  onArchive,
  onDelete,
}: {
  bots: readonly BulkBotTarget[];
  sections: readonly BotSection[];
  activeSpaceId?: string;
  onClose: () => void;
  onChangeModel: () => void;
  onSendPrompt: () => void;
  onMoveToSection: (sectionId: string | null) => void;
  onTogglePinned: (pinned: boolean) => void;
  onToggleUnread: (unread: boolean) => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const count = bots.length;
  const anyUnpinned = bots.some((bot) => !bot.pinned);
  const anyRead = bots.some((bot) => !bot.unread);
  const allActiveSpace =
    Boolean(activeSpaceId) && bots.every((bot) => bot.spaceId === activeSpaceId);

  return (
    <ContextMenuContent
      aria-label={`Bulk actions for ${count} bots`}
      data-testid="bulk-bot-context-menu"
      className="max-h-[min(440px,calc(100vh-16px))] w-[264px] overflow-y-auto"
    >
      <div className="px-2 py-1 text-label font-medium text-muted-foreground">
        {`${count} ${count === 1 ? "bot" : "bots"} selected`}
      </div>
      <ContextMenuSeparator />
      <ContextMenuItem data-testid="bulk-menu-change-model" onClick={onChangeModel}>
        <Cpu />
        Change Model…
      </ContextMenuItem>
      <ContextMenuItem data-testid="bulk-menu-send-prompt" onClick={onSendPrompt}>
        <Send />
        Send Prompt…
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onClick={() => onTogglePinned(anyUnpinned)}>
        <Pin />
        {anyUnpinned ? "Pin all" : "Unpin all"}
      </ContextMenuItem>
      {allActiveSpace ? (
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <Folder />
            Move to
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="max-h-[min(420px,calc(100vh-16px))] min-w-[180px] overflow-y-auto">
            {sections.map((section) => (
              <ContextMenuItem key={section.id} onClick={() => onMoveToSection(section.id)}>
                <Folder />
                <span dir="auto">{section.name}</span>
              </ContextMenuItem>
            ))}
            <ContextMenuItem onClick={() => onMoveToSection(null)}>
              <Folder />
              Unassigned
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>
      ) : null}
      <ContextMenuItem onClick={() => onToggleUnread(anyRead)}>
        {anyRead ? <Bell /> : <BellDot />}
        {anyRead ? "Mark as Unread" : "Mark as Read"}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem data-testid="bulk-menu-archive" onClick={onArchive}>
        <Archive />
        Archive…
      </ContextMenuItem>
      <ContextMenuItem variant="destructive" data-testid="bulk-menu-delete" onClick={onDelete}>
        <Trash2 />
        Delete…
      </ContextMenuItem>
    </ContextMenuContent>
  );
}
