import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { Bot } from "@rakazo/contracts";
import { BotAvatar, Button, cn } from "@rakazo/ui-web";
import { ExternalLink, Maximize2, ShieldAlert } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { usePageVisible } from "../../../lib/use-page-visible";
import type { ComputerVpnController } from "../use-computer-vpn";
import { isBotVpnBroken } from "../use-computer-vpn";
import { fetchComputerPreviewImage } from "./fleet-api";

export type FleetWallGridCount = 9 | 16 | 25;

function countryFlag(code: string | null | undefined): string {
  if (!code || code.length !== 2) return "";
  const upper = code.toUpperCase();
  return String.fromCodePoint(...[...upper].map((ch) => 127397 + ch.charCodeAt(0)));
}

function gridClassFor(count: FleetWallGridCount): string {
  if (count === 9) return "grid-cols-2 md:grid-cols-3 md:grid-rows-3";
  if (count === 16) return "grid-cols-2 md:grid-cols-4 md:grid-rows-4";
  return "grid-cols-2 md:grid-cols-5 md:grid-rows-5";
}

/**
 * 25-Bot Fleet Wall (9 / 16 / 25 tiles): polls lightweight 1fps JPEG previews
 * per tile instead of spawning 25 heavy noVNC iframes. Clicking any tile promotes
 * it straight into a full live interactive noVNC screen + chat.
 */
export function FleetWallView({
  bots,
  gridCount,
  covered,
  vpn,
  onPromoteToLive,
  onOpenFullChat,
}: {
  bots: readonly Bot[];
  gridCount: FleetWallGridCount;
  covered: boolean;
  vpn: ComputerVpnController;
  onPromoteToLive: (botId: string) => void;
  onOpenFullChat: (botId: string) => void;
}) {
  const pageVisible = usePageVisible();
  const visible = pageVisible && !covered;
  const shownBots = bots.slice(0, gridCount);

  return (
    <div
      data-testid="fleet-wall-view"
      data-grid-count={gridCount}
      className={cn(
        "grid min-h-0 flex-1 gap-2 overflow-auto p-2.5 md:p-3",
        gridClassFor(gridCount),
      )}
    >
      {shownBots.map((bot) => (
        <FleetWallTile
          key={bot.id}
          bot={bot}
          vpn={vpn}
          active={visible}
          compact={gridCount === 25}
          onPromoteToLive={onPromoteToLive}
          onOpenFullChat={onOpenFullChat}
        />
      ))}
    </div>
  );
}

