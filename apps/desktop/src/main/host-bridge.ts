import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFile, mkdir, open, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { bestEffort } from "@rakazo/logging";
import { dialog } from "electron";
import { desktop } from "./desktop-state.js";
import { handleIpc } from "./ipc/ipc.js";

export const DEFAULT_ALLOWED_COMMANDS = [
  "git",
  "node",
  "pnpm",
  "npm",
  "python",
  "python3",
  "rg",
  "ls",
  "pwd",
  "whoami",
  "uname",
  "cargo",
  "go",
  "dotnet",
  "pytest",
] as const;

const MAX_READ_BYTES = 256 * 1024;
const MAX_DIR_ENTRIES = 200;
const MAX_COMMAND_OUTPUT_BYTES = 64 * 1024;
const DEFAULT_COMMAND_TIMEOUT_MS = 15_000;
const MAX_COMMAND_TIMEOUT_MS = 60_000;
const MAX_COMMAND_ARGS = 40;
const MAX_ARG_LENGTH = 2_048;
const MAX_AUDIT_ENTRIES = 200;

const BLOCKED_PATH_SEGMENTS = new Set([".ssh", ".gnupg", ".aws", ".kube", ".docker"]);

export interface HostBridgeStatus {
  enabled: boolean;
  allowedPaths: string[];
  allowedCommands: string[];
  activeSessionGrants: number;
}

export interface HostBridgeDirEntry {
  name: string;
  kind: "file" | "dir" | "other";
  size: number;
}

export interface HostBridgeAuditEntry {
  id: string;
  timestamp: string;
  action: string;
  target: string;
  decision: "allowed" | "denied" | "revoked" | "error";
  detail?: string;
}

export interface HostBridgePathResult {
  ok: boolean;
  path?: string;
  error?: string;
}

export interface HostBridgeListResult {
  ok: boolean;
  entries?: HostBridgeDirEntry[];
  error?: string;
}

export interface HostBridgeReadResult {
  ok: boolean;
  content?: string;
  truncated?: boolean;
  error?: string;
}

export interface HostBridgeCommandRequest {
  command: string;
  args?: string[];
  cwd: string;
  timeoutMs?: number;
}

export interface HostBridgeCommandResult {
  ok: boolean;
  exitCode?: number | null;
  stdout?: string;
  stderr?: string;
  timedOut?: boolean;
  error?: string;
}

export interface HostBridgeApi {
  status: () => Promise<HostBridgeStatus>;
  enable: () => Promise<HostBridgeStatus>;
  revoke: () => Promise<HostBridgeStatus>;
  authorizePath: (targetPath: string) => Promise<HostBridgePathResult>;
  listDirectory: (targetPath: string) => Promise<HostBridgeListResult>;
  readFile: (targetPath: string) => Promise<HostBridgeReadResult>;
  runCommand: (request: HostBridgeCommandRequest) => Promise<HostBridgeCommandResult>;
  auditLog: () => Promise<HostBridgeAuditEntry[]>;
}

export type HostBridgeConfirmDecision = "allow-once" | "allow-session" | "deny";

export interface HostBridgeConfirmPrompt {
  title: string;
  message: string;
  detail: string;
  allowSession?: boolean;
}

export type HostBridgeCommandExec = (input: {
  command: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
  signal: AbortSignal;
}) => Promise<HostBridgeCommandResult>;

export interface LocalHostBridgeDeps {
  userDataDir?: string;
  allowedCommands?: readonly string[];
  confirm: (prompt: HostBridgeConfirmPrompt) => Promise<HostBridgeConfirmDecision>;
  execCommand?: HostBridgeCommandExec;
}

function isFilesystemRoot(resolvedPath: string): boolean {
  const parsed = path.parse(resolvedPath);
  return resolvedPath === parsed.root;
}

function hasBlockedSegment(resolvedPath: string): boolean {
  const segments = resolvedPath.split(path.sep).map((segment) => segment.toLowerCase());
  return segments.some((segment) => BLOCKED_PATH_SEGMENTS.has(segment));
}

