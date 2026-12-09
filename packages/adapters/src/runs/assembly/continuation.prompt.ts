import { automated } from "../../messaging/automated-messages.prompt.js";

// Sent in the user's role, so marked as automated: otherwise models read it as the user
// telling them never to stop, and keep going instead of asking.
export const SILENT_TOOL_CONTINUATION_PROMPT = automated(
  "Your last turn ended right after a tool result, without a reply. Continue the original task from the latest tool result. If you need information or a decision from the user, ask them instead of guessing; otherwise use any remaining tools needed, then give the user the final answer.",
);
// Sent after a reply was cut off by a dropped connection; the cut text is the previous turn.
export const CUT_REPLY_CONTINUATION_PROMPT = automated(
  "Your previous reply was cut off by a connection error. Continue exactly where it stopped, mid-word if needed, without repeating anything.",
);
/**
 * Sent after a reply ran out of output room. Models don't reliably tell a finished last word
 * from a cut one, or keep the space before the next word, so the continuation starts by
 * repeating the reply's last words, quoted here, and the join drops that repeat.
 */
export function cutReplyAtLimitPrompt(cut: string): string {
  const end = cut.trimEnd().slice(-200);
  const words = /(?:\S+\s+){0,5}\S+$/.exec(end)?.[0] ?? end;
  // Escaped so a quote mark in the reply can't end the quote early; line breaks stay as they
  // are, for the model to repeat them.
  const quoted = words.slice(-80).replace(/["\\]/g, "\\$&");
  return automated(
    `Your previous reply hit the output limit. It ended with: "${quoted}" Continue it: start by repeating those last words exactly, then carry on without repeating anything else.`,
  );
}
export const SILENT_ALLOWED_TOOL_CONTINUATION_PROMPT = automated(
  "Your last turn ended right after a tool result, without a reply. Continue the original task from the latest tool result. If you need information or a decision from the user, ask them instead of guessing, even if you were told to stay silent. Otherwise, if you were instructed to stay silent when there is nothing to report, follow that instruction for the entire final assistant reply; if not, use any remaining tools needed, then give the user the final answer.",
);
const LOOP_REPEATS = {
  identical: "with the same input",
  similar: "with nearly the same input",
  same_result: "and got the same result",
} as const;

/**
 * Sent once a run of calls that keep succeeding gets long, well before the loop guard stops the
 * run: the model is usually stepping or polling one call at a time and can batch or wait instead.
 */
export function loopGuardNudgePrompt(
  toolName: string,
  repeat: keyof typeof LOOP_REPEATS,
  count: number,
): string {
  return automated(
    `You have called ${toolName} ${count} times in a row ${LOOP_REPEATS[repeat]}, and the run will be stopped if this goes on. Each call is a full model round trip. If you are stepping through a sequence, do the rest in one call, such as several actions in one browser_act or computer_act, or a loop in one shell command. If you are waiting for something, wait longer between checks, or end your turn and say what you are waiting for. If this approach is not working, try a different one.`,
  );
}

// Sent once a run has made all the tool calls it may; its next reply is the result it hands back.
export const WRAP_UP_PROMPT = automated(
  "You have used all the tool calls this task allows. Do not call more tools. Reply now with your result: what you found or did, and what is still unfinished.",
);
export const WRAP_UP_SKIPPED_TOOL_RESULT =
  "Not run: this task has used all its tool calls. Reply with your result instead.";
