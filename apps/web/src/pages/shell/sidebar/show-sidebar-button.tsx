import { useLingui } from "@lingui/react/macro";
import { Button } from "@rakazo/ui-web";
import { PanelLeftOpen } from "lucide-react";
import { IconTooltip } from "../../../components/IconTooltip";
import { WindowChrome } from "../../../components/WindowChrome";
import { desktopBridge, windowChromeKind } from "../../../lib/platform/desktop";
import { useAppRail } from "../app-rail";
import { useBotsSidebarHidden } from "./sidebar-layout";

/** Brings back the hidden desktop sidebar, beside the window controls it would otherwise hold. */
export function ShowSidebarButton() {
  const { t } = useLingui();
  const { hidden, setHidden } = useBotsSidebarHidden();
  const rail = useAppRail();
  if (!hidden) return null;
  const chrome = !rail && windowChromeKind(desktopBridge()) !== "none";
  return (
    <div className="hidden items-center gap-2 md:flex">
      {chrome ? <WindowChrome /> : null}
      <IconTooltip label={t`Show sidebar`}>
        <Button
          variant="floating"
          size="icon"
          aria-label={t`Show sidebar`}
          data-testid="sidebar-show"
          onClick={() => setHidden(false)}
          className="app-no-drag"
        >
          <PanelLeftOpen
            className="size-4 rtl:-scale-x-100"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </Button>
      </IconTooltip>
    </div>
  );
}
