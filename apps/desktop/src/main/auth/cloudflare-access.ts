import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

/** Let Cloudflare's CLI perform the browser handoff; never expose its output or errors. */
export async function signInToCloudflareAccess(origin: string): Promise<string> {
  try {
    const home = await mkdtemp(path.join(tmpdir(), "bondbot-access-"));
    const { stdout } = await exec("cloudflared", ["access", "login", "--no-verbose", origin], {
      timeout: 5 * 60_000,
      maxBuffer: 64 * 1024,
      windowsHide: true,
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        // Finder launches do not inherit Homebrew's shell PATH.
        ...(process.platform === "darwin"
          ? {
              PATH: [process.env.PATH, "/usr/local/bin", "/opt/homebrew/bin"]
                .filter(Boolean)
                .join(path.delimiter),
            }
          : {}),
      },
    }).finally(() => rm(home, { recursive: true, force: true }));
    const token = stdout.trim();
    if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return token;
  } catch {
    // Child-process errors can include stdout and stderr, which may contain credentials.
  }
  throw new Error("Cloudflare Access sign-in did not return an application token.");
}

export function isCloudflareAccessChallenge(
  headers: Record<string, string | string[]> | undefined,
) {
  if (!headers) return false;
  return Object.entries(headers).some(
    ([name, values]) =>
      name.toLowerCase() === "www-authenticate" &&
      [values].flat().some((value) => /^Cloudflare-Access(?:\s|$)/i.test(value)),
  );
}
