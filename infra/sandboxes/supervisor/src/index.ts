import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { SERVICE_NAMES } from "@rakazo/logging";
import { createRootLogger } from "@rakazo/logging/axiom";
import {
  COMPUTER_IMAGE,
  computerResourceLimits,
  containerCreateOptions,
} from "./computer-spec.js";
import {
  computerBotvaultUrl,
  computerDisplayIdleSec,
  computerDisplayMode,
  computerDns,
  computerEgressSetting,
  computerGoldenHome,
  computerWarmPoolSize,
  dataDir,
  docker,
  screenNetworkMode,
} from "./context.js";
import { ensureComputerEgress } from "./egress.js";
import { reclaimIdleComputerNetworks } from "./networks.js";
import { supervisorApp } from "./routes.js";
import {
  cleanupOrphanWarmContainers,
  WARM_POOL_LABEL,
  WarmContainerPool,
} from "./warm-pool.js";

export { supervisorApp };

async function startSupervisor() {
  const logger = await createRootLogger(SERVICE_NAMES.supervisor);
  // Resolve the ceilings before binding the port. They are otherwise parsed inside
  // containerCreateOptions, so a malformed RAKAZO_COMPUTER_* value would let the supervisor start
  // and pass its healthcheck, then fail the first POST /computers with a 500 that reads like a
  // Docker problem. Failing here names the variable while the deployment is still coming up.
  computerResourceLimits();
  if (computerEgressSetting !== "open" && screenNetworkMode !== "internal") {
    void ensureComputerEgress().catch((error) =>
      logger.error("computer egress probe failed", error),
    );
  }
  void reclaimIdleComputerNetworks().catch((error) => {
    logger.error("computer network reclaim failed", error);
  });
  let warmPool: WarmContainerPool | undefined;
  if (computerWarmPoolSize > 0) {
    await cleanupOrphanWarmContainers(docker);
    warmPool = new WarmContainerPool({
      size: computerWarmPoolSize,
      dataDir,
      goldenHome: computerGoldenHome,
      createStandby: async (slotId, name, homePath) => {
        const options = containerCreateOptions({
          name,
          image: COMPUTER_IMAGE,
          botId: `warm-${slotId}`,
          spaceId: "warm-pool",
          homePath,
          controlToken: randomUUID(),
          dns: computerDns,
          displayMode: computerDisplayMode,
          displayIdleSec: computerDisplayIdleSec,
          botvaultUrl: computerBotvaultUrl,
        });
        const container = await docker.createContainer({
          ...options,
          Labels: { ...options.Labels, [WARM_POOL_LABEL]: "true" },
        });
        return { id: container.id };
      },
      removeStandby: async (containerId) => {
        await docker.getContainer(containerId).remove({ force: true });
      },
    });
    warmPool.start();
  }
  const port = Number(process.env.SUPERVISOR_PORT ?? 7091);
  const hostname = process.env.SUPERVISOR_HOST ?? "127.0.0.1";
  const server = serve({ fetch: supervisorApp.fetch, hostname, port }, () => {
    logger.info("supervisor listening", { "http.host": hostname, "http.port": port });
  });
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    if (warmPool) await warmPool.stop();
    await closeListeningServer(server);
    await logger.flush({ timeoutMs: 2_000 });
    process.exit(0);
  };
  process.once("SIGTERM", () => void shutdown());
  process.once("SIGINT", () => void shutdown());
  return server;
}

function closeListeningServer(server: {
  close(callback?: (err?: Error) => void): void;
  closeIdleConnections?: () => void;
}): Promise<void> {
  server.closeIdleConnections?.();
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  // A rejected startup keeps Node's default: the error is printed and the process exits.
  void startSupervisor();
}