function isWithinAllowedRoot(candidate: string, root: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function isBareCommandName(command: string): boolean {
  return /^[a-zA-Z0-9._-]+$/.test(command) && !command.includes("..");
}

function defaultExecCommand(input: {
  command: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
  signal: AbortSignal;
}): Promise<HostBridgeCommandResult> {
  return new Promise((resolve) => {
    const child = spawn(input.command, input.args, {
      cwd: input.cwd,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let forceKillTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (result: HostBridgeCommandResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      input.signal.removeEventListener("abort", onAbort);
      resolve(result);
    };

    const killChild = () => {
      try {
        child.kill("SIGTERM");
      } catch {
        // Process already exited.
      }
      if (!forceKillTimer) {
        forceKillTimer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            // Process already exited.
          }
        }, 3_000);
        forceKillTimer.unref?.();
      }
    };

    const onAbort = () => {
      killChild();
      finish({ ok: false, error: "Local Host Bridge access was revoked while running." });
    };

    input.signal.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, input.timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_COMMAND_OUTPUT_BYTES) {
        stdout += chunk.toString("utf8").slice(0, MAX_COMMAND_OUTPUT_BYTES - stdout.length);
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_COMMAND_OUTPUT_BYTES) {
        stderr += chunk.toString("utf8").slice(0, MAX_COMMAND_OUTPUT_BYTES - stderr.length);
      }
    });

    child.once("error", (error) => {
      finish({ ok: false, error: error.message });
    });

    child.once("close", (code) => {
      if (timedOut) {
        finish({
          ok: false,
          exitCode: code,
          stdout,
          stderr,
          timedOut: true,
          error: `Command timed out after ${Math.round(input.timeoutMs / 1_000)}s.`,
        });
        return;
      }
      finish({ ok: code === 0, exitCode: code, stdout, stderr, timedOut: false });
    });
  });
}

/**
 * Opt-in Local Host Bridge (off by default).
 * Every workspace grant, read, and allowlisted command is gated by native confirmation or an
 * explicit revocable session grant, with canonical path checks and audit logging.
 */
