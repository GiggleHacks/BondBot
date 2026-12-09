import path from "node:path";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { containerNameFor } from "./computer-spec.js";
import { dataDir, docker } from "./context.js";
import {
  createHomeSnapshot,
  deleteHomeSnapshot,
  HomeSnapshotError,
  listHomeSnapshots,
  restoreHomeSnapshot,
} from "./home-snapshots.js";
import { assertBotHomePath } from "./identity.js";
import { withBotLifecycleLock } from "./locks.js";
import { logRequestFailure } from "./request-failures.js";
import { assertRequestIdentity } from "./supervisor-logic.js";

function identityBotHeaders(c: Context) {
  return {
    botId: c.req.header("x-rakazo-bot-id"),
    spaceId: c.req.header("x-rakazo-space-id"),
  };
}

function resolveSnapshotHomePath(botId: string, requestedHomePath?: string): string {
  const resolved = requestedHomePath
    ? path.resolve(requestedHomePath)
    : path.resolve(dataDir, "homes", botId);
  assertBotHomePath(resolved, botId);
  return resolved;
}

function snapshotErrorResponse(c: Context, error: unknown) {
  if (error instanceof HomeSnapshotError) {
    const status = error.status === 404 ? 404 : error.status === 409 ? 409 : 400;
    return c.json({ error: error.message }, status);
  }
  const message = error instanceof Error ? error.message : String(error);
  logRequestFailure(error);
  return c.json({ error: message }, 500);
}

async function optionalJson(c: Context): Promise<Record<string, unknown>> {
  try {
    const text = await c.req.text();
    if (!text.trim()) return {};
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    throw new HomeSnapshotError(400, "invalid JSON payload");
  }
}

export function registerHomeSnapshotRoutes(app: Hono): void {
  app.get("/computers/:botId/snapshots", async (c) => {
    const botId = c.req.param("botId");
    const headers = identityBotHeaders(c);
    try {
      assertRequestIdentity(headers.botId, headers.spaceId, {
        botId,
        spaceId: headers.spaceId ?? "",
      });
      const snapshots = await listHomeSnapshots(dataDir, botId);
      return c.json({ botId, snapshots });
    } catch (error) {
      return snapshotErrorResponse(c, error);
    }
  });

  app.post("/computers/:botId/snapshots", async (c) => {
    const botId = c.req.param("botId");
    const headers = identityBotHeaders(c);
    try {
      assertRequestIdentity(headers.botId, headers.spaceId, {
        botId,
        spaceId: headers.spaceId ?? "",
      });
      const parsed = z
        .object({
          name: z.string().min(1).max(64).optional(),
          homePath: z.string().min(1).optional(),
          excludeBrowserProfile: z.boolean().optional(),
        })
        .safeParse(await optionalJson(c));
      if (!parsed.success) {
        return c.json({ error: "invalid snapshot create payload" }, 400);
      }
      const homePath = resolveSnapshotHomePath(botId, parsed.data.homePath);
      const snapshot = await withBotLifecycleLock(botId, () =>
        createHomeSnapshot(dataDir, botId, homePath, parsed.data.name, {
          excludeBrowserProfile: parsed.data.excludeBrowserProfile,
        }),
      );
      return c.json({ botId, snapshot }, 201);
    } catch (error) {
      return snapshotErrorResponse(c, error);
    }
  });

  app.delete("/computers/:botId/snapshots/:name", async (c) => {
    const botId = c.req.param("botId");
    const name = c.req.param("name");
    const headers = identityBotHeaders(c);
    try {
      assertRequestIdentity(headers.botId, headers.spaceId, {
        botId,
        spaceId: headers.spaceId ?? "",
      });
      await withBotLifecycleLock(botId, () => deleteHomeSnapshot(dataDir, botId, name));
      return c.json({ ok: true, deleted: name });
    } catch (error) {
      return snapshotErrorResponse(c, error);
    }
  });

  app.post("/computers/:botId/snapshots/:name/restore", async (c) => {
    const botId = c.req.param("botId");
    const name = c.req.param("name");
    const headers = identityBotHeaders(c);
    try {
      assertRequestIdentity(headers.botId, headers.spaceId, {
        botId,
        spaceId: headers.spaceId ?? "",
      });
      const parsed = z
        .object({
          homePath: z.string().min(1).optional(),
          preserveBrowserProfile: z.boolean().optional(),
        })
        .safeParse(await optionalJson(c));
      if (!parsed.success) {
        return c.json({ error: "invalid snapshot restore payload" }, 400);
      }
      const homePath = resolveSnapshotHomePath(botId, parsed.data.homePath);
      const result = await withBotLifecycleLock(botId, async () => {
        try {
          const info = await docker.getContainer(containerNameFor(botId)).inspect();
          if (info.State?.Running) {
            throw new HomeSnapshotError(409, "stop the computer before restoring a home snapshot");
          }
        } catch (error) {
          if (error instanceof HomeSnapshotError) throw error;
          // Container absent or unreachable: safe to restore offline home directory.
        }
        return restoreHomeSnapshot(dataDir, botId, homePath, name, {
          preserveBrowserProfile: parsed.data.preserveBrowserProfile,
        });
      });
      return c.json({ ok: true, botId, ...result });
    } catch (error) {
      return snapshotErrorResponse(c, error);
    }
  });
}
