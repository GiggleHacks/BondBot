import { useLingui } from "@lingui/react/macro";
import type { DesktopServerSummary } from "@rakazo/contracts";
import {
  Button,
  buttonVariants,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  toast,
} from "@rakazo/ui-web";
import { Check, Loader2, MoreHorizontal, Plus, Server } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { IconTooltip } from "../../../components/IconTooltip";
import { desktopBridge } from "../../../lib/platform/desktop";

const MAX_DISPLAY_PILLS = 5;

export function useDesktopServers() {
  const { t } = useLingui();
  const [servers, setServers] = useState<DesktopServerSummary[]>([]);
  const [switchingUrl, setSwitchingUrl] = useState<string | null>(null);
  const refreshId = useRef(0);

  const refresh = useCallback(() => {
    const serverApi = desktopBridge()?.server;
    if (!serverApi?.list) return;
    const req = ++refreshId.current;
    void serverApi
      .list()
      .then((list) => {
        if (req === refreshId.current) setServers(list);
      })
      .catch((error: unknown) => {
        if (req === refreshId.current) {
          toast.error(error instanceof Error ? error.message : "Could not read servers.");
        }
      });
  }, []);

  useEffect(() => {
    const serverApi = desktopBridge()?.server;
    if (!serverApi?.list) return;
    refresh();
    return serverApi.onListChanged?.(() => {
      refresh();
    });
  }, [refresh]);

  const switchToServer = useCallback(
    (serverUrl: string) => {
      const serverApi = desktopBridge()?.server;
      if (!serverApi?.switchTo || switchingUrl !== null) return;
      const current = servers.find((entry) => entry.active);
      if (current?.serverUrl === serverUrl) return;
      setSwitchingUrl(serverUrl);
      void serverApi
        .switchTo(serverUrl)
        .then((result) => {
          if (!result.ok) {
            toast.error(result.error ?? "Could not switch server.");
          }
          refresh();
        })
        .catch((error: unknown) => {
          toast.error(error instanceof Error ? error.message : "Could not switch server.");
        })
        .finally(() => {
          setSwitchingUrl(null);
        });
    },
    [refresh, servers, switchingUrl],
  );

  const remove = desktopBridge()?.server?.remove;
  const removeServer = (serverUrl: string) => {
    if (!remove) return;
    const failed = () => toast.error(t`Could not remove server.`);
    void remove(serverUrl).then((result) => {
      if (!result.ok) failed();
      refresh();
    }, failed);
  };

  const addServer = useCallback(() => {
    const serverApi = desktopBridge()?.server;
    if (!serverApi?.change) return;
    void serverApi.change().catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : "Could not open server setup.");
    });
  }, []);

  return {
    hasDesktopServerBridge: Boolean(desktopBridge()?.server),
    servers,
    switchingUrl,
    switchToServer,
    addServer,
    removeServer: remove ? removeServer : undefined,
  };
}

/**
 * Compact multi-server pills fixed to the bottom of the sidebar when 2+ servers
 * are connected on desktop, preserving a stable 1..N order as you switch.
 */
