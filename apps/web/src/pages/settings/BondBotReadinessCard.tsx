import type { BondbotReadinessItem } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, Info, RefreshCw } from "lucide-react";
import { SettingsGroup } from "../../components/settings/SettingsRows";
import { rpc } from "../../lib/query/rpc";

function ReadinessIcon({ state }: { state: BondbotReadinessItem["state"] }) {
  if (state === "ready") {
    return (
      <CircleCheck
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-success"
        strokeWidth={1.75}
      />
    );
  }
  if (state === "needs_setup") {
    return (
      <CircleAlert
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-warning"
        strokeWidth={1.75}
      />
    );
  }
  return (
    <Info
      aria-hidden="true"
      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
      strokeWidth={1.75}
    />
  );
}

function stateLabel(state: BondbotReadinessItem["state"]): string {
  if (state === "ready") return "Ready";
  if (state === "needs_setup") return "Needs setup";
  return "Optional";
}

function stateTone(state: BondbotReadinessItem["state"]): string {
  if (state === "ready") return "text-caption font-medium text-success";
  if (state === "needs_setup") return "text-caption font-medium text-warning";
  return "text-caption font-medium text-muted-foreground";
}

/** Shows which BondBot server features are active and what fixes any missing dependency. */
export function BondBotReadinessCard() {
  const query = useQuery({
    queryKey: ["bondbot-readiness"],
    queryFn: () => rpc.bondbotUpdate.readiness(),
    staleTime: 30_000,
  });

  const items = query.data?.items ?? [];
  const needsSetupCount = items.filter((item) => item.state === "needs_setup").length;

  return (
    <SettingsGroup
      title={
        needsSetupCount > 0
          ? `Server readiness (${needsSetupCount} need setup)`
          : "Server readiness"
      }
      action={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw
            aria-hidden="true"
            className={`size-3.5 ${query.isFetching ? "animate-spin" : ""}`}
          />
          Refresh
        </Button>
      }
      data-testid="bondbot-readiness-card"
    >
      {query.isLoading ? (
        <div className="px-4 py-3 text-body-sm text-muted-foreground">
          Checking server capabilities...
        </div>
      ) : query.isError ? (
        <div className="px-4 py-3 text-body-sm text-muted-foreground">
          Could not check server capabilities right now.
        </div>
      ) : (
        items.map((item) => (
          <div key={item.id} className="flex items-start gap-3 px-4 py-3">
            <ReadinessIcon state={item.state} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-body font-medium text-foreground">{item.label}</p>
                <span className={stateTone(item.state)}>{stateLabel(item.state)}</span>
              </div>
              <p className="mt-0.5 text-body-sm text-muted-foreground">{item.detail}</p>
              {item.actionHint ? (
                <p className="mt-1 text-caption text-foreground/85">{item.actionHint}</p>
              ) : null}
            </div>
          </div>
        ))
      )}
    </SettingsGroup>
  );
}
