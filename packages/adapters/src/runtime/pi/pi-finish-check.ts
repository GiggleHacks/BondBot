import type {
  AssistantMessage,
  AssistantMessageEventStream,
  Context,
  Message,
} from "@earendil-works/pi-ai";
import { getLogger } from "@rakazo/logging";
import { AUTOMATED_MESSAGE_LABEL } from "../../messaging/automated-messages.prompt.js";
import { parseFinishCheckVerdict } from "../../runs/turn/finish-check.js";
import type { FinishCheckStep, FinishCheckVerdict } from "../../runs/turn/finish-check.prompt.js";
import {
  FINISH_CHECK_RUBRIC_VERSION,
  FINISH_CHECK_SYSTEM_PROMPT,
  finishCheckPrompt,
} from "../../runs/turn/finish-check.prompt.js";
import { assistantText } from "./pi-runtime-errors.js";

const INPUT_CHARACTERS = 160;
const RESULT_CHARACTERS = 240;
/** Room for the JSON verdict, and for a model that reasons before it answers. */
export const FINISH_CHECK_MAX_TOKENS = 1_024;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const clip = (text: string, limit: number) =>
  text.length <= limit ? text : `${text.slice(0, limit)}…`;

function resultText(message: Extract<Message, { role: "toolResult" }>): string {
  const text = message.content
    .map((part) => (part.type === "text" ? part.text : `[${part.type}]`))
    .join(" ");
  return clip(oneLine(text), RESULT_CHARACTERS);
}

/** The tool calls in `messages`, in order, each with its result when it has one. */
export function finishCheckSteps(messages: readonly Message[]): FinishCheckStep[] {
  const results = new Map<string, Extract<Message, { role: "toolResult" }>>();
  for (const message of messages)
    if (message.role === "toolResult") results.set(message.toolCallId, message);
  return messages.flatMap((message) =>
    message.role === "assistant"
      ? message.content.flatMap((part) => {
          if (part.type !== "toolCall") return [];
          const result = results.get(part.id);
          return [
            {
              tool: part.name,
              input: clip(oneLine(JSON.stringify(part.arguments ?? {})), INPUT_CHARACTERS),
              result: result ? resultText(result) : "",
              failed: result?.isError === true,
            },
          ];
        })
      : [],
  );
}

/** Messages that arrived during the run, such as the person's steering, without Rakazo's own notes. */
export function finishCheckLaterMessages(messages: readonly Message[]): string[] {
  // Index 0 is the initial prompt that started the run (already shown in <request>).
  return messages.flatMap((message, index) => {
    if (index === 0 || message.role !== "user") return [];
    const text =
      typeof message.content === "string"
        ? message.content
        : message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(" ");
    return text.trim() && !text.startsWith(AUTOMATED_MESSAGE_LABEL) ? [text] : [];
  });
}

/**
 * Asks the model whether the last answer finished the request. Any failure, a timeout or an
 * answer that cannot be read counts as finished: the check may only add work, never block a reply.
 */
export async function checkFinish(
  stream: (context: Context, signal: AbortSignal) => AssistantMessageEventStream,
  input: Parameters<typeof finishCheckPrompt>[0],
  options: { timeoutMs: number; signal: AbortSignal; runId?: string },
): Promise<{ verdict: FinishCheckVerdict; missing?: string } | null> {
  const { timeoutMs, signal, runId } = options;
  const checkSignal = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  const startedAt = Date.now();
  try {
    const result: AssistantMessage = await stream(
      {
        systemPrompt: FINISH_CHECK_SYSTEM_PROMPT,
        messages: [{ role: "user", content: finishCheckPrompt(input), timestamp: Date.now() }],
      },
      checkSignal,
    ).result();
    const verdict =
      result.stopReason === "error" || result.stopReason === "aborted"
        ? null
        : parseFinishCheckVerdict(assistantText(result));
    getLogger().info("model.finish_check", {
      runId,
      rubric: FINISH_CHECK_RUBRIC_VERSION,
      verdict:
        verdict?.verdict ??
        (signal.aborted ? "aborted" : checkSignal.aborted ? "timeout" : "unreadable"),
      continuations: input.continuations,
      durationMs: Date.now() - startedAt,
    });
    return verdict;
  } catch (error) {
    // Never log the message: provider errors can quote the key.
    if (!signal.aborted)
      getLogger().warn("model.finish_check.failed", {
        runId,
        "error.type": error instanceof Error ? error.name : typeof error,
      });
    return null;
  }
}
