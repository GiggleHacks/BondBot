import type { ThreadMessage } from "@rakazo/contracts";
import { useMemo, useState } from "react";

const LIVE_PREFIX = "progress:";

/**
 * Finished bot replies that arrived while the chat was open, so they type in once. A reply whose
 * run already streamed its text in is left out, so it never types out twice. The transcript is
 * keyed by thread and mounts once the thread has loaded, so its first render's messages are
 * history and never type in.
 */
export function useLiveArrivals(messages: readonly ThreadMessage[]): ReadonlySet<string> {
  const [historySeq] = useState(() =>
    messages.reduce((last, message) => Math.max(last, message.seq), 0),
  );
  const [streamedRuns] = useState(() => new Set<string>());
  return useMemo(() => {
    for (const message of messages) {
      if (!message.id.startsWith(LIVE_PREFIX)) continue;
      const streamed = message.blocks.some(
        (block) => (block.kind === "progress" || block.kind === "text") && block.text.trim(),
      );
      if (streamed) streamedRuns.add(message.runId ?? message.id.slice(LIVE_PREFIX.length));
    }
    return new Set(
      messages
        .filter(
          (message) =>
            message.role === "bot" &&
            message.seq > historySeq &&
            !message.id.startsWith(LIVE_PREFIX) &&
            !(message.runId && streamedRuns.has(message.runId)),
        )
        .map((message) => message.id),
    );
  }, [messages, historySeq, streamedRuns]);
}
