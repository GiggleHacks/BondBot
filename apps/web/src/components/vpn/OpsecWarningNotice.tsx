import { Button } from "@rakazo/ui-web";
import { Notice } from "../Notice";
import type { OpsecWarning } from "./vpn-opsec";
import { isOpsecWarningIgnorable } from "./vpn-opsec";

/** Displays a live VPN privacy warning with an Ignore action for dismissible warnings. */
export function OpsecWarningNotice({
  warning,
  onIgnore,
}: {
  warning: OpsecWarning;
  onIgnore?: (warningId: string) => void;
}) {
  const canIgnore = Boolean(onIgnore && isOpsecWarningIgnorable(warning));
  return (
    <Notice tone={warning.tone}>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">{warning.message}</span>
        {canIgnore ? (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            data-testid="opsec-ignore-button"
            onClick={() => onIgnore?.(warning.id)}
          >
            Ignore
          </Button>
        ) : null}
      </span>
    </Notice>
  );
}
