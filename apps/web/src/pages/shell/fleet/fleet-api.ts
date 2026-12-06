import { withSpaceHeaders } from "../../../lib/query/rpc";

export type FleetBotStatus = "working" | "needs_you" | "vpn_alert" | "idle" | "error";

export type FleetBotSummary = {
  botId: string;
  name: string;
  spaceId: string;
  spaceName?: string;
  color?: string;
  status: FleetBotStatus;
  rawStatus?: string;
  activeToolStep?: string | null;
  model?: string | null;
  vpnCountryCode?: string | null;
  vpnCountryName?: string | null;
  vpnExitIp?: string | null;
  vpnOpsecStatus?: "verified" | "warning" | "alert" | "off" | string | null;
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

export type CompiledSkill = {
  id: string;
  botId: string;
  name: string;
  description: string;
  script: string;
  fallbackPrompt?: string;
  lastRunMs?: number | null;
  lastRunStatus?: "zero_token_ok" | "self_healed" | "failed" | null;
  runCount: number;
  healedCount: number;
  updatedAt: string;
};

export type CompiledSkillRunResult = {
  skillId: string;
  status: "zero_token_ok" | "self_healed" | "failed";
  durationMs: number;
  tokensUsed: number;
  output?: string;
  healedReason?: string;
  error?: string;
};

export type CreateCompiledSkillInput = {
  botId: string;
  name: string;
  description: string;
  script: string;
  fallbackPrompt?: string;
};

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
    rawStatus: asString(rec.status) || undefined,
    activeToolStep: asString(rec.activeToolStep || rec.currentStep || rec.activity) || null,
    model: asString(rec.model || rec.modelId) || null,
    vpnCountryCode: asString(rec.vpnCountryCode || vpn?.countryCode) || null,
    vpnCountryName: asString(rec.vpnCountryName || vpn?.countryName || vpn?.country) || null,
    vpnExitIp: asString(rec.vpnExitIp || vpn?.exitIp || vpn?.ip) || null,
    vpnOpsecStatus: asString(rec.vpnOpsecStatus || vpn?.opsecStatus || vpn?.status) || null,
    vpnAlert: asString(rec.vpnAlert || vpn?.alert) || null,
    unreadCount,
    todayCostUsd: asNumber(rec.todayCostUsd ?? rec.costTodayUsd ?? rec.todaySpendUsd, 0),
    needsYouCount,
    computerState: asString(rec.computerState) || null,
  };
}

