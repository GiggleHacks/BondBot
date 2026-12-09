import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEventListener } from "../../../lib/use-event-listener";

export type MarqueeRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type BulkBotSelection = {
  selectedIds: ReadonlySet<string>;
  allSelected: boolean;
  marqueeRect: MarqueeRect | null;
  externalMarqueeRect: MarqueeRect | null;
  toggleSelectAll: () => void;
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
  /** Starts a marquee selection drag on empty sidebar space. */
  handleContainerPointerDown: (
    event: React.PointerEvent<HTMLDivElement>,
    container: HTMLDivElement | null,
  ) => void;
  /** Starts a marquee selection drag from empty space outside the sidebar (e.g. chat gutter). */
  handleExternalPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  consumeSuppressedClick: () => boolean;
};

type Rect = { left: number; top: number; right: number; bottom: number };

type CachedRowRect = { id: string; rect: Rect };

type MarqueeSession = {
  container: HTMLDivElement;
  external: boolean;
  startClientX: number;
  startClientY: number;
  startX: number;
  startY: number;
  additive: boolean;
  rangeAdd: boolean;
  baseline: Set<string>;
  dragging: boolean;
  scrollLeft: number;
  scrollTop: number;
  rows: CachedRowRect[];
};

const EXTERNAL_MARQUEE_IGNORE_SELECTOR =
  "input, textarea, select, button, a, summary, label, [role='button'], [role='menuitem'], [role='link'], [role='textbox'], [role='slider'], [role='tab'], [contenteditable='true'], [data-slot='popover-content'], [role='dialog'], [role='alertdialog'], [role='menu'], [data-testid='composer-bar'], [data-testid='chat-find-bar'], [data-testid='docked-screen'], [data-testid='message-bubble-frame'], [data-chat-part], [data-testid='message-reactions'], [data-testid='message-hover-actions'], [data-testid='quote-selection'], [data-testid='routine-event-row'], [data-testid='time-separator']";

function hasDirectText(element: HTMLElement): boolean {
  for (const node of element.childNodes) {
    if (node.nodeType === 3 && node.textContent?.trim()) return true;
  }
  return false;
}

function isOnScrollbar(element: HTMLElement, clientX: number, clientY: number): boolean {
  const rect = element.getBoundingClientRect();
  if (element.scrollHeight > element.clientHeight && element.clientWidth > 0) {
    if (clientX - rect.left >= element.clientWidth) return true;
  }
  if (element.scrollWidth > element.clientWidth && element.clientHeight > 0) {
    if (clientY - rect.top >= element.clientHeight) return true;
  }
  return false;
}

function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function sameIdSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) {
    if (!b.has(id)) return false;
  }
  return true;
}

function measureRosterRows(container: HTMLDivElement, containerRect: DOMRect): CachedRowRect[] {
  const rows: CachedRowRect[] = [];
  for (const el of container.querySelectorAll<HTMLElement>("[data-roster-bot-id]")) {
    const id = el.dataset.rosterBotId;
    if (!id) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    rows.push({
      id,
      rect: {
        left: r.left - containerRect.left + container.scrollLeft,
        top: r.top - containerRect.top + container.scrollTop,
        right: r.right - containerRect.left + container.scrollLeft,
        bottom: r.bottom - containerRect.top + container.scrollTop,
      },
    });
  }
  return rows;
}

