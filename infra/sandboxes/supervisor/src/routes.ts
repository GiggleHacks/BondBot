import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { boundedSandboxCommandTimeoutMs } from "@rakazo/core/node/sandbox-command";
import { getLogger } from "@rakazo/logging";
import { requestLogging } from "@rakazo/logging/hono";
import type Docker from "dockerode";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import { registerBrowserRoutes } from "./browser-routes.js";
import { computerControlEndpoint, controlDesktop, controlPreview } from "./computer-control.js";
import {
  computerBotvaultUrlMatches,
  computerDisplayModeMatches,
  computerIpv6SysctlsMatch,
  computerScreenGeometryMatches,
  screenGeometryForBot,
} from "./computer-display.js";
import { computerGpuMatches, resolveComputerGpu } from "./computer-gpu.js";
import { computerUsage } from "./computer-limits.js";
import {
  computerLocaleFields,
  computerLocaleMatches,
  resolveComputerLocale,
} from "./computer-locale.js";
import {
  assertComputerMountSources,
  COMPUTER_GID,
  COMPUTER_IMAGE,
  COMPUTER_UID,
  COMPUTER_USER,
  computerBridgeNameFor,
  computerBrowserProxyPacMatches,
  computerComputeGpusMatch,
  computerDnsMatches,
  computerHomeStorage,
  computerMountsMatch,
  computerNetworkNameFor,
  computerNetworkOwnerFor,
  containerCreateOptions,
  containerNameFor,
  containerNetworkName,
  controlPortPublicationMatches,
  homeVolumeMatches,
  hostComputerUser,
  resolveSpaceComputerLimit,
  screenPorts,
} from "./computer-spec.js";
import { computerSudoMatches } from "./computer-sudo.js";
import {
  computerBotvaultUrl,
  computerBrowserProxyPacUrl,
  computerComputeGpus,
  computerDisplayIdleSec,
  computerDisplayMode,
  computerDns,
  computerGoldenHome,
  computerGpu,
  computerMounts,
  controlViaLoopback,
  dataDir,
  docker,
  inspectSupervisorContainer,
  screenNetworkMode,
  supervisorToken,
} from "./context.js";
import { computerEgressMode, computerEgressReport, ensureComputerEgress } from "./egress.js";
import { applyContainerActions, observeContainer, runContainerCommand } from "./exec.js";
import { registerFileRoutes } from "./file-routes.js";
import { assertComputerHomeWritable } from "./home-ownership.js";
import { registerHomeSnapshotRoutes } from "./home-snapshot-routes.js";
import { seedHomeFromGolden } from "./home-snapshots.js";
import {
  assertBotHomePath,
  ComputerIdentityError,
  countSpaceContainers,
  findBotContainer,
  isRakazoContainer,
  managedContainer,
} from "./identity.js";
import { withBotLifecycleLock, withSpaceComputerLock } from "./locks.js";
import {
  computerNetworkName,
  ensureBotNetwork,
  inspectNetworkIfPresent,
  reclaimComputerNetwork,
  reconnectBotComputer,
  removeBotNetwork,
  removeUnusedComputerNetwork,
} from "./networks.js";
import { logRequestFailure } from "./request-failures.js";
import { limitSupervisorRequestBody } from "./request-limits.js";
import { registerScreenRoutes } from "./screen-routes.js";
import {
  computerScreenBoots,
  computerScreens,
  managedScreen,
  withComputerScreenLock,
} from "./screens.js";
import {
  assertRequestIdentity,
  attemptComputerControl,
  ComputerControlUnavailableError,
  clearComputerScreenRegistry,
  computerActionSchema,
  computerCommandEnv,
  controlHandlesActions,
  createComputerWithNameRetry,
  hasValidBearerToken,
  preferComputerControl,
  quiesceBrowserProfilesCommand,
  removeOwnedComputer,
  shouldReplayComputerActions,
} from "./supervisor-logic.js";
import { syncBotVpnGeoOnBoot, verifyBotVpnBeforeStart } from "./vpn-boot.js";
import { registerVpnRoutes } from "./vpn-routes.js";

const app = new Hono();

export { app as supervisorApp };

app.use("*", requestLogging(undefined, { quietWhenOk: ["/health"] }));