export function createLocalHostBridge(deps: LocalHostBridgeDeps) {
  let enabled = false;
  const allowedPaths = new Set<string>();
  const allowedCommands = new Set(deps.allowedCommands ?? DEFAULT_ALLOWED_COMMANDS);
  const sessionGrants = new Set<string>();
  const auditEntries: HostBridgeAuditEntry[] = [];
  const activeRuns = new Set<AbortController>();
  const execCommand = deps.execCommand ?? defaultExecCommand;
  let auditWriteChain: Promise<void> = Promise.resolve();

  function recordAudit(
    action: string,
    target: string,
    decision: HostBridgeAuditEntry["decision"],
    detail?: string,
  ) {
    const entry: HostBridgeAuditEntry = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      action,
      target,
      decision,
      ...(detail ? { detail } : {}),
    };
    auditEntries.unshift(entry);
    if (auditEntries.length > MAX_AUDIT_ENTRIES) {
      auditEntries.length = MAX_AUDIT_ENTRIES;
    }
    if (deps.userDataDir) {
      const userDataDir = deps.userDataDir;
      const logPath = path.join(userDataDir, "host-bridge-audit.jsonl");
      auditWriteChain = auditWriteChain.then(() =>
        bestEffort(
          "write local host bridge audit entry",
          mkdir(userDataDir, { recursive: true }).then(() =>
            appendFile(logPath, `${JSON.stringify(entry)}\n`, "utf8"),
          ),
        ).then(() => undefined),
      );
    }
  }

  function status(): HostBridgeStatus {
    return {
      enabled,
      allowedPaths: [...allowedPaths],
      allowedCommands: [...allowedCommands],
      activeSessionGrants: sessionGrants.size,
    };
  }

  async function resolveAllowedPath(rawPath: string): Promise<string | null> {
    if (typeof rawPath !== "string" || rawPath.trim() === "") return null;
    try {
      const resolved = await realpath(path.resolve(rawPath));
      if (hasBlockedSegment(resolved)) return null;
      for (const root of allowedPaths) {
        if (isWithinAllowedRoot(resolved, root)) return resolved;
      }
      return null;
    } catch {
      return null;
    }
  }

  let revokeEpoch = 0;

  async function requireApproval(
    grantKey: string,
    prompt: HostBridgeConfirmPrompt,
  ): Promise<boolean> {
    if (!enabled) return false;
    if (sessionGrants.has(grantKey)) return true;
    const epoch = revokeEpoch;
    const decision = await deps.confirm(prompt);
    if (!enabled || epoch !== revokeEpoch) return false;
    if (decision === "allow-session") {
      sessionGrants.add(grantKey);
      return true;
    }
    return decision === "allow-once";
  }

  async function enable(): Promise<HostBridgeStatus> {
    if (enabled) return status();
    const decision = await deps.confirm({
      title: "Enable Local Host Bridge",
      message: "Allow BondBot to request access to local workspace paths and allowlisted commands?",
      detail:
        "Off by default. You will still approve specific workspace folders and commands, and you can revoke access at any time.",
      allowSession: false,
    });
    if (decision === "deny") {
      recordAudit("bridge.enable", "host-bridge", "denied");
      return status();
    }
    enabled = true;
    recordAudit("bridge.enable", "host-bridge", "allowed");
    return status();
  }

  function revoke(): HostBridgeStatus {
    revokeEpoch += 1;
    enabled = false;
    allowedPaths.clear();
    sessionGrants.clear();
    for (const controller of activeRuns) controller.abort();
    activeRuns.clear();
    recordAudit("bridge.revoke", "host-bridge", "revoked", "All grants and paths cleared.");
    return status();
  }

  async function authorizePath(rawPath: unknown): Promise<HostBridgePathResult> {
    if (!enabled) {
      recordAudit("path.authorize", String(rawPath ?? ""), "denied", "Bridge is disabled.");
      return { ok: false, error: "Local Host Bridge is disabled." };
    }
    if (typeof rawPath !== "string" || rawPath.trim() === "") {
      return { ok: false, error: "Enter a valid local folder path." };
    }
    let resolved: string;
    try {
      resolved = await realpath(path.resolve(rawPath));
      const info = await stat(resolved);
      if (!info.isDirectory()) {
        recordAudit("path.authorize", resolved, "denied", "Not a directory.");
        return { ok: false, error: "Only directories can be added to the workspace allowlist." };
      }
    } catch {
      recordAudit("path.authorize", rawPath, "error", "Path does not exist.");
      return { ok: false, error: "That local path does not exist." };
    }
    if (isFilesystemRoot(resolved) || hasBlockedSegment(resolved)) {
      recordAudit("path.authorize", resolved, "denied", "Restricted system or credential path.");
      return { ok: false, error: "That path is restricted and cannot be authorized." };
    }
    if (allowedPaths.has(resolved)) {
      return { ok: true, path: resolved };
    }
    const epoch = revokeEpoch;
    const decision = await deps.confirm({
      title: "Authorize Local Workspace Path",
      message: `Allow BondBot to inspect files inside:\n${resolved}`,
      detail: "Access stays limited to this folder and can be revoked at any time.",
      allowSession: false,
    });
    if (!enabled || epoch !== revokeEpoch) {
      recordAudit("path.authorize", resolved, "denied", "Bridge was revoked during confirmation.");
      return { ok: false, error: "Local Host Bridge is disabled." };
    }
    if (decision === "deny") {
      recordAudit("path.authorize", resolved, "denied", "Rejected by user.");
      return { ok: false, error: "Path authorization was denied." };
    }
    allowedPaths.add(resolved);
    recordAudit("path.authorize", resolved, "allowed");
    return { ok: true, path: resolved };
  }

  async function listDirectory(rawPath: unknown): Promise<HostBridgeListResult> {
    if (!enabled) {
      recordAudit("fs.listDirectory", String(rawPath ?? ""), "denied", "Bridge is disabled.");
      return { ok: false, error: "Local Host Bridge is disabled." };
    }
    const resolved = typeof rawPath === "string" ? await resolveAllowedPath(rawPath) : null;
    if (!resolved) {
      recordAudit("fs.listDirectory", String(rawPath ?? ""), "denied", "Outside allowed paths.");
      return { ok: false, error: "Path is outside authorized workspace folders." };
    }
    const approved = await requireApproval(`fs:list:${resolved}`, {
      title: "Inspect Local Folder",
      message: `Allow BondBot to list files in:\n${resolved}`,
      detail: "Only file names, types, and sizes are returned.",
      allowSession: true,
    });
    if (!approved) {
      recordAudit("fs.listDirectory", resolved, "denied", "Rejected by user.");
      return { ok: false, error: "Directory inspection was denied." };
    }
    if (!enabled || !(await resolveAllowedPath(resolved))) {
      recordAudit("fs.listDirectory", resolved, "denied", "Access revoked during confirmation.");
      return { ok: false, error: "Path is outside authorized workspace folders." };
    }
    try {
      const dirents = await readdir(resolved, { withFileTypes: true });
      const entries: HostBridgeDirEntry[] = [];
      for (const dirent of dirents.slice(0, MAX_DIR_ENTRIES)) {
        if (BLOCKED_PATH_SEGMENTS.has(dirent.name.toLowerCase())) continue;
        let size = 0;
        if (dirent.isFile()) {
          try {
            size = (await stat(path.join(resolved, dirent.name))).size;
          } catch {
            size = 0;
          }
        }
        entries.push({
          name: dirent.name,
          kind: dirent.isDirectory() ? "dir" : dirent.isFile() ? "file" : "other",
          size,
        });
      }
      recordAudit("fs.listDirectory", resolved, "allowed", `${entries.length} entries`);
      return { ok: true, entries };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to list directory.";
      recordAudit("fs.listDirectory", resolved, "error", message);
      return { ok: false, error: message };
    }
  }

  async function readWorkspaceFile(rawPath: unknown): Promise<HostBridgeReadResult> {
    if (!enabled) {
      recordAudit("fs.readFile", String(rawPath ?? ""), "denied", "Bridge is disabled.");
      return { ok: false, error: "Local Host Bridge is disabled." };
    }
    const resolved = typeof rawPath === "string" ? await resolveAllowedPath(rawPath) : null;
    if (!resolved) {
      recordAudit("fs.readFile", String(rawPath ?? ""), "denied", "Outside allowed paths.");
      return { ok: false, error: "File is outside authorized workspace folders." };
    }
    const parentDir = path.dirname(resolved);
    const approved = await requireApproval(`fs:read:${parentDir}`, {
      title: "Read Local File",
      message: `Allow BondBot to read:\n${resolved}`,
      detail: "Choosing Allow for Session approves file reads inside this folder until revoked.",
      allowSession: true,
    });
    if (!approved) {
      recordAudit("fs.readFile", resolved, "denied", "Rejected by user.");
      return { ok: false, error: "File read was denied." };
    }
    if (!enabled || !(await resolveAllowedPath(resolved))) {
      recordAudit("fs.readFile", resolved, "denied", "Access revoked during confirmation.");
      return { ok: false, error: "File is outside authorized workspace folders." };
    }
    try {
      const info = await stat(resolved);
      if (!info.isFile()) {
        return { ok: false, error: "Requested path is not a regular file." };
      }
      const handle = await open(resolved, "r");
      let bytesRead = 0;
      const chunk = Buffer.allocUnsafe(MAX_READ_BYTES + 1);
      try {
        while (bytesRead < chunk.byteLength) {
          const read = await handle.read(chunk, bytesRead, chunk.byteLength - bytesRead, bytesRead);
          if (read.bytesRead === 0) break;
          bytesRead += read.bytesRead;
        }
      } finally {
        await handle.close();
      }
      const truncated = bytesRead > MAX_READ_BYTES;
      const content = chunk.subarray(0, Math.min(bytesRead, MAX_READ_BYTES)).toString("utf8");
      recordAudit("fs.readFile", resolved, "allowed", `${content.length} chars`);
      return { ok: true, content, truncated };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to read file.";
      recordAudit("fs.readFile", resolved, "error", message);
      return { ok: false, error: message };
    }
  }

  async function runCommand(rawRequest: unknown): Promise<HostBridgeCommandResult> {
    if (!enabled) {
      recordAudit("command.run", "disabled", "denied", "Bridge is disabled.");
      return { ok: false, error: "Local Host Bridge is disabled." };
    }
    if (!rawRequest || typeof rawRequest !== "object") {
      return { ok: false, error: "Invalid command request." };
    }
    const req = rawRequest as Partial<HostBridgeCommandRequest>;
    const command = typeof req.command === "string" ? req.command.trim() : "";
    if (!command || !isBareCommandName(command) || !allowedCommands.has(command)) {
      recordAudit("command.run", command || "<empty>", "denied", "Command not in allowlist.");
      return { ok: false, error: `Command "${command}" is not in the local bridge allowlist.` };
    }
    const args = Array.isArray(req.args) ? req.args : [];
    if (
      args.length > MAX_COMMAND_ARGS ||
      !args.every((arg) => typeof arg === "string" && arg.length <= MAX_ARG_LENGTH)
    ) {
      recordAudit("command.run", command, "denied", "Invalid arguments.");
      return { ok: false, error: "Command arguments are invalid or exceed limits." };
    }
    const cwd = typeof req.cwd === "string" ? await resolveAllowedPath(req.cwd) : null;
    if (!cwd) {
      recordAudit("command.run", `${command} (invalid cwd)`, "denied", "Outside allowed paths.");
      return { ok: false, error: "Working directory is outside authorized workspace folders." };
    }
    const timeoutMs =
      typeof req.timeoutMs === "number" && Number.isFinite(req.timeoutMs)
        ? Math.min(Math.max(1_000, Math.round(req.timeoutMs)), MAX_COMMAND_TIMEOUT_MS)
        : DEFAULT_COMMAND_TIMEOUT_MS;
    const displayCommand = [command, ...args].join(" ");
    const approved = await requireApproval(`cmd:${command}:${cwd}:${JSON.stringify(args)}`, {
      title: "Run Local Host Command",
      message: `Allow BondBot to run:\n${displayCommand}`,
      detail: `Working directory: ${cwd}\nNo shell interpolation is used.`,
      allowSession: true,
    });
    if (!approved) {
      recordAudit("command.run", displayCommand, "denied", `cwd=${cwd}`);
      return { ok: false, error: "Command execution was denied." };
    }
    if (!enabled || !(await resolveAllowedPath(cwd))) {
      recordAudit("command.run", displayCommand, "denied", "Access revoked during confirmation.");
      return { ok: false, error: "Working directory is outside authorized workspace folders." };
    }

    const controller = new AbortController();
    activeRuns.add(controller);
    try {
      const result = await execCommand({
        command,
        args,
        cwd,
        timeoutMs,
        signal: controller.signal,
      });
      recordAudit(
        "command.run",
        displayCommand,
        result.ok ? "allowed" : "error",
        `cwd=${cwd} exit=${result.exitCode ?? "null"}`,
      );
      return result;
    } finally {
      activeRuns.delete(controller);
    }
  }

  function auditLog(): HostBridgeAuditEntry[] {
    return [...auditEntries];
  }

  function flushAudit(): Promise<void> {
    return auditWriteChain;
  }

  return {
    status,
    enable,
    revoke,
    authorizePath,
    listDirectory,
    readFile: readWorkspaceFile,
    runCommand,
    auditLog,
    flushAudit,
  };
}

