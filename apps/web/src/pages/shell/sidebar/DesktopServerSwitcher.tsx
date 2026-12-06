import type { DesktopServerSummary } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { Button, toast } from "@rakazo/ui-web";
import { Server } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { IconTooltip } from "../../../components/IconTooltip";
import { desktopBridge } from "../../../lib/platform/desktop";

const FACE_SIZE_PX = 96;
const MAX_FACE_LENGTH = 48 * 1024;

export function useDesktopServers() {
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

/** Which server a face belongs to, pinned to the avatar's corner. */
export function ServerBadge({
  server,
  small = false,
}: {
  server: DesktopServerSummary;
  small?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      // off-scale: pixel-sized server marker pinned to a 38px or 30px avatar.
      className={`pointer-events-none absolute -end-0.5 -bottom-0.5 grid place-items-center rounded-[3px] font-mono font-bold leading-none text-white ring-2 ring-sidebar ${small ? "size-3 text-[7px]" : "size-3.5 text-[8px]"}`}
      style={{ backgroundColor: server.accentColor }}
    >
      {server.shortLabel.charAt(0).toUpperCase()}
    </span>
  );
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
                <ServerBadge server={server} small />
              </button>
            </IconTooltip>
          );
        })}
    </>
  );
}

/** Account menu entry that connects one more server. */
export function DesktopServerAddItem({
  servers,
  switchingUrl,
  onAddServer,
}: {
  servers: DesktopServerSummary[];
  switchingUrl: string | null;
  onAddServer: () => void;
}) {
  if (!desktopBridge()?.server) return null;
  return (
    <>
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
