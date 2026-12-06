import type { BotVpnStatus, ComputerVpnOverview, RotateComputerVpnResult } from "@rakazo/contracts";
import { captureApiRequestContext, rpc } from "../api/api";
import { fetchServer } from "../api/server-headers";

export type FleetBotStatus = "working" | "needs_you" | "vpn_alert" | "idle" | "error";

export type FleetBotSummary = {
  botId: string;
  name: string;
  spaceId: string;
  spaceName?: string;
  color?: string;
  status: FleetBotStatus;
  activeToolStep?: string | null;
  model?: string | null;
  vpnCountryCode?: string | null;
  vpnCountryName?: string | null;
  vpnExitIp?: string | null;
  vpnAlert?: string | null;
  unreadCount: number;
  todayCostUsd: number;
  needsYouCount: number;
  computerState?: string | null;
};

export type FleetOverview = {
  runningCount: number;
  needsYouCount: number;
  vpnAlertCount: number;
  todayCostUsd: number;
  bots: FleetBotSummary[];
  updatedAt: string;
};

export type FleetInboxKind = "approval" | "tool_question" | "captcha_takeover" | "vpn_switch";
export type FleetInboxRisk = "low" | "medium" | "high";

export type FleetInboxItem = {
  id: string;
  kind: FleetInboxKind;
  botId: string;
  botName: string;
  spaceId?: string;
  spaceName?: string;
  runId?: string;
  messageId?: string;
  title: string;
  detail: string;
  risk: FleetInboxRisk;
  createdAt: string;
  actionHint?: string;
};

export type FleetResolveRequestItem = {
  id: string;
  botId: string;
  kind: FleetInboxKind;
  decision: "approve" | "deny";
  runId?: string;
  messageId?: string;
};

export type BulkPromptResult = {
  sentIds: string[];
  failed: Array<{ botId: string; error: string }>;
};

const FLEET_TIMEOUT_MS = 10_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function normalizeBotStatus(raw: Record<string, unknown>): FleetBotStatus {
  const status = asString(raw.status).toLowerCase();
  const vpnAlert = Boolean(raw.vpnAlert || raw.vpnBroken || status === "vpn_alert");
  const needsYou =
    asNumber(raw.needsYouCount, 0) > 0 ||
    status === "needs_you" ||
    status === "waiting_input" ||
    status === "needs_attention";
  if (needsYou) return "needs_you";
  if (vpnAlert) return "vpn_alert";
  if (status === "working" || status === "running" || status === "queued" || status === "thinking")
    return "working";
  if (status === "error" || status === "failed") return "error";
  return "idle";
}

function normalizeBotSummary(raw: unknown): FleetBotSummary | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const botId = asString(rec.botId || rec.id);
  if (!botId) return null;
  const vpn = asRecord(rec.vpn);
  const unreadCount = asNumber(rec.unreadCount, rec.unread === true ? 1 : 0);
  const needsYouCount = asNumber(
    rec.needsYouCount,
    asString(rec.status) === "waiting_input" || asString(rec.status) === "needs_you" ? 1 : 0,
  );
  return {
    botId,
    name: asString(rec.name, "Bot"),
    spaceId: asString(rec.spaceId, "default"),
    spaceName: asString(rec.spaceName) || undefined,
    color: asString(rec.color) || undefined,
    status: normalizeBotStatus(rec),
    activeToolStep: asString(rec.activeToolStep || rec.currentStep || rec.activity) || null,
    model: asString(rec.model || rec.modelId) || null,
    vpnCountryCode: asString(rec.vpnCountryCode || vpn?.countryCode) || null,
    vpnCountryName: asString(rec.vpnCountryName || vpn?.countryName || vpn?.country) || null,
    vpnExitIp: asString(rec.vpnExitIp || vpn?.exitIp || vpn?.ip) || null,
    vpnAlert: asString(rec.vpnAlert || vpn?.alert) || null,
    unreadCount,
    todayCostUsd: asNumber(rec.todayCostUsd ?? rec.costTodayUsd ?? rec.todaySpendUsd, 0),
    needsYouCount,
    computerState: asString(rec.computerState) || null,
  };
}

