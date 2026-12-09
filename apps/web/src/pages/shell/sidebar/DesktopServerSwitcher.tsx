import { useLingui } from "@lingui/react/macro";
import type { DesktopServerSummary } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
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

const FACE_SIZE_PX = 96;
const MAX_FACE_LENGTH = 48 * 1024;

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
    servers,
    switchingUrl,
    switchToServer,
    addServer,
    removeServer: remove ? removeServer : undefined,
  };
}

/** A small square copy of the account picture, or null when the browser will not hand it over. */
async function faceDataUrl(src: string): Promise<string | null> {
  const img = new Image();
  if (new URL(src, window.location.href).origin !== window.location.origin) {
    img.crossOrigin = "anonymous";
  }
  img.src = src;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = FACE_SIZE_PX;
  canvas.height = FACE_SIZE_PX;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  ctx.drawImage(
    img,
    (img.naturalWidth - side) / 2,
    (img.naturalHeight - side) / 2,
    side,
    side,
    0,
    0,
    FACE_SIZE_PX,
    FACE_SIZE_PX,
  );
  const png = canvas.toDataURL("image/png");
  if (png.length <= MAX_FACE_LENGTH) return png;
  const jpeg = canvas.toDataURL("image/jpeg", 0.85);
  return jpeg.length <= MAX_FACE_LENGTH ? jpeg : null;
}

/** Tells the desktop app who is signed in here, so the other servers' switchers show this face. */
export function useReportServerFace(name: string, initials: string | null, image?: string | null) {
  useEffect(() => {
    const setFace = desktopBridge()?.server?.setFace;
    if (!setFace) return;
    let cancelled = false;
    const report = async () => {
      const picture = image
        ? ((await bestEffort(
            "copy the account picture for the server switcher",
            faceDataUrl(image),
          )) ?? null)
        : null;
      if (!cancelled) await setFace({ name, initials, image: picture });
    };
    void bestEffort("tell the desktop app who is signed in", report());
    return () => {
      cancelled = true;
    };
  }, [name, initials, image]);
}

/**
 * The other connected servers, one avatar each, beside the account avatar. Clicking one
 * switches to that server; the order never changes, so an avatar stays where it was.
 */
export function DesktopServerAvatars({
  servers,
  switchingUrl,
  onSelectServer,
}: {
  servers: DesktopServerSummary[];
  switchingUrl: string | null;
  onSelectServer: (serverUrl: string) => void;
}) {
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(new Set());
  if (servers.length < 2) return null;
  return (
    <>
      {servers
        .filter((server) => !server.active)
        .map((server) => {
          const busy = switchingUrl === server.serverUrl;
          const face = server.face;
          const image = face?.image && !failedImages.has(face.image) ? face.image : null;
          const who = face?.name ? `${face.name} on ${server.shortLabel}` : server.shortLabel;
          return (
            <IconTooltip key={server.id} label={`Switch to ${who}`}>
              <button
                type="button"
                data-testid="server-avatar"
                aria-label={`Switch to ${who}`}
                aria-busy={busy || undefined}
                disabled={switchingUrl !== null}
                onClick={() => onSelectServer(server.serverUrl)}
                className="group/server relative size-7.5 shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
              >
                <span
                  className={`grid size-full place-items-center overflow-hidden rounded-full bg-secondary text-caption font-semibold text-secondary-foreground transition-[opacity,filter,box-shadow] duration-150 ${
                    busy
                      ? "opacity-100 grayscale-0"
                      : "opacity-55 grayscale group-hover/server:opacity-100 group-hover/server:grayscale-0 group-focus-visible/server:opacity-100 group-focus-visible/server:grayscale-0"
                  }`}
                  style={busy ? { boxShadow: `0 0 0 2px ${server.accentColor}` } : undefined}
                >
                  {image ? (
                    <img
                      src={image}
                      alt=""
                      className="size-full object-cover"
                      onError={() => setFailedImages((failed) => new Set(failed).add(image))}
                    />
                  ) : (
                    (face?.initials ?? server.initials)
                  )}
                </span>
              </button>
            </IconTooltip>
          );
        })}
    </>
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
