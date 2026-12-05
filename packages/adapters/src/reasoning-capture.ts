// Local addition (BondBot, 2026-11-20): keep a bot's visible reasoning so the chat can show it.
// Defaults to enabled for all bots when no override file exists; creating reasoning-bots.txt
// restricts it to listed ids (or "*" for all, "off"/"none"/empty to disable).
import { readFileSync } from "node:fs";
import path from "node:path";

const MAX_CHARS = 200_000;
const MAX_AGE_MS = 60 * 60 * 1000;

let cache = { at: 0, file: "", all: false, ids: new Set<string>() };

function resolveReasoningBotsFile(): { file: string; explicit: boolean } {
  const configured = process.env.RAKAZO_REASONING_BOTS_FILE?.trim();
  if (configured) return { file: configured, explicit: true };
  const dataDir = process.env.DATA_DIR?.trim();
  return {
    file: dataDir ? path.join(dataDir, "reasoning-bots.txt") : "/data/reasoning-bots.txt",
    explicit: false,
  };
}

export function resetReasoningCacheForTests(): void {
  cache = { at: 0, file: "", all: false, ids: new Set<string>() };
}

function enabled() {
  const now = Date.now();
  const { file, explicit } = resolveReasoningBotsFile();
  if (cache.file === file && now - cache.at < 5_000) return cache;
  let all = false;
  let ids = new Set<string>();
  try {
    const parts = readFileSync(file, "utf8")
      .split(/[\s,]+/)
      .filter(Boolean);
    all = parts.includes("*");
    ids = new Set(parts.filter((part) => part !== "*" && part !== "off" && part !== "none"));
  } catch (error) {
    // Missing default file enables reasoning out of the box; explicit env override stays strict.
    if (!explicit && (error as NodeJS.ErrnoException).code === "ENOENT") {
      all = true;
    }
  }
  cache = { at: now, file, all, ids };
  return cache;
}

export function reasoningEnabledFor(botId: string | undefined): boolean {
  if (!botId) return false;
  const current = enabled();
  return current.all || current.ids.has(botId);
}

const buffers = new Map<string, { text: string; at: number; sent?: number }>();

function purge(now: number) {
  for (const [key, entry] of buffers) if (now - entry.at > MAX_AGE_MS) buffers.delete(key);
}

/** Hooks for one run's model stream: a new thinking block starts a new paragraph. */
export function reasoningCapture(runId: string) {
  return {
    start: () => {
      const now = Date.now();
      purge(now);
      const entry = buffers.get(runId) ?? { text: "", at: now };
      if (entry.text && !entry.text.endsWith("\n\n")) entry.text += "\n\n";
      entry.at = now;
      buffers.set(runId, entry);
    },
    delta: (text: string) => {
      if (typeof text !== "string" || !text) return;
      const entry = buffers.get(runId) ?? { text: "", at: Date.now() };
      if (entry.text.length < MAX_CHARS) entry.text += text.slice(0, MAX_CHARS - entry.text.length);
      entry.at = Date.now();
      buffers.set(runId, entry);
    },
  };
}

/**
 * The reasoning written since the last call, to stream into the live message. Unless this is the
 * last call it stops at the last space or newline, so a secret is never cut across two chunks.
 */
export function takeReasoningChunk(runId: string, final: boolean): string {
  const entry = buffers.get(runId);
  if (!entry) return "";
  const pending = entry.text.slice(entry.sent ?? 0);
  const cut = final
    ? pending.length
    : Math.max(pending.lastIndexOf(" "), pending.lastIndexOf("\n")) + 1;
  if (cut <= 0) return "";
  entry.sent = (entry.sent ?? 0) + cut;
  return pending.slice(0, cut);
}

/** Removes any buffered reasoning for a run that ended abnormally before completion. */
export function clearReasoningBuffer(runId: string): void {
  buffers.delete(runId);
}

/** The final blocks plus a leading reasoning block when the turn produced any and the bot is listed. */
export function appendReasoningBlock<T>(
  blocks: T[],
  runId: string,
  botId: string,
  redact: (text: string) => string,
): T[] {
  const entry = buffers.get(runId);
  buffers.delete(runId);
  if (blocks.length === 0) return blocks;
  const captureEnabled = reasoningEnabledFor(botId);
  const captured = captureEnabled ? (entry?.text.trim() ?? "") : "";
  // Always strip inline <think>...</think> blocks from text replies so raw tags never leak to chat.
  const inline: string[] = [];
  const shown: T[] = [];
  let strippedAny = false;
  for (const block of blocks) {
    const candidate = block as unknown as { kind?: string; text?: unknown };
    if (candidate.kind !== "text" || typeof candidate.text !== "string") {
      shown.push(block);
      continue;
    }
    const stripped = candidate.text.replace(
      /<think(?:ing)?>([\s\S]*?)<\/think(?:ing)?>/gi,
      (_match, inner: string) => {
        strippedAny = true;
        if (captureEnabled && inner.trim()) inline.push(inner.trim());
        return "";
      },
    );
    if (stripped === candidate.text) {
      shown.push(block);
    } else {
      const cleaned = stripped.trim();
      if (cleaned) shown.push({ ...candidate, text: cleaned } as unknown as T);
    }
  }
  const combined = captureEnabled ? [captured, ...inline].filter(Boolean).join("\n\n") : "";
  if (!combined) return strippedAny ? shown : blocks;
  // The reasoning comes first, as it streamed live above the reply.
  return [{ kind: "reasoning", reasoning: redact(combined) } as unknown as T, ...shown];
}