export function DesktopServerFooterPills({
  mini,
  servers,
  switchingUrl,
  onSelectServer,
  onAddServer,
}: {
  mini: boolean;
  servers: DesktopServerSummary[];
  switchingUrl: string | null;
  onSelectServer: (serverUrl: string) => void;
  onAddServer: () => void;
}) {
  if (servers.length < 2) return null;
  const activeServer = servers.find((entry) => entry.active);
  const baseVisible = servers.slice(0, MAX_DISPLAY_PILLS);
  const visibleServers =
    activeServer && !baseVisible.some((entry) => entry.id === activeServer.id)
      ? [...baseVisible.slice(0, MAX_DISPLAY_PILLS - 1), activeServer]
      : baseVisible;
  const canAdd = servers.length < MAX_DISPLAY_PILLS;

  if (mini) {
    return (
      <div
        data-testid="server-footer-pills"
        className="flex flex-col items-center gap-1.5 px-1 pt-2 pb-1"
      >
        {visibleServers.map((server, index) => {
          const busy = switchingUrl === server.serverUrl;
          return (
            <IconTooltip
              key={server.id}
              label={`${server.label}${server.active ? " (current)" : ": Switch account"}`}
            >
              <button
                type="button"
                data-testid={`server-pill-${index + 1}`}
                aria-label={`Switch to ${server.label}`}
                aria-current={server.active ? "true" : undefined}
                disabled={switchingUrl !== null}
                onClick={() => onSelectServer(server.serverUrl)}
                // off-scale: compact 32px circular server switcher pill in collapsed sidebar.
                className={`relative grid size-8 place-items-center rounded-full text-[11px] font-semibold transition-all duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  server.active
                    ? "bg-secondary text-foreground ring-2 ring-foreground/25"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                }`}
              >
                <span
                  aria-hidden="true"
                  // off-scale: 20px server monogram badge inside collapsed sidebar pill.
                  className={`size-5 rounded-full grid place-items-center text-[10px] font-bold text-white shadow-xs ${busy ? "animate-pulse" : ""}`}
                  style={{ backgroundColor: server.accentColor }}
                >
                  {busy ? <Loader2 className="size-3 animate-spin" /> : server.initials}
                </span>
              </button>
            </IconTooltip>
          );
        })}
        {canAdd ? (
          <IconTooltip label="Log into another BondBot account">
            <button
              type="button"
              data-testid="server-pill-add"
              aria-label="Log into another BondBot account"
              disabled={switchingUrl !== null}
              onClick={onAddServer}
              className="grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </button>
          </IconTooltip>
        ) : null}
      </div>
    );
  }

  return (
    <div
      data-testid="server-footer-pills"
      className="flex items-center gap-1.5 overflow-x-auto px-3 pt-2 pb-0.5 [scrollbar-width:none]"
    >
      {visibleServers.map((server, index) => {
        const busy = switchingUrl === server.serverUrl;
        return (
          <IconTooltip
            key={server.id}
            label={`${server.label}${server.active ? " (current)" : ": Switch server"}`}
          >
            <button
              type="button"
              data-testid={`server-pill-${index + 1}`}
              aria-label={`Switch to ${server.label}`}
              aria-current={server.active ? "true" : undefined}
              disabled={switchingUrl !== null}
              onClick={() => onSelectServer(server.serverUrl)}
              className={`group flex min-w-0 items-center gap-1.5 rounded-full border px-2 py-1 text-caption font-medium transition-all duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                server.active
                  ? "border-border bg-secondary text-foreground shadow-xs"
                  : "border-transparent bg-transparent text-muted-foreground hover:border-border/70 hover:bg-accent hover:text-foreground"
              }`}
            >
              <span
                aria-hidden="true"
                // off-scale: 16px numbered server dot inside sidebar footer pill.
                className={`grid size-4 shrink-0 place-items-center rounded-full text-[9px] font-bold text-white ${busy ? "animate-pulse" : ""}`}
                style={{ backgroundColor: server.accentColor }}
              >
                {busy ? <Loader2 className="size-2.5 animate-spin" /> : index + 1}
              </span>
              <span className="max-w-[78px] truncate">{server.shortLabel}</span>
            </button>
          </IconTooltip>
        );
      })}
      {canAdd ? (
        <IconTooltip label="Connect another BondBot server">
          <button
            type="button"
            data-testid="server-pill-add"
            aria-label="Connect another BondBot server"
            disabled={switchingUrl !== null}
            onClick={onAddServer}
            className="grid size-6 shrink-0 place-items-center rounded-full border border-dashed border-border/80 text-muted-foreground transition-colors hover:border-foreground/40 hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-3" aria-hidden="true" />
          </button>
        </IconTooltip>
      ) : null}
    </div>
  );
}

/** Account popover section for quick server switching and connecting an additional account. */
export function DesktopServerAccountItems({
  servers,
  switchingUrl,
  onSelectServer,
  onAddServer,
  onRemoveServer,
}: {
  servers: DesktopServerSummary[];
  switchingUrl: string | null;
  onSelectServer: (serverUrl: string) => void;
  onAddServer: () => void;
  onRemoveServer?: (serverUrl: string) => void;
}) {
  const { t } = useLingui();
  if (!desktopBridge()?.server) return null;

  return (
    <>
      {servers.length > 1 ? (
        <div className="py-0.5">
          {servers.map((server, index) => {
            const busy = switchingUrl === server.serverUrl;
            return (
              <div key={server.id} className="flex items-center">
                <Button
                  variant="ghost"
                  size="lg"
                  data-testid={`account-menu-server-${index + 1}`}
                  aria-current={server.active ? "true" : undefined}
                  disabled={switchingUrl !== null}
                  className="min-w-0 flex-1 justify-start gap-2.5 font-normal"
                  onClick={() => onSelectServer(server.serverUrl)}
                >
                  <span
                    aria-hidden="true"
                    // off-scale: 20px server monogram badge inside account menu row.
                    className="grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white"
                    style={{ backgroundColor: server.accentColor }}
                  >
                    {busy ? <Loader2 className="size-3 animate-spin" /> : server.initials}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-start">{server.shortLabel}</span>
                  {server.active ? (
                    <Check
                      className="text-muted-foreground"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : null}
                </Button>
                {!server.active && onRemoveServer ? (
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger
                      aria-label={t`More options for ${server.shortLabel}`}
                      disabled={switchingUrl !== null}
                      className={buttonVariants({ variant: "ghost", size: "icon" })}
                    >
                      <MoreHorizontal aria-hidden="true" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-auto">
                      <DropdownMenuItem onClick={() => onRemoveServer(server.serverUrl)}>
                        {t`Remove from this device`}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
      <Button
        variant="ghost"
        size="lg"
        data-testid="add-second-account-button"
        disabled={switchingUrl !== null}
        className="w-full justify-start gap-2.5 font-normal"
        onClick={onAddServer}
      >
        <Server className="text-muted-foreground" strokeWidth={1.75} />
        <span className="truncate">
          {servers.length > 1 ? "Connect another server…" : "Log into second BondBot account…"}
        </span>
      </Button>
      <div className="my-1 border-t border-border" />
    </>
  );
}
