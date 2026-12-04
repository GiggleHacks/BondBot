import { useCallback } from "react";
import { bondbotFeatures } from "../../../lib/preferences/bondbot-features";
import { multiviewOpenPreference } from "../../../lib/preferences/multiview-pref";
import { screenDockPreference } from "../../../lib/screen-dock";

/** Whether Multiview or the screen above the chat is showing. */
export function useShellViewModes({
  inGroup,
  hasActiveBot,
  navigate,
  setMobileSidebarOpen,
}: {
  inGroup: boolean;
  hasActiveBot: boolean;
  navigate: (path: string) => void;
  setMobileSidebarOpen: (open: boolean) => void;
}) {
  const multiviewEnabled = bondbotFeatures.multiview.use();
  const dockedScreenEnabled = bondbotFeatures.dockedScreen.use();
  const multiviewOpen = multiviewEnabled && multiviewOpenPreference.use();
  const toggleMultiview = useCallback(() => {
    if (!bondbotFeatures.multiview.get()) return;
    setMobileSidebarOpen(false);
    multiviewOpenPreference.set(!multiviewOpenPreference.get());
  }, [setMobileSidebarOpen]);
  // Opening a bot's chat leaves Multiview.
  const openBot = useCallback(
    (id: string) => {
      multiviewOpenPreference.set(false);
      navigate(`/app/${id}`);
    },
    [navigate],
  );
  const selectBot = useCallback(
    (id: string) => {
      setMobileSidebarOpen(false);
      openBot(id);
    },
    [openBot, setMobileSidebarOpen],
  );
  const screenDockOn = screenDockPreference.use();
  // Multiview shows screens of its own, so the dock steps aside while it is open.
  const screenDockActive =
    dockedScreenEnabled && screenDockOn && !multiviewOpen && !inGroup && hasActiveBot;
  return { multiviewOpen, toggleMultiview, screenDockActive, openBot, selectBot };
}