const FleetWallTile = memo(function FleetWallTile({
  bot,
  vpn,
  active,
  compact,
  onPromoteToLive,
  onOpenFullChat,
}: {
  bot: Bot;
  vpn: ComputerVpnController;
  active: boolean;
  compact: boolean;
  onPromoteToLive: (botId: string) => void;
  onOpenFullChat: (botId: string) => void;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [idle, setIdle] = useState(true);
  const [cycle, setCycle] = useState(0);
  const [waitingNext, setWaitingNext] = useState(false);
  const [errorBackoffMs, setErrorBackoffMs] = useState(0);
  const objectUrlRef = useRef<string | null>(null);

  const rawStatus = bot.status ?? bot.threadStatus ?? "idle";
  const working = rawStatus === "running" || rawStatus === "queued" || rawStatus === "working";
  const needsYou = rawStatus === "waiting_input";
  const pollDelayMs =
    errorBackoffMs > 0 ? errorBackoffMs : bot.computerAsleep && !working ? 10_000 : 1_000;

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  useTimeout(
    () => {
      setWaitingNext(false);
      setCycle((prev) => prev + 1);
    },
    active && waitingNext ? pollDelayMs : null,
    cycle,
  );

  useEffect(() => {
    if (!active) {
      setWaitingNext(false);
      return;
    }
    const controller = new AbortController();
    void fetchComputerPreviewImage(bot.id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) {
          if (result.status === "ok" && result.revoke) {
            URL.revokeObjectURL(result.imageUrl);
          }
          return;
        }
        if (result.status === "ok") {
          setErrorBackoffMs(0);
          const previous = objectUrlRef.current;
          objectUrlRef.current = result.revoke ? result.imageUrl : null;
          setPreviewUrl(result.imageUrl);
          setIdle(false);
          if (previous && previous !== result.imageUrl) URL.revokeObjectURL(previous);
        } else {
          setIdle(true);
          if (result.status === "idle") {
            setErrorBackoffMs(0);
            const previous = objectUrlRef.current;
            objectUrlRef.current = null;
            setPreviewUrl(null);
            if (previous) URL.revokeObjectURL(previous);
          } else {
            setErrorBackoffMs((prev) => (prev === 0 ? 2_000 : Math.min(15_000, prev * 2)));
          }
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setIdle(true);
          setErrorBackoffMs((prev) => (prev === 0 ? 2_000 : Math.min(15_000, prev * 2)));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setWaitingNext(true);
      });
    return () => {
      controller.abort();
    };
  }, [active, bot.id, cycle]);

  const botVpn = vpn.overview?.supported ? vpn.overview.bots[bot.id] : undefined;
  const vpnProfile =
    botVpn?.vpnProfile && vpn.overview?.supported
      ? vpn.overview.profiles.find((profile) => profile.id === botVpn.vpnProfile)
      : undefined;
  const vpnBroken = Boolean(botVpn && isBotVpnBroken(botVpn));
  const countryCode = botVpn?.exitCountry ?? vpnProfile?.countryCode ?? null;
  const countryLabel = vpnProfile?.countryName ?? countryCode ?? undefined;
  const flag = countryFlag(countryCode);

  return (
    <section
      data-testid={`fleet-wall-tile-${bot.id}`}
      className={cn(
        "group relative flex min-h-28 flex-col overflow-hidden rounded-xl border bg-card/80 shadow-xs transition-colors hover:border-primary/60",
        needsYou
          ? "border-amber-500/60"
          : vpnBroken
            ? "border-rose-500/60"
            : working
              ? "border-emerald-500/40"
              : "border-border/80",
      )}
    >
      <header className="flex shrink-0 items-center justify-between gap-1.5 border-b border-border/60 bg-background/70 px-2 py-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn(
              "size-2 shrink-0 rounded-full",
              needsYou
                ? "animate-pulse bg-amber-500"
                : vpnBroken
                  ? "bg-rose-500"
                  : working
                    ? "animate-pulse bg-emerald-500"
                    : "bg-muted-foreground/40",
            )}
          />
          <span className="truncate text-label font-medium text-foreground" dir="auto">
            {bot.name}
          </span>
          {vpnBroken ? (
            <ShieldAlert size={11} className="shrink-0 text-rose-500" aria-label="VPN alert" />
          ) : flag ? (
            <span className="shrink-0 text-caption" title={countryLabel}>
              {flag}
            </span>
          ) : null}
          {bot.unread ? (
            <span
              data-testid={`fleet-wall-unread-${bot.id}`}
              className="shrink-0 rounded-full bg-primary px-1.5 text-caption font-bold text-primary-foreground"
            >
              NEW
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Open full chat for ${bot.name}`}
            title="Open full chat"
            onClick={() => onOpenFullChat(bot.id)}
            className="text-muted-foreground"
          >
            <ExternalLink size={11} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Open live screen for ${bot.name}`}
            title="Open live screen"
            onClick={() => onPromoteToLive(bot.id)}
            className="text-muted-foreground"
          >
            <Maximize2 size={11} aria-hidden="true" />
          </Button>
        </div>
      </header>

      <button
        type="button"
        onClick={() => onPromoteToLive(bot.id)}
        aria-label={`Promote ${bot.name} to live interactive screen`}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-muted/40 text-start focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {previewUrl && !idle ? (
          <img
            src={previewUrl}
            alt={`${bot.name} desktop preview`}
            className="size-full object-contain bg-black"
            draggable={false}
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 px-2 py-2 text-center">
            <BotAvatar
              avatarSet={bot.avatarSet}
              color={bot.color}
              identity={bot.id}
              size={compact ? 24 : 32}
              status={bot.status}
              className={bot.computerAsleep ? "opacity-55 grayscale" : undefined}
            />
            <span className="text-caption font-medium text-muted-foreground">
              {needsYou
                ? "Needs You"
                : working
                  ? "Working..."
                  : bot.computerAsleep
                    ? "Asleep"
                    : "Idle"}
            </span>
          </div>
        )}
        <span className="pointer-events-none absolute inset-x-0 bottom-1.5 flex justify-center opacity-0 transition-opacity group-hover:opacity-100">
          <span className="rounded-full bg-black/75 px-2 py-0.5 text-caption font-medium text-white ring-1 ring-white/20">
            Click for live noVNC
          </span>
        </span>
      </button>
    </section>
  );
});