export async function fetchFleetOverview(signal?: AbortSignal): Promise<FleetOverview | null> {
  const response = await fetch("/api/fleet/overview", {
    method: "GET",
    credentials: "include",
    headers: withSpaceHeaders(),
    signal,
  });
  if (!response.ok) return null;
  const payload = asRecord(await response.json());
  if (!payload) return null;
  const rawBots = Array.isArray(payload.bots)
    ? payload.bots
    : Array.isArray(payload.items)
      ? payload.items
      : [];
  const bots = rawBots
    .map(normalizeBotSummary)
    .filter((entry): entry is FleetBotSummary => entry !== null);
  const runningCount = asNumber(
    payload.runningCount ?? payload.workingCount,
    bots.filter((bot) => bot.status === "working").length,
  );
  const needsYouCount = asNumber(
    payload.needsYouCount ?? payload.pendingApprovalsCount,
    bots.reduce((sum, bot) => sum + bot.needsYouCount, 0),
  );
  const vpnAlertCount = asNumber(
    payload.vpnAlertCount,
    bots.filter((bot) => bot.status === "vpn_alert" || Boolean(bot.vpnAlert)).length,
  );
  const todayCostUsd = asNumber(
    payload.todayCostUsd ?? payload.costTodayUsd ?? payload.todaySpendUsd,
    bots.reduce((sum, bot) => sum + bot.todayCostUsd, 0),
  );
  return {
    runningCount,
    needsYouCount,
    vpnAlertCount,
    todayCostUsd,
    bots,
    updatedAt: asString(payload.updatedAt, new Date().toISOString()),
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

export async function fetchFleetInbox(signal?: AbortSignal): Promise<FleetInboxItem[]> {
  const response = await fetch("/api/fleet/inbox", {
    method: "GET",
    credentials: "include",
    headers: withSpaceHeaders(),
    signal,
  });
  if (!response.ok) return [];
  const payload = await response.json();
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

export async function resolveFleetInboxItems(
  items: FleetResolveRequestItem[],
): Promise<{ resolvedIds: string[]; failedIds: string[] }> {
  const response = await fetch("/api/fleet/inbox/resolve", {
    method: "POST",
    credentials: "include",
    headers: withSpaceHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ items }),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || `Failed to resolve inbox items (${response.status})`);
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

export async function fetchComputerPreviewImage(
  botId: string,
  signal?: AbortSignal,
): Promise<{ status: "ok"; imageUrl: string; revoke: boolean } | { status: "idle" } | { status: "error" }> {
  const response = await fetch(`/api/fleet/computers/${encodeURIComponent(botId)}/preview`, {
    method: "GET",
    credentials: "include",
    headers: withSpaceHeaders({ accept: "image/jpeg, image/png, application/json" }),
    signal,
  });
  if (response.status === 204) return { status: "idle" };
  if (!response.ok) return { status: "error" };
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const payload = asRecord(await response.json());
    const image = asString(payload?.image || payload?.dataUrl || payload?.url);
    return image ? { status: "ok", imageUrl: image, revoke: false } : { status: "idle" };
  }
  const blob = await response.blob();
  if (blob.size === 0) return { status: "idle" };
  return { status: "ok", imageUrl: URL.createObjectURL(blob), revoke: true };
}

export async function fetchCompiledSkills(
  botId: string,
  signal?: AbortSignal,
): Promise<CompiledSkill[]> {
  const response = await fetch(
    `/api/fleet/skills/compiled?botId=${encodeURIComponent(botId)}`,
    {
      method: "GET",
      credentials: "include",
      headers: withSpaceHeaders(),
      signal,
    },
  );
  if (!response.ok) return [];
  const payload = await response.json();
  const rec = asRecord(payload);
  const rawList = Array.isArray(payload)
    ? payload
    : Array.isArray(rec?.skills)
      ? rec.skills
      : Array.isArray(rec?.items)
        ? rec.items
        : [];
  const skills: CompiledSkill[] = [];
  for (const entry of rawList) {
    const item = asRecord(entry);
    if (!item) continue;
    const id = asString(item.id);
    if (!id) continue;
    const rawStatus = asString(item.lastRunStatus);
    const lastRunStatus =
      rawStatus === "zero_token_ok" || rawStatus === "self_healed" || rawStatus === "failed"
        ? rawStatus
        : null;
    skills.push({
      id,
      botId: asString(item.botId, botId),
      name: asString(item.name, "Compiled skill"),
      description: asString(item.description),
      script: asString(item.script || item.steps),
      fallbackPrompt: asString(item.fallbackPrompt) || undefined,
      lastRunMs: typeof item.lastRunMs === "number" ? item.lastRunMs : null,
      lastRunStatus,
      runCount: asNumber(item.runCount, 0),
      healedCount: asNumber(item.healedCount, 0),
      updatedAt: asString(item.updatedAt, new Date().toISOString()),
    });
  }
  return skills;
}

export async function createCompiledSkill(input: CreateCompiledSkillInput): Promise<CompiledSkill> {
  const response = await fetch("/api/fleet/skills/compiled", {
    method: "POST",
    credentials: "include",
    headers: withSpaceHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || `Failed to save compiled skill (${response.status})`);
  }
  const payload = asRecord(await response.json());
  const item = asRecord(payload?.skill) ?? payload;
  return {
    id: asString(item?.id, `skill-${Date.now()}`),
    botId: asString(item?.botId, input.botId),
    name: asString(item?.name, input.name),
    description: asString(item?.description, input.description),
    script: asString(item?.script, input.script),
    fallbackPrompt: asString(item?.fallbackPrompt, input.fallbackPrompt) || undefined,
    lastRunMs: typeof item?.lastRunMs === "number" ? item.lastRunMs : null,
    lastRunStatus: null,
    runCount: asNumber(item?.runCount, 0),
    healedCount: asNumber(item?.healedCount, 0),
    updatedAt: asString(item?.updatedAt, new Date().toISOString()),
  };
}

export async function runCompiledSkill(
  skillId: string,
  botId: string,
): Promise<CompiledSkillRunResult> {
  const startedAt = performance.now();
  const response = await fetch(
    `/api/fleet/skills/compiled/${encodeURIComponent(skillId)}/run`,
    {
      method: "POST",
      credentials: "include",
      headers: withSpaceHeaders({ "content-type": "application/json" }),
      body: JSON.stringify({ botId }),
    },
  );
  const elapsedMs = Math.max(1, Math.round(performance.now() - startedAt));
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    return {
      skillId,
      status: "failed",
      durationMs: elapsedMs,
      tokensUsed: 0,
      error: text || `Skill execution failed (${response.status})`,
    };
  }
  const payload = asRecord(await response.json().catch(() => ({})));
  const rawStatus = asString(payload?.status);
  const selfHealed = Boolean(payload?.selfHealed || rawStatus === "self_healed");
  const failed = rawStatus === "failed" || payload?.ok === false;
  return {
    skillId,
    status: failed ? "failed" : selfHealed ? "self_healed" : "zero_token_ok",
    durationMs: asNumber(payload?.durationMs, elapsedMs),
    tokensUsed: asNumber(payload?.tokensUsed, selfHealed ? 1 : 0),
    output: asString(payload?.output || payload?.summary) || undefined,
    healedReason: asString(payload?.healedReason || payload?.fallbackReason) || undefined,
    error: asString(payload?.error) || undefined,
  };
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "$0.00";
  if (amount < 0.01) return "<$0.01";
  return `$${amount.toFixed(2)}`;
}
