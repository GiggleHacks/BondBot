import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { screenPorts, screenUrlWithToken, xdotoolCommand } from "./computer-spec.js";
import { runContainerCommand } from "./exec.js";
import { ComputerIdentityError, managedContainer } from "./identity.js";
import { publishedScreenUrl } from "./readiness.js";
import { logRequestFailure } from "./request-failures.js";
import {
  computerScreenBoots,
  computerScreens,
  ensureManagedScreen,
  managedScreen,
  setInteractiveScreen,
  withComputerScreenLock,
} from "./screens.js";
import {
  completeWarmReleasedScreen,
  computerCommandEnv,
  currentComputerScreens,
  interactiveScreenCommand,
  normalizeWorkspaceRelative,
  releaseAssignedScreen,
  screenReleaseStopCommand,
  stopExtraScreenCommand,
  teardownReleasedScreen,
  terminalCommand,
  toSandboxInput,
  workspaceTarget,
} from "./supervisor-logic.js";

function identityHeaders(c: Context) {
  return {
    botId: c.req.header("x-rakazo-bot-id"),
    spaceId: c.req.header("x-rakazo-space-id"),
    screenId: c.req.header("x-rakazo-screen-id"),
    screenLeaseId: c.req.header("x-rakazo-screen-lease-id"),
  };
}

class TerminalControlReleasedError extends Error {}

