import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deferred } from "@rakazo/core/test-async";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HostBridgeConfirmDecision } from "./host-bridge.js";
import { createLocalHostBridge } from "./host-bridge.js";

describe("local host bridge", () => {
  let tempRoot: string | null = null;
  let activeBridge: ReturnType<typeof createLocalHostBridge> | null = null;

  afterEach(async () => {
    if (activeBridge) {
      await activeBridge.flushAudit();
      activeBridge = null;
    }
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
      tempRoot = null;
    }
  });

  it("starts disabled by default and blocks all actions until explicitly enabled", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-host-bridge-"));
    const confirm = vi.fn(async (): Promise<HostBridgeConfirmDecision> => "deny");
    const bridge = createLocalHostBridge({ userDataDir: tempRoot, confirm });
    activeBridge = bridge;

    expect(bridge.status().enabled).toBe(false);
    expect(await bridge.authorizePath(tempRoot)).toMatchObject({ ok: false });
    expect(await bridge.listDirectory(tempRoot)).toMatchObject({ ok: false });
    expect(await bridge.readFile(path.join(tempRoot, "a.txt"))).toMatchObject({ ok: false });
    expect(
      await bridge.runCommand({ command: "git", args: ["status"], cwd: tempRoot }),
    ).toMatchObject({ ok: false });

    // Declining enable keeps bridge disabled.
    expect((await bridge.enable()).enabled).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("enforces path allowlist, blocks traversal, and supports session grants & revoke", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-host-bridge-"));
    const workspace = path.join(tempRoot, "workspace");
    const outside = path.join(tempRoot, "outside");
    await mkdir(workspace, { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(workspace, "notes.txt"), "hello world", "utf8");
    await writeFile(path.join(outside, "secret.txt"), "top secret", "utf8");

    const decisions: HostBridgeConfirmDecision[] = [
      "allow-once", // enable
      "allow-once", // authorize workspace
      "allow-session", // listDirectory
      "allow-session", // readFile
    ];
    const confirm = vi.fn(async () => decisions.shift() ?? "deny");
    const bridge = createLocalHostBridge({ userDataDir: tempRoot, confirm });
    activeBridge = bridge;

    expect((await bridge.enable()).enabled).toBe(true);
    const auth = await bridge.authorizePath(workspace);
    expect(auth.ok).toBe(true);

    // Listing authorized workspace succeeds and caches session grant.
    const listed1 = await bridge.listDirectory(workspace);
    expect(listed1.ok).toBe(true);
    expect(listed1.entries).toEqual([{ name: "notes.txt", kind: "file", size: 11 }]);

    const listed2 = await bridge.listDirectory(workspace);
    expect(listed2.ok).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(3); // session grant reused!

    // Reading inside workspace succeeds; traversal outside fails closed.
    const readInside = await bridge.readFile(path.join(workspace, "notes.txt"));
    expect(readInside).toEqual({ ok: true, content: "hello world", truncated: false });

    const traversal = await bridge.readFile(path.join(workspace, "..", "outside", "secret.txt"));
    expect(traversal.ok).toBe(false);
    expect(traversal.error).toContain("outside authorized");

    // Revoking immediately clears state, grants, and paths.
    const revoked = bridge.revoke();
    expect(revoked).toMatchObject({
      enabled: false,
      allowedPaths: [],
      activeSessionGrants: 0,
    });
    expect((await bridge.listDirectory(workspace)).ok).toBe(false);

    // Audit log captured decisions and persisted JSONL.
    await bridge.flushAudit();
    const audit = bridge.auditLog();
    expect(audit[0]?.decision).toBe("denied");
    expect(audit.some((entry) => entry.action === "bridge.revoke")).toBe(true);
    const logFile = await readFile(path.join(tempRoot, "host-bridge-audit.jsonl"), "utf8");
    expect(logFile).toContain("bridge.revoke");
  });

  it("enforces strict command allowlist and confirmation without shell interpolation", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-host-bridge-"));
    const workspace = path.join(tempRoot, "workspace");
    await mkdir(workspace, { recursive: true });

    const execCommand = vi.fn(async () => ({
      ok: true,
      exitCode: 0,
      stdout: "On branch main\n",
      stderr: "",
      timedOut: false,
    }));
    const confirm = vi.fn(async (): Promise<HostBridgeConfirmDecision> => "allow-once");
    const bridge = createLocalHostBridge({ userDataDir: tempRoot, confirm, execCommand });
    activeBridge = bridge;

    await bridge.enable();
    await bridge.authorizePath(workspace);

    // Non-allowlisted or path-injected commands are blocked before confirmation.
    const blocked = await bridge.runCommand({
      command: "rm",
      args: ["-rf", "/"],
      cwd: workspace,
    });
    expect(blocked.ok).toBe(false);
    expect(execCommand).not.toHaveBeenCalled();

    const pathInjected = await bridge.runCommand({
      command: "/bin/sh",
      args: ["-c", "echo hi"],
      cwd: workspace,
    });
    expect(pathInjected.ok).toBe(false);
    expect(execCommand).not.toHaveBeenCalled();

    // Allowlisted command inside authorized cwd prompts confirmation and executes.
    const okResult = await bridge.runCommand({
      command: "git",
      args: ["status", "--short"],
      cwd: workspace,
    });
    expect(okResult).toMatchObject({ ok: true, exitCode: 0, stdout: "On branch main\n" });
    expect(execCommand).toHaveBeenCalledTimes(1);
  });

  it("scopes command session grants to exact arguments and aborts pending confirms on revoke", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "bondbot-host-bridge-"));
    const workspace = path.join(tempRoot, "workspace");
    await mkdir(workspace, { recursive: true });

    const execCommand = vi.fn(async () => ({
      ok: true,
      exitCode: 0,
      stdout: "ok\n",
      stderr: "",
      timedOut: false,
    }));
    const decisions: HostBridgeConfirmDecision[] = [
      "allow-once", // enable
      "allow-once", // authorizePath
      "allow-session", // node --version
      "deny", // node -e ... must prompt again and be denied!
    ];
    const confirm = vi.fn(async () => decisions.shift() ?? "deny");
    const bridge = createLocalHostBridge({ userDataDir: tempRoot, confirm, execCommand });
    activeBridge = bridge;

    await bridge.enable();
    await bridge.authorizePath(workspace);

    expect(
      (await bridge.runCommand({ command: "node", args: ["--version"], cwd: workspace })).ok,
    ).toBe(true);
    // Exact same command + args reuses the session grant without re-prompting.
    expect(
      (await bridge.runCommand({ command: "node", args: ["--version"], cwd: workspace })).ok,
    ).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(3);

    // Different args must NOT reuse the session grant.
    const differentArgs = await bridge.runCommand({
      command: "node",
      args: ["-e", "process.exit(0)"],
      cwd: workspace,
    });
    expect(differentArgs.ok).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(4);
    expect(execCommand).toHaveBeenCalledTimes(2);

    // Revoking while a confirm dialog is pending rejects the late confirmation.
    const pendingEnable = deferred<HostBridgeConfirmDecision>();
    const pendingAuth = deferred<HostBridgeConfirmDecision>();
    const queue = [pendingEnable, pendingAuth];
    const pendingConfirm = vi.fn(() => queue.shift()!.promise);
    const bridge2 = createLocalHostBridge({
      userDataDir: tempRoot,
      confirm: pendingConfirm,
      execCommand,
    });
    activeBridge = bridge2;
    const enablePromise = bridge2.enable();
    pendingEnable.resolve("allow-once");
    await enablePromise;
    const authPromise = bridge2.authorizePath(workspace);
    bridge2.revoke();
    pendingAuth.resolve("allow-once");
    const authResult = await authPromise;
    expect(authResult.ok).toBe(false);
    expect(bridge2.status().allowedPaths).toEqual([]);
  });
});
