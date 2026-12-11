import { execFile } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { _electron as electron, expect, test } from "@playwright/test";

const exec = promisify(execFile);
const TOKEN = "fixture.application.token";

test("a healthy but Access-protected instance signs in before opening the Electron renderer", async () => {
  test.skip(process.platform === "win32", "The cloudflared fixture is a POSIX script.");
  const dir = await mkdtemp(path.join(tmpdir(), "desktop-access-test-"));
  const keyFile = path.join(dir, "key.pem");
  const certFile = path.join(dir, "cert.pem");
  try {
    await exec("openssl", [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-subj",
      "/CN=localhost",
      "-keyout",
      keyFile,
      "-out",
      certFile,
    ]);
    const cert = await readFile(certFile);
    const spki = new X509Certificate(cert).publicKey.export({ type: "spki", format: "der" });
    const fingerprint = createHash("sha256").update(spki).digest("base64");
    const server = createServer({ cert, key: await readFile(keyFile) }, (req, res) => {
      if (req.url === "/rpc/health" && req.method === "POST") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ json: { ok: true, version: "0.1.0" } }));
      } else if (req.headers["cf-access-token"] === TOKEN) {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<!doctype html><main>Access-protected app rendered</main>");
      } else {
        res.writeHead(302, {
          location: "https://identity.invalid/cdn-cgi/access/login/fixture",
          "www-authenticate":
            'Cloudflare-Access resource_metadata="https://fixture.invalid/.well-known/cloudflare-access-protected-resource/"',
        });
        res.end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing test server address");
      const url = `https://127.0.0.1:${address.port}`;
      await writeFile(
        path.join(dir, "cloudflared"),
        `#!/bin/sh\n[ "$*" = "access login --no-verbose ${url}" ] || exit 1\nprintf '%s' '${TOKEN}'\n`,
        { mode: 0o700 },
      );
      await writeFile(path.join(dir, "ui-locale.txt"), "en\n");
      const executablePath = process.env.RAKAZO_E2E_EXECUTABLE;
      const app = await electron.launch({
        ...(executablePath ? { executablePath: path.resolve(executablePath) } : {}),
        args: [
          `--ignore-certificate-errors-spki-list=${fingerprint}`,
          ...(executablePath ? [] : ["."]),
        ],
        cwd: path.resolve(import.meta.dirname, ".."),
        env: {
          ...process.env,
          PATH: `${dir}${path.delimiter}${process.env.PATH ?? ""}`,
          RAKAZO_WEB_URL: "",
          RAKAZO_FORCE_SETUP: "1",
          RAKAZO_PERFORMANCE_USER_DATA: dir,
        },
      });
      try {
        const setup = await app.firstWindow();
        await setup.getByRole("radio", { name: /Existing instance/ }).check();
        await setup.locator("#server-url").fill(url);
        await setup.getByRole("button", { name: "Check connection" }).click();
        await expect(setup.locator("#status")).toHaveAttribute("data-tone", "ok");
        await setup.getByRole("button", { name: "Continue" }).click();
        await expect.poll(() => app.windows().some((win) => win.url() === `${url}/`)).toBe(true);
        const renderer = app.windows().find((win) => win.url() === `${url}/`);
        if (!renderer) throw new Error("The protected renderer did not open");
        await expect(renderer.getByText("Access-protected app rendered")).toBeVisible();
        await expect
          .poll(async () => await readFile(path.join(dir, "setup.json"), "utf8").catch(() => ""))
          .toContain(url);
        expect(await readFile(path.join(dir, "setup.json"), "utf8")).not.toContain(TOKEN);
      } finally {
        await app.close();
      }
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