function normalizeInboxKind(raw: string): FleetInboxKind {
  const value = raw.toLowerCase();
  if (value.includes("vpn")) return "vpn_switch";
  if (value.includes("captcha") || value.includes("takeover") || value.includes("login"))
    return "captcha_takeover";
  if (value.includes("question") || value.includes("ask")) return "tool_question";
  return "approval";
}

function normalizeRisk(raw: string): FleetInboxRisk {
  const value = raw.toLowerCase();
  if (value === "high" || value === "critical") return "high";
  if (value === "medium" || value === "moderate") return "medium";
  return "low";
}

async function fetchFleetEndpoint(
  path: string,
  init: RequestInit = {},
  signal?: AbortSignal,
): Promise<Response> {
  const context = await captureApiRequestContext();
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => controller.abort(new Error("Request timed out")), FLEET_TIMEOUT_MS);
  try {
    const extraHeaders = Object.fromEntries(new Headers(init.headers));
    return await fetchServer(
      `${context.apiBase}${path}`,
      {
        ...init,
        headers: {
          origin: "rakazo://",
          ...context.headers,
          ...extraHeaders,
        },
        signal: controller.signal,
      },
      context.apiBase,
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export function parseFleetOverviewPayload(payload: unknown): FleetOverview | null {
  const rec = asRecord(payload);
  if (!rec) return null;
  const rawBots = Array.isArray(rec.bots)
    ? rec.bots
    : Array.isArray(rec.items)
      ? rec.items
      : [];
  const bots = rawBots
    .map(normalizeBotSummary)
    .filter((entry): entry is FleetBotSummary => entry !== null);
  return {
    runningCount: asNumber(
      rec.runningCount ?? rec.workingCount,
      bots.filter((bot) => bot.status === "working").length,
    ),
    needsYouCount: asNumber(
      rec.needsYouCount ?? rec.pendingApprovalsCount,
      bots.reduce((sum, bot) => sum + bot.needsYouCount, 0),
    ),
    vpnAlertCount: asNumber(
      rec.vpnAlertCount,
      bots.filter((bot) => bot.status === "vpn_alert" || Boolean(bot.vpnAlert)).length,
    ),
    todayCostUsd: asNumber(
      rec.todayCostUsd ?? rec.costTodayUsd ?? rec.todaySpendUsd,
      bots.reduce((sum, bot) => sum + bot.todayCostUsd, 0),
    ),
    bots,
    updatedAt: asString(rec.updatedAt, new Date().toISOString()),
  };
}

export function parseFleetInboxPayload(payload: unknown): FleetInboxItem[] {
  const rec = asRecord(payload);
  const rawItems = Array.isArray(payload)
    ? payload
    : Array.isArray(rec?.items)
      ? rec.items
      : Array.isArray(rec?.inbox)
        ? rec.inbox
        : [];
  const items: FleetInboxItem[] = [];
  for (const entry of rawItems) {
    const item = asRecord(entry);
    if (!item) continue;
    const id = asString(item.id);
    const botId = asString(item.botId);
    if (!id || !botId) continue;
    items.push({
      id,
      kind: normalizeInboxKind(asString(item.kind || item.type)),
      botId,
      botName: asString(item.botName, "Bot"),
      spaceId: asString(item.spaceId) || undefined,
      spaceName: asString(item.spaceName) || undefined,
      runId: asString(item.runId) || undefined,
      messageId: asString(item.messageId) || undefined,
      title: asString(item.title || item.summary, "Action required"),
      detail: asString(item.detail || item.description || item.prompt),
      risk: normalizeRisk(asString(item.risk || item.riskLevel, "medium")),
      createdAt: asString(item.createdAt, new Date().toISOString()),
      actionHint: asString(item.actionHint) || undefined,
    });
  }
  return items;
}

export async function fetchMobileFleetOverview(signal?: AbortSignal): Promise<FleetOverview> {
  const response = await fetchFleetEndpoint("/api/fleet/overview", { method: "GET" }, signal);
  if (response.ok) {
    const parsed = parseFleetOverviewPayload(await response.json());
    if (parsed) return parsed;
  }
  if (response.status !== 404) {
    throw new Error(`Could not load fleet overview (HTTP ${response.status}).`);
  }
  // Graceful fallback for older servers without /api/fleet/overview.
  const bots = await rpc("bots/list", {}, { signal });
  const mapped: FleetBotSummary[] = bots.map((bot) => ({
    botId: bot.id,
    name: bot.name,
    spaceId: bot.spaceId,
    color: bot.color,
    status: bot.status === "waiting_input" ? "needs_you" : bot.status === "working" ? "working" : "idle",
    activeToolStep: null,
    model: bot.modelId ?? null,
    unreadCount: bot.unread ? 1 : 0,
    todayCostUsd: 0,
    needsYouCount: bot.status === "waiting_input" ? 1 : 0,
    computerState: null,
  }));
  return {
    runningCount: mapped.filter((b) => b.status === "working").length,
    needsYouCount: mapped.filter((b) => b.status === "needs_you").length,
    vpnAlertCount: 0,
    todayCostUsd: 0,
    bots: mapped,
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchMobileFleetInbox(signal?: AbortSignal): Promise<FleetInboxItem[]> {
  const response = await fetchFleetEndpoint("/api/fleet/inbox", { method: "GET" }, signal);
  if (response.status === 404) return [];
  if (!response.ok) {
    throw new Error(`Could not load approvals inbox (HTTP ${response.status}).`);
  }
  return parseFleetInboxPayload(await response.json());
}

export async function resolveMobileFleetInbox(
  items: FleetResolveRequestItem[],
): Promise<{ resolvedIds: string[]; failedIds: string[] }> {
  const response = await fetchFleetEndpoint("/api/fleet/inbox/resolve", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ items }),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || `Could not resolve approval (HTTP ${response.status}).`);
  }
  const payload = asRecord(await response.json().catch(() => ({})));
  const resolvedIds = Array.isArray(payload?.resolvedIds)
    ? payload.resolvedIds.filter((id): id is string => typeof id === "string")
    : items.map((item) => item.id);
  const failedIds = Array.isArray(payload?.failedIds)
    ? payload.failedIds.filter((id): id is string => typeof id === "string")
    : [];
  return { resolvedIds, failedIds };
}

export async function stopAllFleetBots(): Promise<void> {
  await rpc("threads/stopAll");
}

export async function sendBulkFleetPrompt(
  botIds: string[],
  text: string,
): Promise<BulkPromptResult> {
  const trimmed = text.trim();
  if (!trimmed || botIds.length === 0) {
    return { sentIds: [], failed: [] };
  }
  const results = await Promise.allSettled(
    botIds.map(async (botId) => {
      await rpc("threads/send", { botId, text: trimmed });
      return botId;
    }),
  );
  const sentIds: string[] = [];
  const failed: Array<{ botId: string; error: string }> = [];
  results.forEach((result, index) => {
    const botId = botIds[index] ?? "";
    if (result.status === "fulfilled") {
      sentIds.push(result.value);
    } else {
      failed.push({
        botId,
        error: result.reason instanceof Error ? result.reason.message : "Failed to send",
      });
    }
  });
  return { sentIds, failed };
}

export async function fetchMobileFleetVpn(signal?: AbortSignal): Promise<ComputerVpnOverview> {
  return rpc("computer/vpnState", undefined, { signal });
}

export async function switchBotVpnProfile(
  botId: string,
  profile: string | null,
  locked: boolean,
): Promise<BotVpnStatus> {
  return rpc("computer/setVpn", { botId, profile, locked });
}

export async function rotateBotVpn(botId: string): Promise<RotateComputerVpnResult> {
  return rpc("computer/rotateVpn", { botId, reason: "manual" });
}

export function formatFleetUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "$0.00";
  if (amount < 0.01) return "<$0.01";
  return `$${amount.toFixed(2)}`;
}
