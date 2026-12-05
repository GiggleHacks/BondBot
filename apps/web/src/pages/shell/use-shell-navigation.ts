import type { Bot, ChatAlert, Group } from "@rakazo/contracts";
import { externalConversationAsksPath } from "@rakazo/contracts";
import { chatSnoozed } from "@rakazo/core";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { NavigateFunction, NavigateOptions, To } from "react-router-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ShellOverlay } from "./shell-overlay-url";
import {
  readShellOverlay,
  searchString,
  shellOverlaySearch,
  withShellOverlay,
} from "./shell-overlay-url";
import { guardShellNavigate } from "./space-switch";

/** Router access for the shell: navigation stops once it unmounts, and overlays live in the URL. */
export function useShellNavigation() {
  const routerNavigate = useNavigate();
  const navigateRef = useRef(routerNavigate);
  navigateRef.current = routerNavigate;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const navigationRevision = useRef(0);
  const overlayRevision = useRef(0);
  const guardedNavigate = useMemo(
    () =>
      guardShellNavigate(
        () => navigateRef.current,
        () => alive.current,
      ),
    [],
  );
  /** Set while closing an overlay steps back in history, until that step lands. */
  const pendingBack = useRef<Promise<void> | null>(null);
  const navigate = useMemo<NavigateFunction>(
    () => (to: To | number, options?: NavigateOptions) => {
      navigationRevision.current += 1;
      const go = () =>
        typeof to === "number" ? guardedNavigate(to) : guardedNavigate(to, options);
      // A navigation made before the overlay's step back lands would be undone by it.
      if (pendingBack.current) {
        void pendingBack.current.then(go);
        return;
      }
      return go();
    },
    [guardedNavigate],
  );
  const [searchParams, setSearchParams] = useSearchParams();
  // Mirrors searchParams for effects that only need to read it once on run,
  // not re-run on every unrelated query-param change (e.g. the SSE subscribe
  // effect, which should only restart when the active bot changes).
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;
  /** Automatic route repair preserves overlays without counting as newer user navigation. */
  const redirectKeepingOverlay = useCallback(
    (pathname: string) =>
      guardedNavigate(
        { pathname, search: shellOverlaySearch(searchParamsRef.current) },
        { replace: true },
      ),
    [guardedNavigate],
  );
  const overlay = readShellOverlay(searchParams);
  const overlayEntry = useRef<string | null>(null);
  const historyKey = () => (window.history.state as { key?: string } | null)?.key ?? null;
  function setOverlay(next: ShellOverlay) {
    overlayRevision.current += 1;
    const search = searchString(withShellOverlay(searchParams, next));
    if (next !== null && overlay === null) {
      guardedNavigate({ search });
      overlayEntry.current = historyKey();
      return;
    }
    if (next === null && overlayEntry.current !== null && historyKey() === overlayEntry.current) {
      overlayEntry.current = null;
      const landed = new Promise<void>((resolve) => {
        const done = () => {
          window.removeEventListener("popstate", done);
          if (pendingBack.current === landed) pendingBack.current = null;
          resolve();
        };
        window.addEventListener("popstate", done);
        // History steps land within a frame or two; never hold navigation for long.
        window.setTimeout(done, 500);
      });
      pendingBack.current = landed;
      guardedNavigate(-1);
      return;
    }
    guardedNavigate({ search }, { replace: true });
  }
  return {
    navigate,
    navigationRevision,
    overlayRevision,
    alive,
    searchParams,
    setSearchParams,
    searchParamsRef,
    redirectKeepingOverlay,
    overlay,
    setOverlay,
  };
}

/** Where an alert opens: a team-chat conversation's own page, a group, or the bot's chat. */
export function chatAlertRoute(
  alert: Pick<ChatAlert, "botId" | "groupId"> &
    Partial<Pick<ChatAlert, "spaceId" | "externalConversationId">>,
): string {
  if (alert.externalConversationId && alert.spaceId)
    return externalConversationAsksPath(alert.externalConversationId, alert.spaceId);
  return alert.groupId ? `/app/g/${alert.groupId}` : `/app/${alert.botId}`;
}

/** The chat to land on: the first one in the list, so not a snoozed one while any other is listed. */
export function firstThreadRoute(
  bots: readonly Pick<Bot, "id" | "snoozedUntil">[],
  groups: readonly Pick<Group, "id" | "snoozedUntil">[],
  now = Date.now(),
): string {
  const listed = <T extends { snoozedUntil?: string | null }>(chats: readonly T[]) =>
    chats.find((chat) => !chatSnoozed(chat, now));
  const bot = listed(bots);
  if (bot) return `/app/${bot.id}`;
  const group = listed(groups);
  if (group) return `/app/g/${group.id}`;
  if (bots[0]) return `/app/${bots[0].id}`;
  if (groups[0]) return `/app/g/${groups[0].id}`;
  return "/app";
}
