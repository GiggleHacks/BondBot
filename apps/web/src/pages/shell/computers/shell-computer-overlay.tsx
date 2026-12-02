import { useLingui } from "@lingui/react/macro";
import type { ComponentProps } from "react";
import { useSave } from "../../../lib/query/query";
import { ComputerOverlay } from "./computer-overlay";

/**
 * The full screen. When the bot it shows is not the open chat's (opened from a Multiview tile),
 * Stop follows the shown bot instead of the chat behind it.
 */
export function ShellComputerOverlay({
  ownsChat,
  refreshBots,
  ...props
}: ComponentProps<typeof ComputerOverlay> & {
  ownsChat: boolean;
  refreshBots: () => Promise<unknown>;
}) {
  const { t } = useLingui();
  const stop = useSave({
    save: (botId: string, client) => client.threads.stop({ botId }),
    onSaved: () => refreshBots(),
  });
  if (ownsChat) return <ComputerOverlay {...props} />;
  return (
    <ComputerOverlay
      {...props}
      composerRunning={props.bot.status !== "idle"}
      sending={stop.pending}
      sendError={stop.error ? t`Failed to stop` : null}
      onStopRun={() => stop.run(props.bot.id)}
    />
  );
}
