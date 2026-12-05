import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type MarqueeRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type BulkBotSelection = {
  selectedIds: ReadonlySet<string>;
  selectMode: boolean;
  marqueeRect: MarqueeRect | null;
  toggleSelectMode: () => void;
  selectAll: () => void;
  clearSelection: () => void;
  /** Returns true when the click was consumed as a selection action (skip opening chat). */
  handleBotClick: (
    botId: string,
    event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
    activeBotId?: string,
  ) => boolean;
  /** Adjusts selection when right-clicking a bot row so unselected rows revert to single-bot menu. */
  handleBotContextMenu: (botId: string) => void;
  /** Starts a marquee selection drag when appropriate for the target and current mode. */
  handleContainerPointerDown: (
    event: React.PointerEvent<HTMLDivElement>,
    container: HTMLDivElement | null,
  ) => void;
  consumeSuppressedClick: () => boolean;
};

function rectsIntersect(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * Windows Explorer-style multi-bot selection for the sidebar roster:
 * Ctrl/Cmd+click toggles, Shift+click ranges, empty-space drag (or any drag in Select mode)
 * draws a marquee selection box, Ctrl/Cmd+A selects all, and Escape clears.
 */
export function useBulkBotSelection({
  orderedBotIds,
  allBotIds,
  active = true,
  scrollContainerRef,
}: {
  orderedBotIds: readonly string[];
  allBotIds: ReadonlySet<string>;
  active?: boolean;
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
}): BulkBotSelection {
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const anchorIdRef = useRef<string | null>(null);
  const suppressNextClickRef = useRef(false);
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  const orderedRef = useRef(orderedBotIds);
  orderedRef.current = orderedBotIds;
  const selectModeRef = useRef(selectMode);
  selectModeRef.current = selectMode;

  // Prune archived/deleted bots from the selection.
  useEffect(() => {
    setSelectedIds((current) => {
      if (current.size === 0) return current;
      let changed = false;
      const next = new Set<string>();
      for (const id of current) {
        if (allBotIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : current;
    });
  }, [allBotIds]);

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setSelectMode(false);
    setMarqueeRect(null);
    anchorIdRef.current = null;
  }, []);

  const selectAll = useCallback(() => {
    setSelectMode(true);
    setSelectedIds(new Set(orderedRef.current));
    anchorIdRef.current = orderedRef.current[0] ?? null;
  }, []);

  const toggleSelectMode = useCallback(() => {
    setSelectMode((current) => {
      const next = !current;
      if (!next) {
        setSelectedIds(new Set());
        setMarqueeRect(null);
        anchorIdRef.current = null;
      }
      return next;
    });
  }, []);

  const handleBotClick = useCallback(
    (
      botId: string,
      event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
      activeBotId?: string,
    ): boolean => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        return true;
      }
      const ctrl = event.ctrlKey || event.metaKey;
      const shift = event.shiftKey;
      const order = orderedRef.current;

      if (shift) {
        const anchor =
          anchorIdRef.current && order.includes(anchorIdRef.current)
            ? anchorIdRef.current
            : activeBotId && order.includes(activeBotId)
              ? activeBotId
              : botId;
        const start = order.indexOf(anchor);
        const end = order.indexOf(botId);
        if (start !== -1 && end !== -1) {
          const lo = Math.min(start, end);
          const hi = Math.max(start, end);
          const range = order.slice(lo, hi + 1);
          setSelectedIds((current) => {
            const next = ctrl ? new Set(current) : new Set<string>();
            for (const id of range) next.add(id);
            return next;
          });
        } else {
          setSelectedIds(new Set([botId]));
        }
        anchorIdRef.current = anchor;
        return true;
      }

      if (ctrl) {
        let nowSelected = false;
        setSelectedIds((current) => {
          const next = new Set(current);
          if (
            next.size === 0 &&
            !selectModeRef.current &&
            activeBotId &&
            activeBotId !== botId &&
            order.includes(activeBotId)
          ) {
            next.add(activeBotId);
          }
          if (next.has(botId)) next.delete(botId);
          else {
            next.add(botId);
            nowSelected = true;
          }
          return next;
        });
        if (nowSelected || !anchorIdRef.current) anchorIdRef.current = botId;
        return true;
      }

      if (selectModeRef.current) {
        setSelectedIds((current) => {
          const next = new Set(current);
          if (next.has(botId)) next.delete(botId);
          else next.add(botId);
          return next;
        });
        anchorIdRef.current = botId;
        return true;
      }

      if (selectedIdsRef.current.size > 0) {
        setSelectedIds(new Set());
      }
      anchorIdRef.current = botId;
      return false;
    },
    [],
  );

  const handleBotContextMenu = useCallback((botId: string) => {
    if (!selectedIdsRef.current.has(botId)) {
      if (selectedIdsRef.current.size > 0) {
        setSelectedIds(new Set());
      }
      anchorIdRef.current = botId;
    }
  }, []);

  const consumeSuppressedClick = useCallback(() => {
    if (!suppressNextClickRef.current) return false;
    suppressNextClickRef.current = false;
    return true;
  }, []);

  const handleContainerPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>, container: HTMLDivElement | null) => {
      if (!active || !container || event.button !== 0) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      // Never hijack clicks inside interactive controls unless Select mode wants marquee on rows.
      if (
        target.closest("input, textarea, select, [role='menuitem'], [data-slot='popover-content']")
      ) {
        return;
      }
      const onBotRow = Boolean(target.closest("[data-roster-bot-id]"));
      const onGroupRow = Boolean(target.closest("[data-roster-group-row]"));
      const onButton = Boolean(target.closest("button, a"));
      if (!selectModeRef.current && (onBotRow || onGroupRow || onButton)) {
        return;
      }
      if (selectModeRef.current && onButton && !onBotRow) {
        return;
      }

      const startRect = container.getBoundingClientRect();
      const startX = event.clientX - startRect.left + container.scrollLeft;
      const startY = event.clientY - startRect.top + container.scrollTop;
      const additive = event.ctrlKey || event.metaKey;
      const rangeAdd = event.shiftKey;
      const baseline = new Set(selectedIdsRef.current);
      let dragging = false;

      const updateMarquee = (clientX: number, clientY: number) => {
        const rect = container.getBoundingClientRect();
        const curX = Math.max(
          0,
          Math.min(container.scrollWidth, clientX - rect.left + container.scrollLeft),
        );
        const curY = Math.max(
          0,
          Math.min(container.scrollHeight, clientY - rect.top + container.scrollTop),
        );
        const dx = curX - startX;
        const dy = curY - startY;
        if (!dragging && Math.hypot(dx, dy) < 5) return;
        if (!dragging) {
          dragging = true;
          suppressNextClickRef.current = true;
        }
        const box: MarqueeRect = {
          left: Math.min(startX, curX),
          top: Math.min(startY, curY),
          width: Math.abs(dx),
          height: Math.abs(dy),
        };
        setMarqueeRect(box);

        const vpBox = {
          left: rect.left - container.scrollLeft + box.left,
          top: rect.top - container.scrollTop + box.top,
          right: rect.left - container.scrollLeft + box.left + box.width,
          bottom: rect.top - container.scrollTop + box.top + box.height,
        };
        const hitIds: string[] = [];
        for (const el of container.querySelectorAll<HTMLElement>("[data-roster-bot-id]")) {
          const id = el.dataset.rosterBotId;
          if (!id) continue;
          if (rectsIntersect(vpBox, el.getBoundingClientRect())) {
            hitIds.push(id);
          }
        }
        const next = additive || rangeAdd ? new Set(baseline) : new Set<string>();
        for (const id of hitIds) {
          if (additive && baseline.has(id)) next.delete(id);
          else next.add(id);
        }
        setSelectedIds(next);
        if (hitIds.length > 0) anchorIdRef.current = hitIds[hitIds.length - 1] ?? null;
      };

      const onPointerMove = (moveEvent: PointerEvent) => {
        updateMarquee(moveEvent.clientX, moveEvent.clientY);
      };

      const finish = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        setMarqueeRect(null);
        if (dragging) {
          requestAnimationFrame(() => {
            suppressNextClickRef.current = false;
          });
        } else if (
          !additive &&
          !rangeAdd &&
          !selectModeRef.current &&
          selectedIdsRef.current.size > 0
        ) {
          setSelectedIds(new Set());
        }
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    },
    [active],
  );

  // Keyboard shortcuts: Escape clears selection, Ctrl/Cmd+A inside the sidebar selects all bots.
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && (selectedIdsRef.current.size > 0 || selectModeRef.current)) {
        event.preventDefault();
        clearSelection();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
        ) {
          return;
        }
        const container = scrollContainerRef?.current;
        const inSidebar =
          (container && target && container.contains(target)) ||
          Boolean(target?.closest("[data-testid='bots-sidebar']"));
        if (!inSidebar && !selectModeRef.current && selectedIdsRef.current.size === 0) return;
        if (orderedRef.current.length === 0) return;
        event.preventDefault();
        selectAll();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, clearSelection, selectAll, scrollContainerRef]);

  return useMemo(
    () => ({
      selectedIds,
      selectMode,
      marqueeRect,
      toggleSelectMode,
      selectAll,
      clearSelection,
      handleBotClick,
      handleBotContextMenu,
      handleContainerPointerDown,
      consumeSuppressedClick,
    }),
    [
      selectedIds,
      selectMode,
      marqueeRect,
      toggleSelectMode,
      selectAll,
      clearSelection,
      handleBotClick,
      handleBotContextMenu,
      handleContainerPointerDown,
      consumeSuppressedClick,
    ],
  );
}
