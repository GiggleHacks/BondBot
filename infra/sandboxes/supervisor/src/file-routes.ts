import type { Context, Hono } from "hono";
import { runContainerCommand, writeContainerFile, writeContainerFilePart } from "./exec.js";
import { managedContainer } from "./identity.js";
import { logRequestFailure } from "./request-failures.js";
import { supervisorFileWriteSchema } from "./request-limits.js";
import { normalizeWorkspaceRelative, workspaceTarget } from "./supervisor-logic.js";

function identityHeaders(c: Context) {
  return {
    botId: c.req.header("x-rakazo-bot-id"),
    spaceId: c.req.header("x-rakazo-space-id"),
  };
}

export function registerFileRoutes(app: Hono): void {
  app.get("/computers/:id/files", async (c) => {
    const headers = identityHeaders(c);
    try {
      const { container } = await managedContainer(
        c.req.param("id"),
        headers.botId,
        headers.spaceId,
      );
      const relative = normalizeWorkspaceRelative(c.req.query("path") ?? "");
      const target = workspaceTarget(relative);
      if (c.req.query("mode") === "read") {
        const maxBytesRaw = c.req.query("maxBytes");
        const maxBytes = maxBytesRaw === undefined ? undefined : Number(maxBytesRaw);
        if (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 0)) {
          return c.json({ error: "invalid maxBytes" }, 400);
        }
        const script = [
          "import base64, sys",
          "target, limit = sys.argv[1], int(sys.argv[2])",
          "with open(target, 'rb') as source:",
          "  content = source.read() if limit < 0 else source.read(limit + 1)",
          "if limit >= 0 and len(content) > limit: sys.exit(42)",
          "sys.stdout.write(base64.b64encode(content).decode())",
        ].join("\n");
        const result = await runContainerCommand(container, [
          "python3",
          "-c",
          script,
          target,
          String(maxBytes ?? -1),
        ]);
        if (result.code === 42) {
          return c.json({ error: `computer file exceeds ${maxBytes} bytes` }, 413);
        }
        if (result.code !== 0) return c.json({ error: result.stderr || "file not found" }, 404);
        return c.json({ content: result.stdout.trim() });
      }
      const script = [
        "import json, os, stat, sys",
        "root, rel = sys.argv[1], sys.argv[2]",
        "out = []",
        "for item in os.scandir(root):",
        "  if item.is_symlink(): continue",
        "  info = item.stat(follow_symlinks=False)",
        "  child = '/'.join(x for x in (rel, item.name) if x)",
        "  out.append({'path': child, 'kind': 'dir' if item.is_dir(follow_symlinks=False) else 'file', 'size': info.st_size, **({'executable': True} if item.is_file(follow_symlinks=False) and bool(info.st_mode & stat.S_IXUSR) else {})})",
        "print(json.dumps(sorted(out, key=lambda x: x['path'])))",
      ].join("\n");
      const result = await runContainerCommand(container, [
        "python3",
        "-c",
        script,
        target,
        relative,
      ]);
      if (result.code !== 0) return c.json({ error: result.stderr || "directory not found" }, 404);
      return c.json(JSON.parse(result.stdout));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logRequestFailure(error);
      return c.json({ error: message }, 400);
    }
  });

  app.post("/computers/:id/files", async (c) => {
    const headers = identityHeaders(c);
    const body = supervisorFileWriteSchema().parse(await c.req.json());
    try {
      const { container } = await managedContainer(
        c.req.param("id"),
        headers.botId,
        headers.spaceId,
      );
      const target = workspaceTarget(normalizeWorkspaceRelative(body.path));
      await writeContainerFile(
        container,
        target,
        Buffer.from(body.content, "base64"),
        body.executable,
      );
      return c.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logRequestFailure(error);
      return c.json({ error: message }, 400);
    }
  });

  app.put("/computers/:id/files/parts", async (c) => {
    const headers = identityHeaders(c);
    const offset = Number(c.req.query("offset") ?? "");
    if (!Number.isSafeInteger(offset) || offset < 0)
      return c.json({ error: "invalid offset" }, 400);
    const content = Buffer.from(await c.req.arrayBuffer());
    try {
      const { container } = await managedContainer(
        c.req.param("id"),
        headers.botId,
        headers.spaceId,
      );
      const target = workspaceTarget(normalizeWorkspaceRelative(c.req.query("path") ?? ""));
      await writeContainerFilePart(
        container,
        target,
        content,
        offset,
        c.req.query("final") === "1",
      );
      return c.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logRequestFailure(error);
      return c.json({ error: message }, 400);
    }
  });
}
