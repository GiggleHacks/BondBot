import type { ArtifactStore } from "@rakazo/adapter-kit";
import { createAdapterContext } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import { isStepScreenshotMimeType } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  createGroupRepos,
  createRepos,
  HIDDEN_ARTIFACT_MIME_TYPES,
  IsolationError,
  memberVisibleWhere,
  runAsTenant,
} from "@rakazo/db";
import { bestEffort, getLogger } from "@rakazo/logging";
import type { Context, Hono } from "hono";
import type { LargeUploadDeps } from "../content/large-uploads.js";
import {
  appendLargeUpload,
  cancelLargeUpload,
  completeLargeUpload,
  startLargeUpload,
  sweepLargeUploads,
  UploadOffsetError,
} from "../content/large-uploads.js";
import type { AppEnv } from "../env.js";
import { assertShownThread } from "../threads/chat-moved.js";
import { mountDesktopDownloadRoutes } from "./desktop-downloads.js";
import { startHourlySweep } from "./hourly-sweep.js";
import { requestBodyLimit } from "./request-body-limit.js";
import { crossSiteCookieGet, crossSiteCookieRequest } from "./rpc-route.js";

type SessionActor = (request: Request, spaceId?: string | null) => Promise<Actor | null>;

type FileRouteDeps = {
  prisma: PrismaClient;
  artifacts: ArtifactStore;
  events?: Pick<ThreadEvents, "publishSpaceChange">;
  env: Pick<AppEnv, "dataDir" | "maxLargeUploadSizeBytes" | "uploadMinFreeBytes"> &
    Parameters<typeof crossSiteCookieRequest>[1];
};

/** Routes that carry raw file bytes: desktop installers, large uploads and large downloads. */
export function mountFileRoutes(app: Hono, deps: FileRouteDeps, sessionActor: SessionActor) {
  mountDesktopDownloadRoutes(app, deps.env.dataDir, sessionActor);
  mountUploadRoutes(app, deps, sessionActor);
}

const STATUS = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE_CONTENT: 422,
  TOO_MANY_REQUESTS: 429,
  SERVICE_UNAVAILABLE: 503,
} as const;