async function nativeConfirm(prompt: HostBridgeConfirmPrompt): Promise<HostBridgeConfirmDecision> {
  const buttons = prompt.allowSession
    ? ["Allow Once", "Allow for Session", "Deny"]
    : ["Allow", "Deny"];
  const cancelId = buttons.length - 1;
  const options: Electron.MessageBoxOptions = {
    type: "question",
    title: prompt.title,
    message: prompt.message,
    detail: prompt.detail,
    buttons,
    defaultId: cancelId,
    cancelId,
    noLink: true,
  };
  const win = desktop.mainWindow;
  const { response } = await (win && !win.isDestroyed()
    ? dialog.showMessageBox(win, options)
    : dialog.showMessageBox(options));
  if (response === 0) return "allow-once";
  if (prompt.allowSession && response === 1) return "allow-session";
  return "deny";
}

/**
 * Host Bridge grants belong to the server page that asked for them. Returns a function to call
 * with the app window's origin after every server open: a different origin revokes everything,
 * so server B cannot read folders that were granted to server A.
 */
export function revokeHostBridgeOnOriginChange(revoke: () => void) {
  let current: string | null | undefined;
  return (origin: string | null) => {
    if (current !== undefined && origin !== current) revoke();
    current = origin;
  };
}

export function registerHostBridgeIpc(userDataDir: string) {
  const bridge = createLocalHostBridge({
    userDataDir,
    confirm: nativeConfirm,
  });

  handleIpc("desktop.hostBridge.status", () => bridge.status());
  handleIpc("desktop.hostBridge.enable", () => bridge.enable());
  handleIpc("desktop.hostBridge.revoke", () => bridge.revoke());
  handleIpc("desktop.hostBridge.authorizePath", (_event, targetPath) =>
    bridge.authorizePath(targetPath),
  );
  handleIpc("desktop.hostBridge.listDirectory", (_event, targetPath) =>
    bridge.listDirectory(targetPath),
  );
  handleIpc("desktop.hostBridge.readFile", (_event, targetPath) => bridge.readFile(targetPath));
  handleIpc("desktop.hostBridge.runCommand", (_event, request) => bridge.runCommand(request));
  handleIpc("desktop.hostBridge.auditLog", () => bridge.auditLog());

  return bridge;
}