/**
 * Windows Explorer-style multi-bot selection for the sidebar roster:
 * header "Select all" toggles all bots with zero layout movement, Ctrl/Cmd+click toggles
 * individual bots, Shift+click ranges, empty-space drag draws a marquee box, Ctrl/Cmd+A
 * selects all, and Escape clears.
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
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const [externalMarqueeRect, setExternalMarqueeRect] = useState<MarqueeRect | null>(null);
  const [marqueeActive, setMarqueeActive] = useState(false);
  const anchorIdRef = useRef<string | null>(null);
  const suppressNextClickRef = useRef(false);
  const marqueeSessionRef = useRef<MarqueeSession | null>(null);
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  const orderedRef = useRef(orderedBotIds);
  orderedRef.current = orderedBotIds;

  const allSelected = orderedBotIds.length > 0 && orderedBotIds.every((id) => selectedIds.has(id));
  const allSelectedRef = useRef(allSelected);
  allSelectedRef.current = allSelected;

  const clearSelection = useCallback(() => {
    marqueeSessionRef.current = null;
    suppressNextClickRef.current = false;
    setMarqueeActive(false);
    setMarqueeRect(null);
    setExternalMarqueeRect(null);
    if (selectedIdsRef.current.size > 0) {
      const empty = new Set<string>();
      selectedIdsRef.current = empty;
      setSelectedIds(empty);
    }
    anchorIdRef.current = null;
  }, []);

  // Clear selection whenever the sidebar leaves bulk-selectable state (mini, hidden, search).
  useEffect(() => {
    if (!active) clearSelection();
  }, [active, clearSelection]);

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
      if (changed) selectedIdsRef.current = next;
      return changed ? next : current;
    });
  }, [allBotIds]);

  const selectAll = useCallback(() => {
    const next = new Set(orderedRef.current);
    selectedIdsRef.current = next;
    setSelectedIds(next);
    anchorIdRef.current = orderedRef.current[0] ?? null;
  }, []);

  const toggleSelectAll = useCallback(() => {
    if (allSelectedRef.current) {
      clearSelection();
      return;
    }
    selectAll();
  }, [clearSelection, selectAll]);

  const handleBotClick = useCallback(
    (
      botId: string,
      event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
      activeBotId?: string,
    ): boolean => {
      if (!active) return false;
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
        let next: Set<string>;
        if (start !== -1 && end !== -1) {
          const lo = Math.min(start, end);
          const hi = Math.max(start, end);
          const range = order.slice(lo, hi + 1);
          next = ctrl ? new Set(selectedIdsRef.current) : new Set<string>();
          for (const id of range) next.add(id);
        } else {
          next = new Set([botId]);
        }
        selectedIdsRef.current = next;
        setSelectedIds(next);
        anchorIdRef.current = anchor;
        return true;
      }

      if (ctrl) {
        const next = new Set(selectedIdsRef.current);
        if (
          next.size === 0 &&
          activeBotId &&
          activeBotId !== botId &&
          order.includes(activeBotId)
        ) {
          next.add(activeBotId);
        }
        const nowSelected = !next.has(botId);
        if (nowSelected) next.add(botId);
        else next.delete(botId);
        selectedIdsRef.current = next;
        setSelectedIds(next);
        if (nowSelected || !anchorIdRef.current) anchorIdRef.current = botId;
        return true;
      }

      if (selectedIdsRef.current.size > 0) {
        const empty = new Set<string>();
        selectedIdsRef.current = empty;
        setSelectedIds(empty);
      }
      anchorIdRef.current = botId;
      return false;
    },
    [active],
  );

  const handleBotContextMenu = useCallback(
    (botId: string) => {
      if (!active) return;
      if (!selectedIdsRef.current.has(botId)) {
        if (selectedIdsRef.current.size > 0) {
          const empty = new Set<string>();
          selectedIdsRef.current = empty;
          setSelectedIds(empty);
        }
        anchorIdRef.current = botId;
      }
    },
    [active],
  );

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
      if (
        target.closest(
          "input, textarea, select, button, a, [role='menuitem'], [data-slot='popover-content'], [data-roster-bot-id], [data-roster-group-row]",
        )
      ) {
        return;
      }

      const startRect = container.getBoundingClientRect();
      marqueeSessionRef.current = {
        container,
        external: false,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startX: event.clientX - startRect.left + container.scrollLeft,
        startY: event.clientY - startRect.top + container.scrollTop,
        additive: event.ctrlKey || event.metaKey,
        rangeAdd: event.shiftKey,
        baseline: new Set(selectedIdsRef.current),
        dragging: false,
        scrollLeft: container.scrollLeft,
        scrollTop: container.scrollTop,
        rows: measureRosterRows(container, startRect),
      };
      setMarqueeActive(true);
    },
    [active],
  );

  const handleExternalPointerDown = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const container = scrollContainerRef?.current;
      if (!active || !container || event.button !== 0) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest(EXTERNAL_MARQUEE_IGNORE_SELECTOR) ||
        hasDirectText(target) ||
        isOnScrollbar(target, event.clientX, event.clientY)
      ) {
        return;
      }

      const startRect = container.getBoundingClientRect();
      marqueeSessionRef.current = {
        container,
        external: true,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startX: event.clientX - startRect.left + container.scrollLeft,
        startY: event.clientY - startRect.top + container.scrollTop,
        additive: event.ctrlKey || event.metaKey,
        rangeAdd: event.shiftKey,
        baseline: new Set(selectedIdsRef.current),
        dragging: false,
        scrollLeft: container.scrollLeft,
        scrollTop: container.scrollTop,
        rows: measureRosterRows(container, startRect),
      };
      setMarqueeActive(true);
    },
    [active, scrollContainerRef],
  );

  const onMarqueePointerMove = useCallback((moveEvent: PointerEvent) => {
    const session = marqueeSessionRef.current;
    if (!session) return;
    const {
      container,
      external,
      startClientX,
      startClientY,
      startX,
      startY,
      additive,
      rangeAdd,
      baseline,
    } = session;
    const rect = container.getBoundingClientRect();
    if (session.scrollLeft !== container.scrollLeft || session.scrollTop !== container.scrollTop) {
      session.scrollLeft = container.scrollLeft;
      session.scrollTop = container.scrollTop;
      session.rows = measureRosterRows(container, rect);
    }

    let scrollBox: Rect;
    if (external) {
      const dx = moveEvent.clientX - startClientX;
      const dy = moveEvent.clientY - startClientY;
      if (!session.dragging && Math.hypot(dx, dy) < 5) return;
      if (!session.dragging) {
        session.dragging = true;
        suppressNextClickRef.current = true;
        window.getSelection()?.removeAllRanges();
      }
      setExternalMarqueeRect({
        left: Math.min(startClientX, moveEvent.clientX),
        top: Math.min(startClientY, moveEvent.clientY),
        width: Math.abs(dx),
        height: Math.abs(dy),
      });
      const curX = moveEvent.clientX - rect.left + container.scrollLeft;
      const curY = moveEvent.clientY - rect.top + container.scrollTop;
      const rawTop = Math.min(startY, curY);
      const rawBottom = Math.max(startY, curY);
      const hasViewportHeight = container.clientHeight > 0;
      const hitTop = hasViewportHeight ? Math.max(rawTop, container.scrollTop) : rawTop;
      const hitBottom = hasViewportHeight
        ? Math.min(rawBottom, container.scrollTop + container.clientHeight)
        : rawBottom;
      scrollBox = {
        left: Math.min(startX, curX),
        top: hitTop,
        right: Math.max(startX, curX),
        bottom: Math.max(hitTop, hitBottom),
      };
    } else {
      const curX = Math.max(
        0,
        Math.min(container.scrollWidth, moveEvent.clientX - rect.left + container.scrollLeft),
      );
      const curY = Math.max(
        0,
        Math.min(container.scrollHeight, moveEvent.clientY - rect.top + container.scrollTop),
      );
      const dx = curX - startX;
      const dy = curY - startY;
      if (!session.dragging && Math.hypot(dx, dy) < 5) return;
      if (!session.dragging) {
        session.dragging = true;
        suppressNextClickRef.current = true;
      }
      const box: MarqueeRect = {
        left: Math.min(startX, curX),
        top: Math.min(startY, curY),
        width: Math.abs(dx),
        height: Math.abs(dy),
      };
      setMarqueeRect(box);
      scrollBox = {
        left: box.left,
        top: box.top,
        right: box.left + box.width,
        bottom: box.top + box.height,
      };
    }
    const hitIds: string[] = [];
    for (const row of session.rows) {
      if (rectsIntersect(scrollBox, row.rect)) {
        hitIds.push(row.id);
      }
    }
    const next = additive || rangeAdd ? new Set(baseline) : new Set<string>();
    for (const id of hitIds) {
      if (additive && baseline.has(id)) next.delete(id);
      else next.add(id);
    }
    if (!sameIdSet(selectedIdsRef.current, next)) {
      selectedIdsRef.current = next;
      setSelectedIds(next);
    }
    if (hitIds.length > 0) anchorIdRef.current = hitIds[hitIds.length - 1] ?? null;
  }, []);

  const finishMarquee = useCallback(() => {
    const session = marqueeSessionRef.current;
    marqueeSessionRef.current = null;
    setMarqueeActive(false);
    setMarqueeRect(null);
    setExternalMarqueeRect(null);
    if (!session) return;
    if (session.dragging) {
      requestAnimationFrame(() => {
        suppressNextClickRef.current = false;
      });
    } else if (!session.additive && !session.rangeAdd && selectedIdsRef.current.size > 0) {
      const empty = new Set<string>();
      selectedIdsRef.current = empty;
      setSelectedIds(empty);
    }
  }, []);

  const win = typeof window !== "undefined" ? window : null;
  useEventListener(marqueeActive ? win : null, "pointermove", onMarqueePointerMove);
  useEventListener(marqueeActive ? win : null, "pointerup", finishMarquee);
  useEventListener(marqueeActive ? win : null, "pointercancel", finishMarquee);
  useEventListener(marqueeActive ? win : null, "blur", finishMarquee);

  // Keyboard shortcuts: Escape clears selection (unless a dialog/menu is open), Ctrl/Cmd+A inside
  // the sidebar selects all visible bots.
  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "Escape" && selectedIdsRef.current.size > 0) {
        if (
          event.defaultPrevented ||
          document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')
        ) {
          return;
        }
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
        if (!inSidebar) return;
        if (orderedRef.current.length === 0) return;
        event.preventDefault();
        selectAll();
      }
    },
    [clearSelection, selectAll, scrollContainerRef],
  );
  useEventListener(active ? win : null, "keydown", onKeyDown);

  return useMemo(
    () => ({
      selectedIds,
      allSelected,
      marqueeRect,
      externalMarqueeRect,
      toggleSelectAll,
      selectAll,
      clearSelection,
      handleBotClick,
      handleBotContextMenu,
      handleContainerPointerDown,
      handleExternalPointerDown,
      consumeSuppressedClick,
    }),
    [
      selectedIds,
      allSelected,
      marqueeRect,
      externalMarqueeRect,
      toggleSelectAll,
      selectAll,
      clearSelection,
      handleBotClick,
      handleBotContextMenu,
      handleContainerPointerDown,
      handleExternalPointerDown,
      consumeSuppressedClick,
    ],
  );
}