/** The bot, Space, and screen a request acts for, as the API sends them. */
function identityHeaders(c: Context) {
  return {
    botId: c.req.header("x-rakazo-bot-id"),
    spaceId: c.req.header("x-rakazo-space-id"),
    screenId: c.req.header("x-rakazo-screen-id"),
    screenLeaseId: c.req.header("x-rakazo-screen-lease-id"),
  };
}

/** The only paths that answer without the service token. */
export const SUPERVISOR_PUBLIC_PATHS: ReadonlySet<string> = new Set(["/health"]);

app.use("*", async (c, next) => {
  if (
    !SUPERVISOR_PUBLIC_PATHS.has(c.req.path) &&
    !hasValidBearerToken(c.req.header("authorization"), supervisorToken)
  ) {
    return c.json({ error: "unauthorized" }, 401);
  }
  await next();
});

app.get("/health", (c) => c.json({ ok: true, image: COMPUTER_IMAGE }));
app.get("/diagnostics/egress", (c) => c.text(computerEgressReport()));

registerVpnRoutes(app);

app.use("/computers", limitSupervisorRequestBody);
app.use("/computers/*", limitSupervisorRequestBody);

registerHomeSnapshotRoutes(app);
registerBrowserRoutes(app);
registerFileRoutes(app);
registerScreenRoutes(app);