export function mountUploadRoutes(app: Hono, deps: FileRouteDeps, sessionActor: SessionActor) {
  const repos = createRepos(deps.prisma);
  const groupRepos = createGroupRepos(deps.prisma);
  const uploads: LargeUploadDeps = {
    prisma: deps.prisma,
    artifacts: deps.artifacts,
    dataDir: deps.env.dataDir,
    maxBytes: deps.env.maxLargeUploadSizeBytes ?? 0,
    minFreeBytes: deps.env.uploadMinFreeBytes ?? 0,
  };

  // The timer does not hold the process open, and a sweep cut short only leaves files for the next.
  if (uploads.maxBytes > 0) {
    startHourlySweep(
      () => sweepLargeUploads(uploads),
      (error) => getLogger().error("large upload sweep failed", error),
    );
  }

  const asMember =
    (work: (c: Context, actor: Actor) => Promise<Response>) => async (c: Context) => {
      if (
        c.req.method === "GET"
          ? crossSiteCookieGet(c.req.raw, deps.env)
          : crossSiteCookieRequest(c.req.raw, deps.env)
      )
        return c.json({ error: "Request origin is not allowed." }, 403);
      // A download is a plain browser request, which carries no Space header.
      const actor = await sessionActor(c.req.raw, c.req.query("spaceId"));
      if (!actor) return c.json({ error: "Unauthorized" }, 401);
      try {
        return await runAsTenant(actor, () => work(c, actor));
      } catch (error) {
        if (error instanceof UploadOffsetError)
          return c.json({ error: error.message, offset: error.offset }, 409);
        if (error instanceof ClientError)
          return c.json({ error: error.message }, STATUS[error.kind]);
        if (error instanceof IsolationError || (error as NodeJS.ErrnoException)?.code === "ENOENT")
          return c.json({ error: "Not found" }, 404);
        throw error;
      }
    };

  // Starting an upload sends a few hundred bytes of details; the pieces go to another route.
  app.use("/api/uploads", requestBodyLimit(64 * 1024));
  app.post(
    "/api/uploads",
    asMember(async (c, actor) => {
      let input: Record<string, unknown> | null = null;
      try {
        input = await c.req.json<Record<string, unknown>>();
      } catch (error) {
        // A body that is not JSON is refused below like an empty one.
        if (!(error instanceof SyntaxError)) throw error;
      }
      const text = (value: unknown) => (typeof value === "string" ? value : "");
      const groupId = text(input?.groupId) || undefined;
      const owner = groupId
        ? await groupRepos.getGroupTarget(actor, groupId)
        : await repos.getBot(actor, text(input?.botId));
      const botId = "members" in owner ? owner.members[0]?.bot.id : owner.id;
      if (!botId) throw new IsolationError();
      assertShownThread(
        { threadId: owner.thread?.id ?? "" },
        text(input?.expectedThreadId) || undefined,
      );
      return c.json(
        await startLargeUpload(uploads, actor, {
          botId,
          groupId,
          name: text(input?.name),
          mimeType: text(input?.mimeType),
          size: typeof input?.size === "number" ? input.size : 0,
          clientNonce: text(input?.clientNonce),
        }),
      );
    }),
  );

  app.patch(
    "/api/uploads/:id",
    asMember(async (c, actor) => {
      const header = c.req.header("upload-offset") ?? "";
      const body = c.req.raw.body;
      if (!/^\d+$/.test(header) || !body)
        throw new ClientError("BAD_REQUEST", "Upload piece is missing");
      return c.json(
        await appendLargeUpload(uploads, actor, c.req.param("id")!, Number(header), body),
      );
    }),
  );

  app.post(
    "/api/uploads/:id/complete",
    asMember(async (c, actor) => {
      const result = await completeLargeUpload(uploads, actor, c.req.param("id")!);
      await bestEffort(
        "artifacts space change signal",
        deps.events?.publishSpaceChange?.(actor.spaceId, "artifacts"),
      );
      return c.json(result);
    }),
  );

  app.delete(
    "/api/uploads/:id",
    asMember(async (c, actor) => {
      await cancelLargeUpload(uploads, actor, c.req.param("id")!);
      return c.json({ ok: true });
    }),
  );

  app.get(
    "/api/artifacts/:id/content",
    asMember(async (c, actor) => {
      const request = c.req.raw;
      const row = await deps.prisma.artifact.findFirst({
        where: {
          id: c.req.param("id")!,
          spaceId: actor.spaceId,
          AND: [memberVisibleWhere(actor.userId)],
        },
      });
      if (
        !row ||
        isStepScreenshotMimeType(row.mimeType) ||
        HIDDEN_ARTIFACT_MIME_TYPES.includes(row.mimeType) ||
        !deps.artifacts.getStream
      )
        throw new IsolationError();
      const source = deps.artifacts.getStream(row.storageKey, {
        ...createAdapterContext(
          actor,
          row.botId ?? row.groupId ?? row.id,
          `artifact-get:${row.id}`,
        ),
        signal: request.signal,
      });
      // Prime the first chunk before sending HTTP 200 so missing/corrupt blobs return an error status.
      const iterator = source[Symbol.asyncIterator]();
      const read = () => runAsTenant(actor, () => iterator.next());
      let next = await read();
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (next.done) return controller.close();
          controller.enqueue(next.value);
          try {
            next = await read();
          } catch (error) {
            if (!request.signal.aborted) getLogger().error("artifact download failed", error);
            throw error;
          }
        },
        cancel: () => runAsTenant(actor, async () => void (await iterator.return?.())),
      });
      return new Response(body, {
        headers: {
          "content-type": row.mimeType,
          "content-length": String(row.size),
          "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`,
          "x-content-type-options": "nosniff",
          "content-security-policy": "sandbox",
          "cache-control": "private, no-store",
        },
      });
    }),
  );
}