export function registerScreenRoutes(app: Hono): void {
  app.get("/computers/:id/screen", async (c) => {
    const headers = identityHeaders(c);
    const id = c.req.param("id");
    try {
      const { container, info, layout, viewToken } = await managedScreen(
        id,
        headers.botId,
        headers.spaceId,
        headers.screenId,
        headers.screenLeaseId,
        false,
      );
      const screenUrl = await publishedScreenUrl(container, info, layout.viewPort);
      return c.redirect(screenUrlWithToken(screenUrl, viewToken));
    } catch (error) {
      logRequestFailure(error);
      return c.json({ error: "computer not found" }, 404);
    }
  });

  app.post("/computers/:id/screen-mode", async (c) => {
    const body = z
      .object({
        interactive: z.boolean(),
        controlToken: z
          .string()
          .regex(/^[A-Za-z0-9_-]{1,128}$/)
          .optional(),
        revokeControl: z.boolean().optional(),
      })
      .refine((value) => !value.interactive || value.controlToken, {
        message: "interactive screen requires a control token",
      })
      .parse(await c.req.json());
    try {
      const id = c.req.param("id");
      const { botId, spaceId, screenId, screenLeaseId } = identityHeaders(c);
      const { container, info } = await managedContainer(id, botId, spaceId);
      const { layout, viewToken } = await withComputerScreenLock(id, async () => {
        const screen = await ensureManagedScreen(
          id,
          container,
          botId,
          screenId,
          screenLeaseId,
          !body.interactive && body.revokeControl === false,
        );
        if (body.interactive || body.revokeControl !== false) {
          const changed = await setInteractiveScreen(
            container,
            body.interactive,
            body.controlToken,
            screen.layout,
          );
          const slot = computerScreens.get(id)?.get(screen.screenKey);
          if (slot && changed) {
            if (body.interactive) {
              slot.controlled = true;
              slot.controlToken = body.controlToken;
            } else {
              delete slot.controlled;
              delete slot.controlToken;
              if (slot.idleAt !== undefined) slot.idleAt = Date.now();
            }
          }
        }
        return screen;
      });
      const screenUrl = await publishedScreenUrl(
        container,
        info,
        body.interactive ? layout.controlPort : layout.viewPort,
      );
      return c.json({
        screenUrl: screenUrlWithToken(screenUrl, body.interactive ? body.controlToken! : viewToken),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logRequestFailure(error);
      return c.json({ error: message }, 400);
    }
  });

  app.post("/computers/:id/terminal", async (c) => {
    const body = z
      .object({
        controlToken: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
        cwd: z.string().max(4096).default(""),
      })
      .parse(await c.req.json());
    try {
      const id = c.req.param("id");
      const { botId, spaceId, screenId, screenLeaseId } = identityHeaders(c);
      const { container, info } = await managedContainer(id, botId, spaceId);
      const cwd = workspaceTarget(normalizeWorkspaceRelative(body.cwd));
      const terminalToken = randomUUID();
      const layout = await withComputerScreenLock(id, async () => {
        const screen = await ensureManagedScreen(
          id,
          container,
          botId,
          screenId,
          screenLeaseId,
          false,
        );
        const result = await runContainerCommand(
          container,
          [
            "bash",
            "-c",
            terminalCommand(body.controlToken, terminalToken, cwd, undefined, screen.layout),
          ],
          { env: computerCommandEnv(screen.layout) },
        );
        if (result.code === 75) throw new TerminalControlReleasedError();
        if (result.code !== 0) throw new Error(result.stderr || "terminal failed to start");
        return screen.layout;
      });
      const screenUrl = await publishedScreenUrl(container, info, layout.controlPort);
      return c.json({ terminalUrl: screenUrlWithToken(screenUrl, terminalToken) });
    } catch (error) {
      if (error instanceof TerminalControlReleasedError) {
        return c.json({ error: "screen control is not active" }, 409);
      }
      const message = error instanceof Error ? error.message : String(error);
      logRequestFailure(error);
      return c.json({ error: message }, 400);
    }
  });

  app.post("/computers/:id/input", async (c) => {
    const headers = identityHeaders(c);
    const id = c.req.param("id");
    const body = z
      .object({
        input: z.object({
          kind: z.enum(["key", "pointer", "clipboard"]),
          key: z.string().optional(),
          modifiers: z.array(z.string()).optional(),
          x: z.number().optional(),
          y: z.number().optional(),
          button: z.enum(["left", "right"]).optional(),
          type: z.enum(["move", "down", "up", "click"]).optional(),
          text: z.string().optional(),
        }),
        leaseId: z.string().optional(),
      })
      .parse(await c.req.json());
    const input = toSandboxInput(body.input);
    try {
      const { container, layout } = await managedScreen(
        id,
        headers.botId,
        headers.spaceId,
        headers.screenId,
        headers.screenLeaseId,
      );
      const result = await runContainerCommand(container, [
        "env",
        `DISPLAY=${layout.display}`,
        ...xdotoolCommand(input),
      ]);
      if (result.code !== 0) {
        return c.json({ ok: false, error: "input failed" }, 500);
      }
      return c.json({ ok: true, leaseId: body.leaseId ?? null });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logRequestFailure(error);
      return c.json({ ok: false, error: message }, 500);
    }
  });

  app.delete("/computers/:id/screen", async (c) => {
    const headers = identityHeaders(c);
    // A later exec 404 ("no such exec") is a failed stop, not a missing computer.
    let containerFound = false;
    try {
      const id = c.req.param("id");
      const { container } = await managedContainer(id, headers.botId, headers.spaceId);
      containerFound = true;
      const screenId = headers.screenId || headers.botId || id;
      const cancelRunWork = c.req.header("x-rakazo-cancel-run-work") === "1";
      const keepScreenWarm = c.req.header("x-rakazo-preserve-screen") === "1" && !cancelRunWork;
      const screenLeaseId = headers.screenLeaseId;
      await withComputerScreenLock(id, async () => {
        const info = await container.inspect();
        const assigned = currentComputerScreens(
          computerScreens,
          computerScreenBoots,
          id,
          info.State?.StartedAt,
        );
        const index = assigned
          ? releaseAssignedScreen(assigned, screenId, screenLeaseId)
          : undefined;
        if (keepScreenWarm) {
          if (assigned && index !== undefined) {
            let controlReleased = false;
            try {
              const control = await runContainerCommand(container, [
                "bash",
                "-c",
                interactiveScreenCommand(false, undefined, screenPorts(index)),
              ]);
              controlReleased = control.code === 0;
            } catch {
              // If revocation is uncertain, full teardown is safer than retaining control.
            }
            if (controlReleased) {
              completeWarmReleasedScreen(assigned, screenId, index, Date.now());
            } else {
              await teardownReleasedScreen(assigned, screenId, index, () =>
                runContainerCommand(container, [
                  "bash",
                  "-c",
                  stopExtraScreenCommand(index, screenId),
                ]),
              );
            }
          }
        } else {
          const stop = screenReleaseStopCommand(index, {
            hasRegistry: Boolean(assigned),
            cancelRunWork,
            screenId,
          });
          if (assigned && index !== undefined) {
            await teardownReleasedScreen(
              assigned,
              screenId,
              index,
              () => runContainerCommand(container, ["bash", "-c", stop]),
              { retainBrowser: !cancelRunWork },
            );
          } else if (stop) {
            const result = await runContainerCommand(container, ["bash", "-c", stop]);
            if (result.code !== 0) {
              throw new Error(result.stderr || "computer screen failed to stop");
            }
          }
        }
      });
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof ComputerIdentityError)
        return c.json({ error: "invalid computer identity" }, 403);
      if (
        !containerFound &&
        error &&
        typeof error === "object" &&
        "statusCode" in error &&
        error.statusCode === 404
      )
        return c.json({ error: "computer not found" }, 404);
      const message = error instanceof Error ? error.message : String(error);
      logRequestFailure(error);
      return c.json({ error: message || "computer screen failed to stop" }, 500);
    }
  });
}