app.post("/computers", async (c) => {
  const headers = identityHeaders(c);
  const body = z
    .object({
      botId: z.string().min(1),
      homePath: z.string().min(1),
      spaceId: z.string().min(1),
      ...computerLocaleFields,
    })
    .parse(await c.req.json());
  const locale = resolveComputerLocale(body);
  try {
    assertRequestIdentity(headers.botId, headers.spaceId, {
      botId: body.botId,
      spaceId: body.spaceId,
    });
    return await withBotLifecycleLock(body.botId, async () => {
      await ensureComputerEgress();
      const vpnGeo = await verifyBotVpnBeforeStart(body.botId);
      const disableIpv6 = computerEgressMode === "restricted";
      const screenGeometry = screenGeometryForBot(body.botId);
      // Docker resolves the render node anew on every start, so check it again now.
      const gpu = computerGpu && resolveComputerGpu();
      const runtimeInfo = await inspectSupervisorContainer();
      // A containerized supervisor's host paths (data directory, Docker socket) are known only now.
      assertComputerMountSources(
        computerMounts,
        (runtimeInfo?.Mounts ?? []).map((mount) => mount.Source),
      );
      const networkMode = computerNetworkName(body.botId, runtimeInfo);
      const networkOwner = computerNetworkOwnerFor(dataDir, runtimeInfo);
      const serviceHomePath = path.resolve(body.homePath);
      assertBotHomePath(serviceHomePath, body.botId);
      const hostUid = process.getuid?.();
      const hostGid = process.getgid?.();
      // The API normally creates the home. A non-root standalone supervisor may
      // do so as the same user, but a root supervisor must never create or chown
      // user-controlled paths at runtime; Compose data-init handles legacy data.
      if (hostUid !== 0) await mkdir(serviceHomePath, { recursive: true });
      const storage = await computerHomeStorage(
        serviceHomePath,
        dataDir,
        runtimeInfo,
        async () => (await docker.version()).ApiVersion,
      );
      const computerUser = runtimeInfo ? COMPUTER_USER : hostComputerUser(hostUid, hostGid);
      const existing = await findBotContainer(body.botId, body.spaceId);
      if (existing) {
        const info = await existing.inspect();
        const desired = await docker.getImage(COMPUTER_IMAGE).inspect();
        const controlPublishOk = controlPortPublicationMatches(
          info.HostConfig.PortBindings,
          controlViaLoopback,
        );
        const botNetwork =
          networkMode === computerNetworkNameFor(body.botId) ? networkMode : undefined;
        let endpoint = botNetwork ? info.NetworkSettings?.Networks?.[botNetwork] : undefined;
        let botNetworkInfo =
          botNetwork && (computerEgressMode === "restricted" || !info.State.Running)
            ? await inspectNetworkIfPresent(botNetwork)
            : undefined;
        // An IPv4-only network left by the daemon fallback outlives a crash (no
        // /stop to hand it back). Give it back here — the same safe removal the
        // stop path uses — so the reconnect below recreates it IPv6-first. On a
        // host without IPv6 this costs one failed dual-stack create plus the
        // IPv4 create per resume.
        let recreateForIpv6 = false;
        if (
          computerEgressMode !== "restricted" &&
          botNetwork &&
          endpoint &&
          !info.State.Running &&
          botNetworkInfo &&
          botNetworkInfo.EnableIPv6 !== true
        ) {
          await removeUnusedComputerNetwork(botNetwork, existing.id).catch((error) => {
            getLogger().error("computer network reclaim failed", error);
          });
          recreateForIpv6 = !(await inspectNetworkIfPresent(botNetwork));
          // A partial cleanup may have disconnected the computer yet left the
          // network in place; the cached endpoint would then still match the
          // surviving network and the resume would start with no attachment.
          // Re-read both and reconnect whenever the endpoint is absent or stale.
          endpoint = (await existing.inspect()).NetworkSettings?.Networks?.[botNetwork];
          botNetworkInfo = await inspectNetworkIfPresent(botNetwork);
        }
        // A stop gives the network back after disconnecting the computer, and a
        // network removed or recreated under a stopped computer leaves its endpoint
        // on the old network ID. Either way it rejoins the network before starting:
        // Docker would start it with no network, or not at all.
        const reconnect =
          Boolean(botNetwork) &&
          !info.State.Running &&
          (recreateForIpv6 || !endpoint || botNetworkInfo?.Id !== endpoint.NetworkID);
        // A network created while egress was open keeps a generic br-* bridge
        // the host ruleset does not match, so restricted mode must not resume a
        // computer on it — the replace path rekeys the network instead.
        const restrictedBridgeOk =
          !botNetwork ||
          reconnect ||
          computerEgressMode !== "restricted" ||
          botNetworkInfo?.Options?.["com.docker.network.bridge.name"] ===
            computerBridgeNameFor(body.botId);
        if (
          info.Image === desired.Id &&
          // A named-network container must also still be attached: a network
          // deleted mid-recreate leaves HostConfig.NetworkMode set while
          // NetworkSettings is empty, and resuming that yields no connectivity.
          (!networkMode ||
            (containerNetworkName(info) === networkMode &&
              (reconnect || Boolean(info.NetworkSettings?.Networks?.[networkMode])))) &&
          restrictedBridgeOk &&
          computerSudoMatches(info.HostConfig) &&
          info.Config.User === computerUser &&
          // DNS is fixed when a container is created, so a changed setting replaces it.
          computerDnsMatches(info.HostConfig.Dns, computerDns) &&
          // So are host mounts: an added, changed or removed one replaces the computer.
          computerMountsMatch(info, computerMounts) &&
          // So is the render node with its group.
          computerGpuMatches(info, gpu) &&
          // And GPUs: turning them on or off, or changing the count, replaces it too.
          computerComputeGpusMatch(info.HostConfig.DeviceRequests, computerComputeGpus) &&
          // So are the owner's time zone and language.
          computerLocaleMatches(info.Config.Env, locale) &&
          // And the bot browser's proxy auto-config.
          computerBrowserProxyPacMatches(info.Config.Env, computerBrowserProxyPacUrl) &&
          // Display lifecycle mode, botvault URL, per-bot screen geometry, and IPv6 sysctls.
          computerDisplayModeMatches(
            info.Config.Env,
            computerDisplayMode,
            computerDisplayIdleSec,
          ) &&
          computerBotvaultUrlMatches(info.Config.Env, computerBotvaultUrl) &&
          computerScreenGeometryMatches(info.Config.Env, screenGeometry) &&
          computerIpv6SysctlsMatch(info.HostConfig.Sysctls, disableIpv6) &&
          controlPublishOk &&
          (!storage.homeVolume || homeVolumeMatches(info.HostConfig.Mounts, storage.homeVolume)) &&
          // A computer that cannot rejoin its network is replaced below instead.
          (!reconnect ||
            (await reconnectBotComputer(existing, body.botId, networkOwner, Boolean(endpoint))))
        ) {
          const started = !info.State.Running;
          if (started) await existing.start();
          await syncBotVpnGeoOnBoot(body.botId, existing, vpnGeo);
          return c.json({
            id: existing.id,
            image: COMPUTER_IMAGE,
            resumed: true,
            started,
          });
        }
      }

      // Under a space cap, serialize count+create and incompatible replace (remove+create)
      // per space inside the bot lock. Replacements skip the admission check but still
      // take the lock so a temporary free slot cannot be stolen by another bot's create.
      // Lock order is always bot → space; never take a bot lock while holding a space lock.
      const spaceComputerLimit = resolveSpaceComputerLimit();
      const createComputer = async () => {
        if (!existing && spaceComputerLimit > 0) {
          const currentCount = await countSpaceContainers(body.spaceId);
          if (currentCount >= spaceComputerLimit) {
            return c.json(
              { error: `Computer limit reached for space (max: ${spaceComputerLimit})` },
              429,
            );
          }
        }

        // Existing containers with the current image already use the selected user.
        // Before replacing or creating a container, validate its home without
        // privileged filesystem mutations that could escape via concurrent renames.
        // Match hostComputerUser(): missing/root host identity falls back to 1000:1000.
        const effectiveUid =
          runtimeInfo || hostUid === undefined || hostGid === undefined || hostUid === 0
            ? COMPUTER_UID
            : hostUid;
        const effectiveGid =
          runtimeInfo || hostUid === undefined || hostGid === undefined || hostUid === 0
            ? COMPUTER_GID
            : hostGid;
        await seedHomeFromGolden(serviceHomePath, computerGoldenHome);
        await assertComputerHomeWritable(serviceHomePath, effectiveUid, effectiveGid);
        const name = containerNameFor(body.botId);
        const createdNetwork =
          screenNetworkMode === "internal"
            ? undefined
            : await ensureBotNetwork(body.botId, networkOwner);
        const options = containerCreateOptions({
          name,
          image: COMPUTER_IMAGE,
          botId: body.botId,
          spaceId: body.spaceId,
          ...storage,
          user: computerUser,
          networkMode,
          controlToken: randomUUID(),
          publishControlPort: controlViaLoopback,
          dns: computerDns,
          mounts: computerMounts,
          gpu,
          computeGpus: computerComputeGpus,
          browserProxyPacUrl: computerBrowserProxyPacUrl,
          locale,
          displayMode: computerDisplayMode,
          displayIdleSec: computerDisplayIdleSec,
          botvaultUrl: computerBotvaultUrl,
          screenGeometry,
          disableIpv6,
        });
        let container: Docker.Container | undefined;
        const removeNamedComputer = () =>
          removeOwnedComputer(
            docker.getContainer(name),
            (id) => docker.getContainer(id).remove({ force: true }),
            (info) => isRakazoContainer(info, body.botId, body.spaceId),
            (id) => clearComputerScreenRegistry(computerScreens, computerScreenBoots, id),
          );
        try {
          if (existing) {
            await withComputerScreenLock(existing.id, async () => {
              try {
                await existing.remove({ force: true });
              } catch (error) {
                if (!(await removeNamedComputer())) {
                  throw new Error("Failed to remove existing computer; name fallback failed", {
                    cause: error,
                  });
                }
              }
              clearComputerScreenRegistry(computerScreens, computerScreenBoots, existing.id);
            });
          }
          container = await createComputerWithNameRetry(
            () => docker.createContainer(options),
            removeNamedComputer,
          );
          await container.start();
          await syncBotVpnGeoOnBoot(body.botId, container, vpnGeo);
        } catch (error) {
          // Never force removal: a lost start response may hide a running computer.
          // Docker also refuses network removal while any endpoint is attached.
          await container?.remove().catch(() => undefined);
          await createdNetwork?.remove().catch(() => undefined);
          throw error;
        }
        return c.json({
          id: container.id,
          image: COMPUTER_IMAGE,
          resumed: false,
        });
      };

      if (spaceComputerLimit > 0) {
        return await withSpaceComputerLock(body.spaceId, createComputer);
      }
      return await createComputer();
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logRequestFailure(error);
    return c.json({ error: message }, 500);
  }
});

app.get("/computers/:id", async (c) => {
  const headers = identityHeaders(c);
  const id = c.req.param("id");
  try {
    const { info } = await managedContainer(id, headers.botId, headers.spaceId);
    return c.json({
      id,
      running: Boolean(info.State.Running),
      image: info.Config.Image,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logRequestFailure(error);
    return c.json({ error: message }, 404);
  }
});

app.get("/computers/:id/stats", async (c) => {
  const headers = identityHeaders(c);
  try {
    const { container, info } = await managedContainer(
      c.req.param("id"),
      headers.botId,
      headers.spaceId,
    );
    if (!info.State.Running) return c.json({ stats: null });
    // Not one-shot: Docker then samples twice, which the processor figure needs.
    const reading = await container.stats({ stream: false });
    return c.json({ stats: computerUsage(reading, info.HostConfig?.NanoCpus) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logRequestFailure(error);
    return c.json({ error: message }, 404);
  }
});

const EXEC_KEEP_ALIVE_MS = 15_000;

app.post("/computers/:id/exec", async (c) => {
  const headers = identityHeaders(c);
  const id = c.req.param("id");
  const body = z
    .object({
      argv: z.array(z.string()),
      cwd: z.string().optional(),
      env: z.record(z.string(), z.string()).optional(),
      timeoutMs: z.number().int().positive().optional(),
    })
    .parse(await c.req.json());
  const timeoutMs = boundedSandboxCommandTimeoutMs(body.timeoutMs);
  let container: Docker.Container;
  let layout: ReturnType<typeof screenPorts> | undefined;
  try {
    const managed = await managedContainer(id, headers.botId, headers.spaceId);
    // Docker would fail the exec inside the stream; answer up front so the caller can boot it.
    if (!managed.info.State.Running) return c.json({ error: "computer is not running" }, 409);
    container = managed.container;
    const screenId = headers.screenId || headers.botId || id;
    // Only the bot's own screen: without one, a graphical command fails instead of using another's.
    const screenIndex = computerScreens.get(id)?.get(screenId)?.index;
    layout = screenIndex === undefined ? undefined : screenPorts(screenIndex);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logRequestFailure(error);
    return c.json({ stdout: "", stderr: message, code: 1 }, 200);
  }
  const encoder = new TextEncoder();
  let stopKeepAlive = () => {};
  const stream = new ReadableStream({
    // A caller that stops reading may leave a stuck command running; its keep-alive ends now.
    cancel() {
      stopKeepAlive();
    },
    async start(controller) {
      let closed = false;
      const send = (event: {
        type: "stdout" | "stderr" | "exit";
        data?: string;
        code?: number;
      }) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          closed = true;
        }
      };
      // A silent command sends nothing for minutes, and the caller's HTTP client drops a
      // response that stays quiet for 5 minutes. Readers skip blank lines.
      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode("\n"));
        } catch {
          stopKeepAlive();
        }
      }, EXEC_KEEP_ALIVE_MS);
      stopKeepAlive = () => {
        closed = true;
        clearInterval(keepAlive);
      };
      try {
        let streamedStderr = "";
        const result = await runContainerCommand(
          container,
          body.argv.length ? body.argv : ["/bin/echo", "ready"],
          {
            workingDir: body.cwd ?? "/home/rakazo",
            env: [
              ...computerCommandEnv(layout),
              ...Object.entries(body.env ?? {}).map(([k, v]) => `${k}=${v}`),
            ],
            timeoutMs,
            onOutput: (chunk) => {
              if (!chunk.data) return;
              if (chunk.stream === "stderr") streamedStderr += chunk.data;
              send({ type: chunk.stream, data: chunk.data });
            },
          },
        );
        const timeoutNote = `command timed out after ${timeoutMs} ms\n`;
        if (result.stderr.startsWith(streamedStderr)) {
          const extra = result.stderr.slice(streamedStderr.length);
          if (extra) send({ type: "stderr", data: extra });
        } else if (result.stderr.endsWith(timeoutNote) && !streamedStderr.endsWith(timeoutNote)) {
          send({ type: "stderr", data: timeoutNote });
        }
        send({ type: "exit", code: result.code });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        send({ type: "stderr", data: message });
        send({ type: "exit", code: 1 });
      } finally {
        stopKeepAlive();
        try {
          controller.close();
        } catch {
          // The client already went away.
        }
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
});

app.get("/computers/:id/preview", async (c) => {
  const headers = identityHeaders(c);
  const width = Math.max(
    64,
    Math.min(Number(c.req.query("w") ?? c.req.query("width") ?? "480") || 480, 1920),
  );
  const quality = Math.max(
    10,
    Math.min(Number(c.req.query("q") ?? c.req.query("quality") ?? "65") || 65, 95),
  );
  try {
    const { info, layout } = await managedScreen(
      c.req.param("id"),
      headers.botId,
      headers.spaceId,
      headers.screenId,
      headers.screenLeaseId,
      false,
      true,
    );
    const control = computerControlEndpoint(info);
    if (!control) return c.json({ error: "computer preview unavailable" }, 503);
    const preview = await controlPreview(control, {
      display: layout.display,
      width,
      quality,
    });
    if (preview === "sleeping") return c.body(null, 204);
    if (!preview) return c.json({ error: "computer preview unavailable" }, 503);
    return new Response(new Uint8Array(preview.bytes), {
      status: 200,
      headers: {
        "content-type": "image/jpeg",
        "cache-control": "no-store",
        "x-preview-width": String(preview.width),
        "x-preview-height": String(preview.height),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logRequestFailure(error);
    return c.json({ error: message }, 500);
  }
});

app.post("/computers/:id/observe", async (c) => {
  const headers = identityHeaders(c);
  let format: "png" | "jpeg" | undefined;
  let quality: number | undefined;
  try {
    const raw = await c.req.text();
    if (raw.trim()) {
      const parsed = z
        .object({
          format: z.enum(["png", "jpeg"]).optional(),
          quality: z.number().int().min(10).max(95).optional(),
        })
        .safeParse(JSON.parse(raw));
      if (parsed.success) {
        format = parsed.data.format;
        quality = parsed.data.quality;
      }
    }
  } catch {
    // Empty or non-JSON body defaults to PNG observation.
  }
  const desktopOptions = format || quality !== undefined ? { format, quality } : undefined;
  try {
    let screen = await managedScreen(
      c.req.param("id"),
      headers.botId,
      headers.spaceId,
      headers.screenId,
      headers.screenLeaseId,
      true,
      true,
    );
    const callControl = async (target: typeof screen) => {
      const control = computerControlEndpoint(target.info);
      if (!control) return undefined;
      const result = await controlDesktop(
        control,
        [],
        target.layout.display,
        target.browserProfile,
        true,
        0,
        desktopOptions,
      );
      if (!result.observation) throw new Error("computer control returned no observation");
      return result.observation;
    };
    const observation = await preferComputerControl(
      async () => {
        try {
          const direct = await callControl(screen);
          if (direct !== undefined) return direct;
        } catch (error) {
          if (screen.reused && error instanceof ComputerControlUnavailableError) {
            screen = await managedScreen(
              c.req.param("id"),
              headers.botId,
              headers.spaceId,
              headers.screenId,
              headers.screenLeaseId,
              true,
              false,
            );
            const retried = await callControl(screen);
            if (retried !== undefined) return retried;
          }
          throw error;
        }
        throw new ComputerControlUnavailableError("computer control endpoint unavailable");
      },
      () => observeContainer(screen.container, screen.layout.display),
    );
    return c.json(observation);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logRequestFailure(error);
    return c.json({ error: message }, 500);
  }
});

app.post("/computers/:id/actions", async (c) => {
  const headers = identityHeaders(c);
  const body = z
    .object({
      actions: z.array(computerActionSchema).max(24),
      observe: z.boolean().optional(),
      settleMs: z.number().min(0).max(5_000).optional(),
      format: z.enum(["png", "jpeg"]).optional(),
      quality: z.number().int().min(10).max(95).optional(),
    })
    .parse(await c.req.json());
  const desktopOptions =
    body.format || body.quality !== undefined
      ? { format: body.format, quality: body.quality }
      : undefined;
  try {
    let screen = await managedScreen(
      c.req.param("id"),
      headers.botId,
      headers.spaceId,
      headers.screenId,
      headers.screenLeaseId,
      true,
      true,
    );
    const runControl = (target: typeof screen) => {
      const endpoint = computerControlEndpoint(target.info);
      const control =
        endpoint && controlHandlesActions(target.info.Config.Labels, body.actions)
          ? endpoint
          : undefined;
      return attemptComputerControl(
        control
          ? () =>
              controlDesktop(
                control,
                body.actions,
                target.layout.display,
                target.browserProfile,
                body.observe !== false,
                body.settleMs ?? 0,
                desktopOptions,
              )
          : undefined,
      );
    };
    let attempt = await runControl(screen);
    if (screen.reused && attempt.status === "unavailable") {
      screen = await managedScreen(
        c.req.param("id"),
        headers.botId,
        headers.spaceId,
        headers.screenId,
        headers.screenLeaseId,
        true,
        false,
      );
      attempt = await runControl(screen);
    }
    if (attempt.status === "failed") throw attempt.error;
    const controlResult = attempt.status === "ok" ? attempt.value : undefined;
    if (shouldReplayComputerActions(attempt) && body.actions.length)
      await applyContainerActions(
        screen.container,
        body.actions,
        screen.layout.display,
        screen.browserProfile,
      );
    if (shouldReplayComputerActions(attempt) && body.settleMs)
      await new Promise((resolve) => setTimeout(resolve, body.settleMs));
    return c.json({
      completed: controlResult?.completed ?? body.actions.length,
      ...(body.observe === false
        ? {}
        : {
            observation:
              controlResult?.observation ??
              (await observeContainer(screen.container, screen.layout.display)),
          }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logRequestFailure(error);
    return c.json({ error: message }, 500);
  }
});

const KILL_WAIT_ATTEMPTS = 30;
const KILL_WAIT_MS = 1_000;

/** A container too starved to exit when asked is killed, so a stop always ends it. */
async function stopOrKill(container: Docker.Container): Promise<void> {
  try {
    await container.stop();
  } catch (error) {
    await container.kill().catch(() => undefined);
    for (let attempt = 0; attempt < KILL_WAIT_ATTEMPTS; attempt += 1) {
      if (!(await container.inspect()).State.Running) return;
      await new Promise((resolve) => setTimeout(resolve, KILL_WAIT_MS));
    }
    throw error;
  }
}

app.post("/computers/:id/stop", async (c) => {
  const id = c.req.param("id");
  const { botId, spaceId } = identityHeaders(c);
  try {
    const { container } = await managedContainer(id, botId, spaceId);
    // The caller gave up on what is running: the computer may be unable to run the checkpoint.
    const discardUnsaved = c.req.header("x-rakazo-discard-unsaved") === "1";
    if (discardUnsaved) {
      // A screen command on a stuck computer can hold the screen lock forever, so this stop
      // does not wait for it. Stopping the container ends that command and frees the lock.
      if ((await container.inspect()).State.Running) await stopOrKill(container);
      clearComputerScreenRegistry(computerScreens, computerScreenBoots, id);
    } else
      await withComputerScreenLock(id, async () => {
        const info = await container.inspect();
        if (info.State.Running) {
          try {
            // Every profile on the home volume, not only screens still held in memory.
            const checkpoint = await runContainerCommand(container, [
              "bash",
              "-c",
              quiesceBrowserProfilesCommand(),
            ]);
            if (checkpoint.code !== 0)
              throw new Error(checkpoint.stderr || "bot browsers failed to stop");
          } finally {
            // Failed profiles remain on the durable home for recovery after restart.
            await stopOrKill(container);
            clearComputerScreenRegistry(computerScreens, computerScreenBoots, id);
          }
        }
        clearComputerScreenRegistry(computerScreens, computerScreenBoots, id);
      });
    if (botId && screenNetworkMode !== "internal") {
      await reclaimComputerNetwork(container, botId).catch((error) => {
        getLogger().error("computer network reclaim failed", error);
      });
    }
    return c.json({ ok: true });
  } catch (error) {
    if (error instanceof ComputerIdentityError)
      return c.json({ error: "invalid computer identity" }, 403);
    if (error && typeof error === "object" && "statusCode" in error && error.statusCode === 404)
      return c.json({ error: "computer not found" }, 404);
    logRequestFailure(error);
    return c.json({ error: "computer failed to stop" }, 500);
  }
});

app.delete("/computers/:id", async (c) => {
  const id = c.req.param("id");
  const { botId, spaceId } = identityHeaders(c);
  try {
    if (!botId) throw new Error("missing computer identity");
    return await withBotLifecycleLock(botId, async () => {
      const { container } = await managedContainer(id, botId, spaceId);
      await withComputerScreenLock(id, async () => {
        await container.remove({ force: true }).catch((error) => {
          // Already gone is deleted; any other failure may leave the computer running.
          if ((error as { statusCode?: number })?.statusCode !== 404) throw error;
        });
        clearComputerScreenRegistry(computerScreens, computerScreenBoots, id);
      });
      if (screenNetworkMode !== "internal") {
        await removeBotNetwork(botId);
      }
      // The VPN policy stays: a replaced computer comes back on the same home's bridge and must
      // keep its kill switch. Removing the bot clears it (apps/api/src/bots/bot-removal.ts).
      return c.json({ ok: true });
    });
  } catch (error) {
    if (error instanceof ComputerIdentityError)
      return c.json({ error: "invalid computer identity" }, 403);
    if ((error as { statusCode?: number })?.statusCode === 404)
      return c.json({ error: "computer not found" }, 404);
    logRequestFailure(error);
    return c.json({ error: "computer failed to delete" }, 500);
  }
});
