import { isRetryableError, reconnectDelayMs, retryDelayMs } from "./retry-policy.js";

/** Notified when any followed stream opens or closes, e.g. to show live connection health. */
export interface StreamLifecycleObserver {
  streamOpened(): void;
  streamClosed(): void;
}

let streamObserver: StreamLifecycleObserver | undefined;

/** Sets the one observer told about followed streams; returns a function that removes it. */
export function observeFollowedStreams(observer: StreamLifecycleObserver): () => void {
  streamObserver = observer;
  return () => {
    if (streamObserver === observer) streamObserver = undefined;
  };
}

/** The first wait between failed stream opens, doubling per consecutive failure. */
const OPEN_RETRY_BASE_MS = 1_000;
/** Longest a stream loop waits between failed opens. */
const OPEN_RETRY_MAX_MS = 30_000;

/**
 * The wait before another stream open after `consecutiveFailures` opens failed in a row: the wait
 * the server asked for when it did, otherwise the jittered backoff.
 */
function streamOpenRetryMs(error: unknown, consecutiveFailures: number): number {
  return retryDelayMs(
    error,
    Math.min(OPEN_RETRY_BASE_MS * 2 ** consecutiveFailures, OPEN_RETRY_MAX_MS),
  );
}

/**
 * Follows a server stream until stopped: reconnects after it drops, backs off while it cannot
 * open, and gives up on a refusal, calling `onRefused`. Returns the stop function.
 */
export function followStream<T>(
  open: (signal: AbortSignal) => Promise<AsyncIterable<T>>,
  onFrame: (frame: T) => void,
  onRefused?: () => void,
): () => void {
  let active = true;
  let controller: AbortController | undefined;
  let cancelRetry: (() => void) | undefined;
  let openFailures = 0;
  void (async () => {
    while (active) {
      controller = new AbortController();
      let failure: unknown;
      let opened = false;
      try {
        const stream = await open(controller.signal);
        opened = true;
        streamObserver?.streamOpened();
        for await (const frame of stream) {
          if (!active) return;
          onFrame(frame);
        }
      } catch (cause) {
        failure = cause;
      } finally {
        if (opened) streamObserver?.streamClosed();
        controller.abort();
      }
      if (!active) return;
      if (failure !== undefined && !isRetryableError(failure)) {
        onRefused?.();
        return;
      }
      // Opens back off while they keep failing; an open stream starts the count over.
      const wait = opened ? reconnectDelayMs(failure) : streamOpenRetryMs(failure, openFailures);
      openFailures = opened ? 0 : openFailures + 1;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, wait);
        cancelRetry = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      cancelRetry = undefined;
    }
  })();
  return () => {
    active = false;
    controller?.abort();
    cancelRetry?.();
  };
}
