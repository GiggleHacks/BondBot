import { readFile } from "node:fs/promises";
import { getHeapStatistics } from "node:v8";
import type { BackgroundJobExecution } from "@rakazo/adapter-kit";
import { ATTACHMENT_MAX_BYTES } from "@rakazo/contracts";
import { getLogger } from "@rakazo/logging";

const DEFAULT_MAX_CONCURRENT_RUNS = 24;
const CGROUP_CACHE_TTL_MS = 2_000;

let cachedCgroupPath: string | null | undefined;
let cachedInactiveFileBytes = 0;
let lastCgroupRefreshAt = 0;
let cgroupRefreshInFlight: Promise<void> | undefined;

function configuredMaxConcurrentRuns(override?: number): number {
  if (override !== undefined && Number.isFinite(override) && override >= 1) {
    return Math.floor(override);
  }
  const raw = Number(process.env.MAX_CONCURRENT_RUNS?.trim() || DEFAULT_MAX_CONCURRENT_RUNS);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : DEFAULT_MAX_CONCURRENT_RUNS;
}

/**
 * Asynchronously refreshes the container's cgroup v2 `inactive_file` counter at most once every
 * 2 seconds so admission checks never stall the event loop with synchronous `readFileSync` calls.
 */
function scheduleCgroupCacheRefresh(): void {
  if (!process.constrainedMemory()) return;
  const now = Date.now();
  if (cgroupRefreshInFlight || now - lastCgroupRefreshAt < CGROUP_CACHE_TTL_MS) return;
  cgroupRefreshInFlight = (async () => {
    try {
      if (cachedCgroupPath === undefined) {
        const cgroup = await readFile("/proc/self/cgroup", "utf8");
        const group = /^0::(\/.*)$/m.exec(cgroup)?.[1];
        cachedCgroupPath = group ? `/sys/fs/cgroup${group === "/" ? "" : group}/memory.stat` : null;
      }
      if (!cachedCgroupPath) return;
      const stat = await readFile(cachedCgroupPath, "utf8");
      cachedInactiveFileBytes = Number(/^inactive_file (\d+)$/m.exec(stat)?.[1] ?? 0);
    } catch {
      cachedInactiveFileBytes = 0;
    } finally {
      lastCgroupRefreshAt = Date.now();
      cgroupRefreshInFlight = undefined;
    }
  })();
}

function reclaimableFileCache(): number {
  if (!process.constrainedMemory()) return 0;
  scheduleCgroupCacheRefresh();
  return cachedInactiveFileBytes;
}

function admissionMemory(activeRuns: number, maxConcurrentRuns: number) {
  // One incoming run needs room for an attachment and its decoding/copying.
  // Resident allocations are already reflected in available physical memory.
  const reserve = ATTACHMENT_MAX_BYTES * 4;
  const available = process.availableMemory() + reclaimableFileCache();
  const heap = getHeapStatistics();
  // V8 may hit its own heap ceiling while physical RAM remains available.
  // External buffers are already reflected in physical memory, not heap usage.
  const heapAvailable = heap.heap_size_limit - heap.used_heap_size;
  const concurrencyPressure = activeRuns >= maxConcurrentRuns;
  const physicalPressure = available <= reserve;
  const heapPressure = heapAvailable <= reserve;
  const reason = concurrencyPressure
    ? "concurrency"
    : heapPressure
      ? physicalPressure
        ? "heap_and_physical"
        : "heap"
      : physicalPressure
        ? "physical"
        : undefined;
  return {
    reason,
    fields: {
      "worker.active_runs": activeRuns,
      "worker.max_concurrent_runs": maxConcurrentRuns,
      "memory.available_bytes": available,
      "memory.reserve_bytes": reserve,
      "memory.heap_available_bytes": heapAvailable,
      "memory.heap_used_bytes": heap.used_heap_size,
      "memory.heap_limit_bytes": heap.heap_size_limit,
    },
  };
}

/** Tracks agent lifetimes separately from short wakeup deliveries. */
export class RunExecutionHost {
  private stopping = false;
  private pressure: { since: number; reason: string } | undefined;
  private readonly activeRuns = new Set<Promise<void>>();
  private readonly capacityWaiters = new Set<() => void>();
  private readonly maxConcurrentRunsOverride?: number;

  constructor(options: { maxConcurrentRuns?: number } = {}) {
    this.maxConcurrentRunsOverride = options.maxConcurrentRuns;
  }

  get activeCount(): number {
    return this.activeRuns.size;
  }

  start(): void {
    this.stopping = false;
    this.pressure = undefined;
    scheduleCgroupCacheRefresh();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.pressure = undefined;
    for (const notify of this.capacityWaiters) notify();
    await Promise.allSettled(this.activeRuns);
  }

  /** Returns false before invoking the callback when nonwaiting admission has no capacity. */
  async execute(
    execute: (execution: BackgroundJobExecution) => Promise<void>,
    options: { waitForCapacity?: boolean } = {},
  ): Promise<boolean> {
    const maxConcurrentRuns = configuredMaxConcurrentRuns(this.maxConcurrentRunsOverride);
    // Admit independent runs up to MAX_CONCURRENT_RUNS while the process has memory headroom.
    // Under concurrency or memory pressure, wait for a resident run to finish before loading more
    // histories. With no resident runs, allow work to resume instead of deadlocking
    // behind memory that has not been reclaimed yet.
    while (this.activeRuns.size > 0) {
      if (this.stopping) throw new Error("Worker is stopping");
      const memory = admissionMemory(this.activeRuns.size, maxConcurrentRuns);
      if (!memory.reason) break;
      if (!this.pressure) {
        this.pressure = { since: Date.now(), reason: memory.reason };
        getLogger().info("run.admission_wait", {
          "admission.reason": this.pressure.reason,
          ...memory.fields,
        });
      }
      if (options.waitForCapacity === false) return false;
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          this.capacityWaiters.delete(finish);
          resolve();
        };
        const timer = setTimeout(finish, 1_000);
        timer.unref?.();
        this.capacityWaiters.add(finish);
      });
    }
    if (this.stopping) throw new Error("Worker is stopping");
    if (this.pressure) {
      getLogger().info("run.admission_resumed", {
        "admission.reason": this.pressure.reason,
        "run.admission_wait_ms": Math.max(0, Date.now() - this.pressure.since),
        ...admissionMemory(this.activeRuns.size, maxConcurrentRuns).fields,
      });
      this.pressure = undefined;
    }
    let onRunStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      onRunStarted = resolve;
    });
    const executing = execute({ onRunStarted });
    const finish = () => {
      this.activeRuns.delete(tracked);
      for (const notify of this.capacityWaiters) notify();
    };
    // runCorrelatedJob reports failures in their original context. Observe the
    // rejection after handoff without reporting it again. Before handoff, the
    // original rejecting promise below still reaches Graphile's retry handling.
    const tracked = executing.then(finish, finish);
    this.activeRuns.add(tracked);
    await Promise.race([started, executing]);
    return true;
  }
}
