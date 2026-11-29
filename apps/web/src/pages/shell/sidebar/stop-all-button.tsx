import { Trans, useLingui } from "@lingui/react/macro";
import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@rakazo/ui-web";
import { Square } from "lucide-react";
import { useSave } from "../../../lib/query/query";

/** Presses Stop for every listed bot at once. Shown only while at least one has a run going. */
export function StopAllButton({
  bots,
  mini = false,
}: {
  bots: readonly { spaceId: string; status: string }[];
  mini?: boolean;
}) {
  const { t } = useLingui();
  const workingSpaceIds = [
    ...new Set(bots.filter((bot) => bot.status !== "idle").map((bot) => bot.spaceId)),
  ];
  const stopAll = useSave({
    save: async (spaceIds: string[], client) => {
      const results = await Promise.allSettled(
        spaceIds.map((spaceId) => client.threads.stopAll(undefined, { context: { spaceId } })),
      );
      const failed = results.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
    },
  });
  if (workingSpaceIds.length === 0) return null;
  const button = (
    <Button
      variant="outline"
      size={mini ? "icon-sm" : "sm"}
      className={mini ? "mt-2 self-center" : "mt-2 w-full shrink-0"}
      data-testid="stop-all"
      aria-label={t`Stop all bots`}
      disabled={stopAll.pending}
      onClick={() => stopAll.run(workingSpaceIds)}
    >
      <Square className="size-3 fill-current" aria-hidden="true" />
      {mini ? null : <Trans>Stop all</Trans>}
    </Button>
  );
  return (
    <>
      {mini ? (
        <Tooltip>
          <TooltipTrigger render={button} />
          <TooltipContent side="right">{t`Stop all bots`}</TooltipContent>
        </Tooltip>
      ) : (
        button
      )}
      {stopAll.error ? (
        <p role="alert" className="px-1 pt-1 text-center text-caption text-destructive">
          <Trans>Failed to stop</Trans>
        </p>
      ) : null}
    </>
  );
}
