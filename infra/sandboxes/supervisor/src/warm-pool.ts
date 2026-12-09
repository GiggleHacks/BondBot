import { randomBytes } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { bestEffort, getLogger } from "@rakazo/logging";
import type Docker from "dockerode";
import { seedHomeFromGolden } from "./home-snapshots.js";

export const WARM_POOL_LABEL = "rakazo.warmPool";
const MAX_WARM_POOL_SIZE = 20;

export function resolveWarmPoolSize(value = process.env.SANDBOX_COMPUTER_WARM_POOL_SIZE): number {
  const raw = (value ?? "").trim();
  if (!raw || raw === "0") return 0;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_WARM_POOL_SIZE) {
    throw new Error(
      `Unsupported SANDBOX_COMPUTER_WARM_POOL_SIZE "${value}" (expected integer 0..${MAX_WARM_POOL_SIZE})`,
    );
  }
  return parsed;
}

export interface WarmPoolSlot {
  id: string;
  containerId: string;
  name: string;
  homePath: string;
  createdAt: number;
}

export interface WarmPoolDeps {
  size: number;
  dataDir: string;
  goldenHome?: string;
  createStandby: (slotId: string, name: string, homePath: string) => Promise<{ id: string }>;
  removeStandby: (containerId: string) => Promise<void>;
}

/**
 * Optional pre-warmed standby container pool seeded from the golden home directory.
 * When enabled (`SANDBOX_COMPUTER_WARM_POOL_SIZE > 0`), pre-creates idle containers
 * so cold bot starts can take over an already-seeded standby home or container in <1s.
 */
export class WarmContainerPool {
  private readonly ready: WarmPoolSlot[] = [];
  private replenishPromise: Promise<number> | undefined;
  private stopped = false;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly deps: WarmPoolDeps) {}

  get targetSize(): number {
    return this.deps.size;
  }

  status(): { enabled: boolean; targetSize: number; readyCount: number; slots: WarmPoolSlot[] } {
    return {
      enabled: this.deps.size > 0,
      targetSize: this.deps.size,
      readyCount: this.ready.length,
      slots: [...this.ready],
    };
  }

  start(): void {
    if (this.deps.size <= 0 || this.stopped) return;
    void this.replenish();
    if (!this.timer) {
      this.timer = setInterval(() => void this.replenish(), 30_000);
      this.timer.unref();
    }
  }

  replenish(): Promise<number> {
    if (this.stopped || this.deps.size <= 0) return Promise.resolve(0);
    if (this.replenishPromise) return this.replenishPromise;
    const run = (async () => {
      let created = 0;
      try {
        while (!this.stopped && this.ready.length < this.deps.size) {
          const slotId = randomBytes(6).toString("hex");
          const name = `rakazo-warm-${slotId}`;
          const homePath = path.resolve(this.deps.dataDir, "warm-pool", slotId);
          try {
            await mkdir(homePath, { recursive: true });
            await seedHomeFromGolden(homePath, this.deps.goldenHome);
            if (this.stopped) {
              await bestEffort(
                "clean up aborted warm home",
                rm(homePath, { recursive: true, force: true }),
              );
              break;
            }
            const container = await this.deps.createStandby(slotId, name, homePath);
            if (this.stopped) {
              await bestEffort(
                "remove aborted warm standby container",
                this.deps.removeStandby(container.id),
              );
              await bestEffort(
                "clean up aborted warm home",
                rm(homePath, { recursive: true, force: true }),
              );
              break;
            }
            this.ready.push({
              id: slotId,
              containerId: container.id,
              name,
              homePath,
              createdAt: Date.now(),
            });
            created += 1;
          } catch (error) {
            await bestEffort(
              "clean up failed warm home",
              rm(homePath, { recursive: true, force: true }),
            );
            getLogger().warn("warm pool standby creation failed", { error: String(error) });
            break;
          }
        }
      } finally {
        this.replenishPromise = undefined;
      }
      return created;
    })();
    this.replenishPromise = run;
    return run;
  }

  /** Pop one warm standby slot and schedule background replenishment. */
  claim(): WarmPoolSlot | undefined {
    const slot = this.ready.shift();
    if (slot && !this.stopped) {
      void this.replenish();
    }
    return slot;
  }

  /** Drain and remove all standby containers cleanly during supervisor shutdown. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (this.replenishPromise) {
      await bestEffort("wait for warm pool replenish", this.replenishPromise);
    }
    const slots = this.ready.splice(0);
    await Promise.all(
      slots.map(async (slot) => {
        await bestEffort(
          "remove warm standby container",
          this.deps.removeStandby(slot.containerId),
        );
        await bestEffort(
          "remove warm standby home",
          rm(slot.homePath, { recursive: true, force: true }),
        );
      }),
    );
  }
}

export async function cleanupOrphanWarmContainers(docker: Docker, dataDir?: string): Promise<void> {
  try {
    const containers = await docker.listContainers({
      all: true,
      filters: { label: [`${WARM_POOL_LABEL}=true`] },
    });
    for (const entry of containers) {
      await bestEffort(
        "remove orphan warm container",
        docker.getContainer(entry.Id).remove({ force: true }),
      );
    }
  } catch {
    // Best-effort cleanup on boot.
  }
  if (dataDir) {
    await bestEffort(
      "remove orphan warm pool home dirs",
      rm(path.join(dataDir, "warm-pool"), { recursive: true, force: true }),
    );
  }
}
