import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

/** Let Cloudflare's CLI perform the browser handoff; never expose its output or errors. */
export async function signInToCloudflareAccess(origin: string): Promise<string> {
  try {
    const { stdout } = await exec("cloudflared", ["access", "login", "--no-verbose", origin], {
      timeout: 5 * 60_000,
      maxBuffer: 64 * 1024,
      windowsHide: true,
      // Finder launches do not inherit Homebrew's shell PATH.
      ...(process.platform === "darwin"
        ? {
            env: {
              ...process.env,
              PATH: [process.env.PATH, "/usr/local/bin", "/opt/homebrew/bin"]
                .filter(Boolean)
                .join(path.delimiter),
            },
          }
        : {}),
    });
    const token = stdout.trim();
    if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return token;
  } catch {
    // Child-process errors can include stdout and stderr, which may contain credentials.
  }
  throw new Error("Cloudflare Access sign-in did not return an application token.");
}
