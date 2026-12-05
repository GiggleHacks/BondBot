import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Actor, BondbotReadiness, BondbotReadinessItem } from "@rakazo/contracts";
import type { RouterDeps } from "../router.js";
import { findSourceRepoRoot } from "./bondbot-update-service.js";

const execFileAsync = promisify(execFile);

let cachedFfmpeg: { bin: string; ok: boolean; checkedAt: number } | null = null;

async function isFfmpegAvailable(configuredPath?: string): Promise<boolean> {
  const bin = configuredPath?.trim() || "ffmpeg";
  const now = Date.now();
  if (cachedFfmpeg && cachedFfmpeg.bin === bin && now - cachedFfmpeg.checkedAt < 60_000) {
    return cachedFfmpeg.ok;
  }
  let ok = false;
  try {
    await execFileAsync(bin, ["-version"], { timeout: 2500, windowsHide: true });
    ok = true;
  } catch {
    ok = false;
  }
  cachedFfmpeg = { bin, ok, checkedAt: now };
  return ok;
}

async function hasFile(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function checkSupervisorReachable(
  url: string | undefined,
  token: string | undefined,
): Promise<{ reachable: boolean; vpnReady: boolean }> {
  const base = url?.trim().replace(/\/+$/, "");
  if (!base) return { reachable: false, vpnReady: false };
  try {
    const res = await fetch(`${base}/vpn/status`, {
      headers: token ? { authorization: `Bearer ${token}` } : undefined,
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    if (!res.ok) return { reachable: false, vpnReady: false };
    const data = (await res.json()) as { supported?: unknown };
    return { reachable: true, vpnReady: data.supported === true };
  } catch {
    return { reachable: false, vpnReady: false };
  }
}

/**
 * Returns a live checklist of core BondBot capabilities so new users immediately see what works
 * out of the box and what needs one-step configuration instead of guessing why a feature is absent.
 */
export async function getBondbotReadiness(
  deps: RouterDeps,
  actor: Actor,
): Promise<BondbotReadiness> {
  const downloadsDir = path.join(deps.dataDir, "downloads");
  const isDockerSandbox = deps.env.sandboxProvider === "docker";

  const [modelCount, ffmpegOk, supervisorState, repoRoot, hasWinExe, hasLinuxAppImage, hasMacDmg] =
    await Promise.all([
      deps.prisma.userModelCredential.count({ where: { userId: actor.userId } }).catch(() => 0),
      isFfmpegAvailable(process.env.FFMPEG_PATH),
      isDockerSandbox
        ? checkSupervisorReachable(deps.env.sandboxSupervisorUrl, deps.env.sandboxSupervisorToken)
        : Promise.resolve({ reachable: false, vpnReady: false }),
      findSourceRepoRoot(),
      hasFile(path.join(downloadsDir, "BondBot.exe")),
      hasFile(path.join(downloadsDir, "BondBot.AppImage")),
      hasFile(path.join(downloadsDir, "BondBot.dmg")),
    ]);

  const items: BondbotReadinessItem[] = [];

  // 1. AI Models
  const hasModel =
    modelCount > 0 ||
    deps.env.deploymentModelConfigured === true ||
    deps.env.deploymentModelHostCredentials === true;
  items.push({
    id: "models",
    label: "AI models",
    state: hasModel ? "ready" : "needs_setup",
    detail: hasModel
      ? modelCount > 0
        ? `${modelCount} model provider connection${modelCount === 1 ? "" : "s"} active.`
        : "Using server default model credentials."
      : "No AI model provider is connected yet.",
    actionHint: hasModel ? null : "Open Settings > Models to connect an API key or local server.",
    settingsSection: "models",
  });

  // 2. Bot computers
  if (deps.env.sandboxProvider === "none") {
    items.push({
      id: "computers",
      label: "Bot computers",
      state: "needs_setup",
      detail: "Bot computers are disabled (SANDBOX_PROVIDER=none).",
      actionHint: "Set SANDBOX_PROVIDER=docker in .env and run the supervisor container.",
      settingsSection: "computers",
    });
  } else if (isDockerSandbox) {
    items.push({
      id: "computers",
      label: "Bot computers",
      state: supervisorState.reachable ? "ready" : "needs_setup",
      detail: supervisorState.reachable
        ? "Docker computer supervisor is connected."
        : "Docker supervisor is not reachable from the API.",
      actionHint: supervisorState.reachable
        ? null
        : "Verify the supervisor container is running and SANDBOX_SUPERVISOR_URL / TOKEN match.",
      settingsSection: "computers",
    });
  } else {
    items.push({
      id: "computers",
      label: "Bot computers",
      state: "ready",
      detail: `Using ${deps.env.sandboxProvider} sandbox provider.`,
      actionHint: null,
      settingsSection: "computers",
    });
  }

  // 3. Per-bot VPN
  items.push({
    id: "vpn",
    label: "Per-bot VPN & Kill Switch",
    state: supervisorState.vpnReady ? "ready" : "optional",
    detail: supervisorState.vpnReady
      ? "Host WireGuard VPN manager is active."
      : isDockerSandbox
        ? "VPN manager is not enabled yet."
        : "Per-bot WireGuard VPNs require Docker computers on Linux.",
    actionHint: supervisorState.vpnReady
      ? null
      : isDockerSandbox
        ? "Open Settings > VPN and click Install & Enable VPNs."
        : null,
    settingsSection: "vpn",
  });

  // 4. Voice notes (STT + ffmpeg)
  const hasStt = Boolean(deps.env.sttFallback || deps.env.deploymentVoice);
  items.push({
    id: "voice",
    label: "Voice notes",
    state: hasStt && ffmpegOk ? "ready" : "needs_setup",
    detail:
      hasStt && ffmpegOk
        ? "Speech transcription and ffmpeg audio processing are ready."
        : !ffmpegOk
          ? "ffmpeg is not installed on the API host, so voice audio cannot be converted."
          : "No speech-to-text server or voice provider is configured.",
    actionHint:
      hasStt && ffmpegOk
        ? null
        : !ffmpegOk
          ? "Install ffmpeg (or run the official BondBot Docker image) and restart the API."
          : "Start the bundled stt service or configure a voice provider in Settings > Voice.",
    settingsSection: "voice",
  });

  // 5. Server auto-updates
  const hasSidecar = Boolean(
    deps.env.bondbotUpdaterUrl?.trim() && deps.env.bondbotUpdaterToken?.trim(),
  );
  items.push({
    id: "updater",
    label: "In-app server updates",
    state: hasSidecar || repoRoot ? "ready" : "optional",
    detail: hasSidecar
      ? "Updater sidecar is connected for one-click updates."
      : repoRoot
        ? "Running from a local git checkout; source updates are available."
        : "Updater sidecar is not configured; manual Docker Compose updates apply.",
    actionHint:
      hasSidecar || repoRoot
        ? null
        : "Enable COMPOSE_PROFILES=updater and set BONDBOT_UPDATER_URL and BONDBOT_UPDATER_TOKEN in .env.",
    settingsSection: null,
  });

  // 6. Desktop installers
  const cachedDesktop: string[] = [];
  if (hasWinExe) cachedDesktop.push("Windows");
  if (hasLinuxAppImage) cachedDesktop.push("Linux");
  if (hasMacDmg) cachedDesktop.push("macOS");
  items.push({
    id: "desktop-downloads",
    label: "Desktop app downloads",
    state: cachedDesktop.length > 0 ? "ready" : "optional",
    detail:
      cachedDesktop.length > 0
        ? `Cached on this server: ${cachedDesktop.join(", ")}.`
        : "Installers have not synced to this server yet; downloads fall back to GitHub Releases.",
    actionHint: null,
    settingsSection: null,
  });

  // 7. Connect apps catalog
  const hasManagedCatalog = Boolean(
    deps.env.integrationsCatalogUrl?.trim() || deps.remoteConnectors,
  );
  items.push({
    id: "integrations",
    label: "Connect apps (MCP)",
    state: hasManagedCatalog ? "ready" : "optional",
    detail: hasManagedCatalog
      ? "Custom MCP servers and managed app catalog are available."
      : "Custom MCP servers work out of the box; managed 1,400+ app catalog is optional.",
    actionHint: hasManagedCatalog
      ? null
      : "Configure a managed integrations catalog provider in .env to enable the full app catalog.",
    settingsSection: null,
  });

  return {
    checkedAt: new Date().toISOString(),
    items,
  };
}
