import type { Bot } from "@rakazo/contracts";
import { useEffect, useMemo, useState } from "react";
import type { MultiviewSpaceConfig } from "./multiview-state";
import {
  readMultiviewConfig,
  resolveMultiviewTileIds,
  writeMultiviewConfig,
} from "./multiview-state";

/**
 * The Space's Multiview layout, held by the shell so the sidebar can highlight the bots the
 * workspace shows as well as the workspace itself.
 */
export function useMultiviewTiles({
  spaceId,
  bots,
  activeBotId,
}: {
  spaceId: string;
  bots: Bot[];
  activeBotId: string | undefined;
}) {
  const [config, setConfig] = useState<MultiviewSpaceConfig>(() => readMultiviewConfig(spaceId));

  useEffect(() => {
    setConfig(readMultiviewConfig(spaceId));
  }, [spaceId]);

  const tileIds = useMemo(
    () => resolveMultiviewTileIds(config.tileBotIds, bots, activeBotId),
    [config.tileBotIds, bots, activeBotId],
  );

  function updateConfig(updater: (prev: MultiviewSpaceConfig) => MultiviewSpaceConfig) {
    setConfig((prev) => {
      const next = updater(prev);
      writeMultiviewConfig(spaceId, next);
      return next;
    });
  }

  return { config, tileIds, updateConfig };
}

export type MultiviewTiles = ReturnType<typeof useMultiviewTiles>;
