import { bestEffort, getLogger } from "@rakazo/logging";

const LIST_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;
const STARTUP_ATTEMPTS = 12;
const STARTUP_RETRY_MS = 5_000;

export interface SttModelEnsurerOptions {
  baseUrl: string;
  model: string;
  fetchFn?: typeof fetch;
  retryDelayMs?: number;
}

function combineSignals(a: AbortSignal, b: AbortSignal): AbortSignal {
  return typeof AbortSignal.any === "function" ? AbortSignal.any([a, b]) : b;
}

function isModelListed(payload: unknown, model: string): boolean {
  if (!payload || typeof payload !== "object") return false;
  const list =
    (payload as { data?: unknown; models?: unknown }).data ??
    (payload as { models?: unknown }).models;
  if (!Array.isArray(list)) return false;
  return list.some(
    (entry) =>
      entry === model ||
      (entry !== null && typeof entry === "object" && (entry as { id?: unknown }).id === model),
  );
}

/** Returns true when a transcription error indicates the local STT server lacks the model yet. */
export function isMissingSttModelError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /not installed locally/i.test(message);
}

/**
 * Ensures the deployment's OpenAI-compatible speech server (e.g. Speaches) has `model`
 * installed locally, downloading it via `POST /v1/models/<id>` if absent.
 */
export function createSttModelEnsurer(options: SttModelEnsurerOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const model = options.model.trim();
  const fetchFn = options.fetchFn ?? fetch;
  const retryDelayMs = options.retryDelayMs ?? STARTUP_RETRY_MS;
  const log = getLogger();

  let ready = false;
  let unsupported = false;
  let inFlight: Promise<boolean> | null = null;

  async function runEnsure(signal?: AbortSignal): Promise<boolean> {
    if (unsupported || !model) return false;
    const timeout = (ms: number) => {
      const limit = AbortSignal.timeout(ms);
      return signal ? combineSignals(signal, limit) : limit;
    };

    try {
      const listRes = await fetchFn(`${baseUrl}/models`, {
        method: "GET",
        signal: timeout(LIST_TIMEOUT_MS),
      });
      if (listRes.ok) {
        const body: unknown = await bestEffort("parse speech server model list", listRes.json());
        if (isModelListed(body, model)) {
          ready = true;
          return true;
        }
      } else if (listRes.status === 404 || listRes.status === 405 || listRes.status === 501) {
        unsupported = true;
        return false;
      }

      const installRes = await fetchFn(`${baseUrl}/models/${encodeURIComponent(model)}`, {
        method: "POST",
        signal: timeout(DOWNLOAD_TIMEOUT_MS),
      });
      if (installRes.ok) {
        log.info("downloaded deployment speech model", { model, baseUrl });
        ready = true;
        return true;
      }
      if (installRes.status === 404 || installRes.status === 405 || installRes.status === 501) {
        unsupported = true;
        return false;
      }
      log.warn("deployment speech model install returned an error", {
        model,
        status: installRes.status,
      });
      return false;
    } catch (error) {
      if (signal?.aborted) return false;
      log.warn("could not ensure deployment speech model", {
        model,
        reason: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  function ensure(opts?: { force?: boolean; signal?: AbortSignal }): Promise<boolean> {
    if (ready && !opts?.force) return Promise.resolve(true);
    if (unsupported) return Promise.resolve(false);
    if (opts?.force) ready = false;
    if (!inFlight) {
      inFlight = runEnsure(opts?.signal).finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  }

  function startBackground(signal: AbortSignal) {
    void (async () => {
      for (let attempt = 0; attempt < STARTUP_ATTEMPTS; attempt += 1) {
        if (signal.aborted) return;
        if (await ensure({ signal })) return;
        if (unsupported || signal.aborted) return;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, retryDelayMs);
          timer.unref?.();
          signal.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true },
          );
        });
      }
    })();
  }

  return { ensure, startBackground };
}

export type SttModelEnsurer = ReturnType<typeof createSttModelEnsurer>;

/**
 * Runs a transcription call; for the deployment fallback server, waits for any in-flight
 * model download first and retries once after forcing a download on a missing-model error.
 */
export async function transcribeWithEnsurer(
  ensurer: SttModelEnsurer | null,
  isFallback: boolean,
  run: () => Promise<string>,
  signal: AbortSignal,
): Promise<string> {
  if (isFallback && ensurer) await ensurer.ensure({ signal });
  try {
    return await run();
  } catch (error) {
    if (!signal.aborted && isFallback && ensurer && isMissingSttModelError(error)) {
      if (await ensurer.ensure({ force: true, signal })) return await run();
    }
    throw error;
  }
}
