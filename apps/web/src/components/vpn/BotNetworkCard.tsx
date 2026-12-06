// Local addition (BondBot): the bot panel's Network card. Where the bot's traffic comes out, how
// it gets there, and any privacy warning about it.
import { Button, cn, useCopyText } from "@rakazo/ui-web";
import { Check, Copy } from "lucide-react";
import type { ReactNode } from "react";
import type { ComputerVpnController } from "../../pages/shell/use-computer-vpn";
import { CountryFlag } from "../CountryFlag";
import { OpsecWarningList } from "./OpsecWarningNotice";
import { countryNameFor, vpnProfileLabel } from "./vpn-labels";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 py-1">
      <span className="text-body-sm text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-body-sm text-foreground">
        {children}
      </span>
    </div>
  );
}

export function BotNetworkCard({
  botId,
  vpn,
  changeVpn,
}: {
  botId: string;
  vpn: ComputerVpnController;
  /** The VPN picker, opened from the card's button. */
  changeVpn?: (trigger: React.ReactElement) => ReactNode;
}) {
  const [copied, copy] = useCopyText();
  const overview = vpn.overview;
  const status = overview?.supported ? overview.bots[botId] : undefined;
  if (!overview || !status) return null;

  const profile = overview.profiles.find((entry) => entry.id === status.vpnProfile);
  const exitIp =
    status.exitIp ??
    (status.state === "direct" || status.state === "fallback" ? overview.hostIp : null);
  const country =
    status.exitCountry ??
    (status.state === "vpn" ? profile?.countryCode : null) ??
    (status.state === "direct" || status.state === "fallback" ? overview.hostCountry : null);
  const [route, routeDetail] =
    status.state === "vpn"
      ? ["VPN", profile ? vpnProfileLabel(profile) : null]
      : status.state === "starting"
        ? ["Connecting", profile ? vpnProfileLabel(profile) : null]
        : status.state === "fallback"
          ? ["VPN down", "server's own IP"]
          : status.state === "blocked"
            ? ["Offline", "Kill Switch"]
            : status.state === "stopped"
              ? ["Asleep", `wakes on ${profile ? vpnProfileLabel(profile) : "Direct"}`]
              : ["Direct", "server's own IP"];
  const fallbackLabels = (status.fallbackProfiles ?? [])
    .map((id) => overview.profiles.find((entry) => entry.id === id))
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    .map(vpnProfileLabel);
  const warnings = (vpn.opsec ?? []).filter(
    // A dropped VPN already has its own alert at the top of the panel.
    (warning) => warning.kind !== "leak" && warning.botIds.includes(botId),
  );

  return (
    <div data-testid="bot-network-card" className="space-y-2">
      <div className="rounded-xl bg-muted/50 px-4 py-1">
        <Row label="Public IP">
          {exitIp ? (
            <>
              <span className="truncate font-mono tabular-nums" data-testid="bot-network-ip">
                {exitIp}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Copy IP address"
                onClick={() => void copy(exitIp)}
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              </Button>
            </>
          ) : (
            <span className="text-muted-foreground">
              {status.state === "stopped" ? "Computer asleep" : "None"}
            </span>
          )}
        </Row>
        {country ? (
          <Row label="Country">
            <CountryFlag code={country} />
            <span className="truncate">{countryNameFor(country)}</span>
          </Row>
        ) : null}
        <Row label="Route">
          <span
            className={cn(
              "shrink-0",
              status.state === "vpn" && "text-success",
              (status.state === "fallback" || status.state === "direct") && "text-warning",
            )}
          >
            {route}
          </span>
          {routeDetail ? (
            <span className="truncate text-muted-foreground">{routeDetail}</span>
          ) : null}
        </Row>
        <Row label="Kill Switch">
          <span className="text-muted-foreground">
            {status.vpnLocked ? "On: never online without the VPN" : "Off"}
          </span>
        </Row>
        {status.vpnProfile ? (
          <Row label="Backups">
            <span className="truncate text-muted-foreground">
              {fallbackLabels.length
                ? `${fallbackLabels.join(", ")} (${status.autoFallback ? "auto" : "ask first"})`
                : "None (ask before switching)"}
            </span>
          </Row>
        ) : null}
        <Row label="Computer">
          <span className="truncate text-muted-foreground">
            {status.computerMode === "team" ? "Team computer (shares its IP)" : "Own computer"}
          </span>
        </Row>
      </div>
      <OpsecWarningList
        warnings={warnings}
        onDismiss={vpn.dismissOpsecWarning}
        onDismissAll={vpn.dismissAllOpsecWarnings}
        minForDismissAll={2}
        dismissAllTestId="network-card-dismiss-all-warnings"
      />
      {changeVpn
        ? changeVpn(
            <Button variant="outline" size="sm">
              Change VPN
            </Button>,
          )
        : null}
    </div>
  );
}
