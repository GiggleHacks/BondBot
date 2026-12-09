import { open, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { Hono } from "hono";

const BUILDS = [
  {
    route: "/api/desktop/windows",
    file: "BondBot.exe",
    label: "Windows",
    contentType: "application/vnd.microsoft.portable-executable",
  },
  {
    route: "/api/desktop/linux",
    file: "BondBot.AppImage",
    label: "Linux",
    contentType: "application/octet-stream",
  },
  {
    route: "/api/desktop/mac",
    file: "BondBot.dmg",
    label: "macOS",
    contentType: "application/x-apple-diskimage",
  },
];

interface DesktopBuildSidecar {
  version: string | null;
  sha256: string | null;
}

async function readBuildSidecar(filePath: string): Promise<DesktopBuildSidecar> {
  try {
    const raw = await readFile(`${filePath}.json`, "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown; sha256?: unknown };
    return {
      version:
        typeof parsed.version === "string" && parsed.version.trim() !== ""
          ? parsed.version.trim()
          : null,
      sha256:
        typeof parsed.sha256 === "string" && /^[a-fA-F0-9]{64}$/.test(parsed.sha256.trim())
          ? parsed.sha256.trim().toLowerCase()
          : null,
    };
  } catch {
    return { version: null, sha256: null };
  }
}

async function statBuildFile(filePath: string) {
  const info = await stat(filePath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  return info?.isFile() ? info : null;
}

/** Serves the desktop builds the operator put in `<dataDir>/downloads` and their version metadata. */
export function mountDesktopDownloadRoutes(
  app: Hono,
  dataDir: string,
  sessionActor: (request: Request) => Promise<unknown>,
) {
  for (const build of BUILDS) {
    app.get(`${build.route}/version`, async (c) => {
      const file = path.join(dataDir, "downloads", build.file);
      const info = await statBuildFile(file);
      if (!info) {
        return c.json(
          { available: false, version: null, sha256: null, size: null, updatedAt: null },
          200,
          { "cache-control": "no-store" },
        );
      }
      const sidecar = await readBuildSidecar(file);
      return c.json(
        {
          available: true,
          version: sidecar.version,
          sha256: sidecar.sha256,
          size: info.size,
          updatedAt: info.mtime.toISOString(),
        },
        200,
        { "cache-control": "no-store" },
      );
    });

    app.get(build.route, async (c) => {
      if (!(await sessionActor(c.req.raw))) return c.json({ error: "Unauthorized" }, 401);
      const file = path.join(dataDir, "downloads", build.file);
      const fh = await open(file, "r").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (!fh) {
        return c.json({ error: `${build.label} desktop build is not available yet.` }, 404);
      }
      try {
        const info = await fh.stat();
        if (!info.isFile()) {
          await fh.close();
          return c.json({ error: `${build.label} desktop build is not available yet.` }, 404);
        }
        const headers = {
          "content-type": build.contentType,
          "content-disposition": `attachment; filename="${build.file}"`,
          "content-length": String(info.size),
          "cache-control": "no-store",
        };
        if (c.req.raw.method === "HEAD") {
          await fh.close();
          return new Response(null, { status: 200, headers });
        }
        const body = Readable.toWeb(fh.createReadStream({ autoClose: true })) as ReadableStream;
        return new Response(body, { status: 200, headers });
      } catch (error) {
        await fh.close().catch(() => {});
        throw error;
      }
    });
  }
}
