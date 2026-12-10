import { ORPCError } from "@orpc/server";
import type {
  AgentHomeStore,
  ArtifactStore,
  JobPublisher,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import { toComputerRef, wakeRun } from "@rakazo/adapters";
import type {
  Actor,
  FleetBotSummary,
  FleetInboxItem,
  FleetInboxResolveItem,
  FleetOverview,
  FleetRunStatus,
} from "@rakazo/contracts";
import {
  CreateCompiledSkillInputSchema,
  FleetInboxResolveRequestSchema,
  RunCompiledSkillInputSchema,
} from "@rakazo/contracts";
import {
  ACTIVE_RUN_STATUSES,
  ClientError,
  fallbackProfilesAfterSwitch,
  isApprovalAskBlock,
} from "@rakazo/core";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  answerToolQuestion,
  isPrivateBot,
  memberVisibleWhere,
  PRIVATE_CHAT_COMPUTER_OFF,
  readVpnFallbackProfiles,
  resolveVpnSwitchPromptAtomic,
  runAsSystem,
  runAsTenant,
  storedMessageBlocks,
} from "@rakazo/db";
import { bestEffort, getLogger } from "@rakazo/logging";
import type { Hono } from "hono";
import type { SupervisorVpnEnv } from "../computer-vpn.js";
import {
  assertVpnProfilesVisible,
  bridgeNameForHomeKey,
  buildBotVpnStatus,
  fetchSupervisorVpnStatus,
  setSupervisorHomeVpn,
  supervisorVpnCredentials,
} from "../computer-vpn.js";
import { answerComputerRequest } from "../computers/computer-control.js";
import type { RouterDeps } from "../router.js";
import { listCompiledSkills, runCompiledSkill, saveCompiledSkill } from "./fleet-skills.js";
import { requestBodyLimit } from "./request-body-limit.js";
import { crossSiteCookieGet, crossSiteCookieRequest } from "./rpc-route.js";

/**
 * The reason shown for an inbox item that could not be resolved. This route's own refusals are
 * plain Errors and client errors; anything else (database, network) is logged, not shown.
 */
export function fleetResolveError(error: unknown): string {
  if (error instanceof ClientError) return error.message;
  if (error instanceof ORPCError && error.status < 500) return error.message;
  if (error instanceof Error && Object.getPrototypeOf(error) === Error.prototype)
    return error.message;
  getLogger().warn("fleet inbox item failed", { error: String(error) });
  return "Could not resolve this item. Try again.";
}

const PREVIEW_CACHE_TTL_MS = 900;
const PREVIEW_CACHE_MAX_ENTRIES = 128;

interface CachedPreview {
  contentType: string;
  bytes: Uint8Array;
  fetchedAt: number;
}

export interface FleetRoutesDeps {
  prisma: PrismaClient;
  sandbox: SandboxProvider;
  home: AgentHomeStore;
  artifacts: ArtifactStore;
  events: ThreadEvents;
  jobs: JobPublisher;
  env: SupervisorVpnEnv & Parameters<typeof crossSiteCookieRequest>[1];
  routerDeps: RouterDeps;
  sessionActor: (request: Request) => Promise<Actor | null>;
}

async function authorizedSpaces(
  prisma: PrismaClient,
  userId: string,
  requestedSpaceId?: string,
): Promise<Map<string, string>> {
  const memberships = await runAsSystem("fleet.authorized_spaces", () =>
    prisma.spaceMember.findMany({
      where: {
        userId,
        ...(requestedSpaceId ? { spaceId: requestedSpaceId } : {}),
        space: { pausedAt: null, deletingAt: null },
      },
      select: { spaceId: true, space: { select: { id: true, name: true } } },
    }),
  );
  const map = new Map<string, string>();
  for (const row of memberships) {
    if (row.space) map.set(row.space.id, row.space.name);
  }
  return map;
}

function classifyRunStatus(
  activeStatuses: readonly string[],
  hasFailedLatest: boolean,
): FleetRunStatus {
  if (activeStatuses.includes("waiting_takeover")) return "waiting_takeover";
  if (activeStatuses.includes("waiting_input")) return "waiting_input";
  if (activeStatuses.some((s) => s === "running" || s === "leased" || s === "queued")) {
    return "working";
  }
  return hasFailedLatest ? "failed" : "idle";
}

function startOfUtcDay(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function mountFleetRoutes(app: Hono, deps: FleetRoutesDeps): void {
  const previewCache = new Map<string, CachedPreview>();

  const requireActor = async (request: Request): Promise<Actor | null> =>
    deps.sessionActor(request);

  app.get("/api/fleet/overview", async (c) => {
    const actor = await requireActor(c.req.raw);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const spaceFilter = c.req.query("spaceId")?.trim() || undefined;
    const spaces = await authorizedSpaces(deps.prisma, actor.userId, spaceFilter);
    const spaceIds = [...spaces.keys()];
    if (spaceIds.length === 0) {
      const empty: FleetOverview = {
        generatedAt: new Date().toISOString(),
        summary: {
          totalBots: 0,
          workingCount: 0,
          needsAttentionCount: 0,
          vpnAlertsCount: 0,
          todayCostUsd: 0,
        },
        bots: [],
      };
      return c.json(empty);
    }

    const dayStart = startOfUtcDay();
    const [bots, activeRuns, todayUsage, pendingVpnPrompts, vpnStatus] = await Promise.all([
      runAsSystem("fleet.overview.bots", () =>
        deps.prisma.bot.findMany({
          where: { spaceId: { in: spaceIds }, archivedAt: null },
          orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
          select: {
            id: true,
            spaceId: true,
            name: true,
            description: true,
            color: true,
            conversationMode: true,
            updatedAt: true,
            thread: { select: { id: true, nextMessageSeq: true } },
            memberThreads: {
              where: { memberUserId: actor.userId },
              select: { id: true, nextMessageSeq: true },
            },
            computer: {
              select: {
                id: true,
                scope: true,
                homeKey: true,
                state: true,
                vpnProfile: true,
                vpnLocked: true,
                vpnFallbackProfiles: true,
                vpnAutoFallback: true,
              },
            },
          },
        }),
      ),
      runAsSystem("fleet.overview.runs", () =>
        deps.prisma.run.findMany({
          where: {
            spaceId: { in: spaceIds },
            status: { in: [...ACTIVE_RUN_STATUSES] },
            thread: memberVisibleWhere(actor.userId),
          },
          orderBy: [{ createdAt: "desc" }],
          select: { id: true, botId: true, status: true, trigger: true },
        }),
      ),
      runAsSystem("fleet.overview.usage", () =>
        deps.prisma.usageRecord.groupBy({
          by: ["botId", "userId"],
          where: {
            spaceId: { in: spaceIds },
            createdAt: { gte: dayStart },
            botId: { not: null },
          },
          _sum: { costUsd: true },
        }),
      ),
      runAsSystem("fleet.overview.vpn_prompts", () =>
        deps.prisma.vpnSwitchPrompt.findMany({
          where: { spaceId: { in: spaceIds }, status: "pending" },
          select: { id: true, computerId: true, botId: true },
        }),
      ),
      fetchSupervisorVpnStatus(deps.env),
    ]);

    const privateBotIds = new Set(bots.filter((bot) => isPrivateBot(bot)).map((bot) => bot.id));
    const viewerThreadFor = (bot: (typeof bots)[number]) =>
      isPrivateBot(bot) ? (bot.memberThreads[0] ?? null) : bot.thread;
    const threadIds = bots.flatMap((bot) => {
      const thread = viewerThreadFor(bot);
      return thread ? [thread.id] : [];
    });
    const threadReads =
      threadIds.length > 0
        ? await runAsSystem("fleet.overview.reads", () =>
            deps.prisma.threadRead.findMany({
              where: { userId: actor.userId, threadId: { in: threadIds } },
              select: { threadId: true, lastReadSeq: true },
            }),
          )
        : [];
    const readSeqByThread = new Map(threadReads.map((row) => [row.threadId, row.lastReadSeq]));

    const runsByBot = new Map<string, Array<{ id: string; status: string; trigger: string }>>();
    for (const run of activeRuns) {
      const list = runsByBot.get(run.botId) ?? [];
      list.push(run);
      runsByBot.set(run.botId, list);
    }
    const costByBot = new Map<string, number>();
    let todayCostUsd = 0;
    for (const row of todayUsage) {
      if (!row.botId) continue;
      if (privateBotIds.has(row.botId) && row.userId !== actor.userId) continue;
      const cost = Number(row._sum.costUsd ?? 0);
      costByBot.set(row.botId, (costByBot.get(row.botId) ?? 0) + cost);
      todayCostUsd += cost;
    }

    const promptCountByComputer = new Map<string, number>();
    for (const prompt of pendingVpnPrompts) {
      promptCountByComputer.set(
        prompt.computerId,
        (promptCountByComputer.get(prompt.computerId) ?? 0) + 1,
      );
    }

    let workingCount = 0;
    let needsAttentionCount = 0;
    let vpnAlertsCount = pendingVpnPrompts.length;
    const alertedComputerIds = new Set<string>();

    const botSummaries: FleetBotSummary[] = bots.map((bot) => {
      const isPrivate = isPrivateBot(bot);
      const viewerThread = viewerThreadFor(bot);
      const botRuns = runsByBot.get(bot.id) ?? [];
      const runStatus = classifyRunStatus(
        botRuns.map((r) => r.status),
        false,
      );
      const pendingApprovalsCount = botRuns.filter(
        (r) => r.status === "waiting_input" || r.status === "waiting_takeover",
      ).length;
      if (runStatus === "working") workingCount += 1;
      if (pendingApprovalsCount > 0) needsAttentionCount += 1;

      const computer = isPrivate ? null : bot.computer;
      const vpnInfo = computer
        ? buildBotVpnStatus(
            bot.id,
            computer,
            vpnStatus.bridges[bridgeNameForHomeKey(computer.homeKey)],
            vpnStatus.hostIp,
            vpnStatus.hostCountry,
          )
        : null;
      if (
        computer &&
        vpnInfo &&
        (vpnInfo.state === "blocked" || vpnInfo.state === "fallback") &&
        (promptCountByComputer.get(computer.id) ?? 0) === 0 &&
        !alertedComputerIds.has(computer.id)
      ) {
        alertedComputerIds.add(computer.id);
        vpnAlertsCount += 1;
      }

      const nextSeq = viewerThread?.nextMessageSeq ?? 0;
      const readSeq = viewerThread ? readSeqByThread.get(viewerThread.id) : undefined;
      const unreadCount =
        readSeq === undefined || nextSeq === 0 ? 0 : Math.max(0, nextSeq - 1 - readSeq);

      return {
        botId: bot.id,
        spaceId: bot.spaceId,
        spaceName: spaces.get(bot.spaceId) ?? "Space",
        threadId: viewerThread?.id ?? null,
        name: bot.name,
        description: bot.description ?? null,
        color: bot.color ?? null,
        avatarArtifactId: null,
        computerId: computer?.id ?? null,
        computerMode: computer ? (computer.scope === "dedicated" ? "dedicated" : "team") : null,
        computerState: computer?.state ?? null,
        runStatus,
        activeRunId: botRuns[0]?.id ?? null,
        activeRunTrigger: botRuns[0]?.trigger ?? null,
        unreadCount,
        pendingApprovalsCount,
        todayCostUsd: Number((costByBot.get(bot.id) ?? 0).toFixed(6)),
        vpnState: vpnInfo?.state ?? null,
        vpnProfile: vpnInfo?.vpnProfile ?? null,
        vpnCountry: vpnInfo?.exitCountry ?? null,
        vpnExitIp: vpnInfo?.exitIp ?? null,
        vpnLocked: vpnInfo?.vpnLocked ?? false,
        updatedAt: bot.updatedAt.toISOString(),
      };
    });

    const overview: FleetOverview = {
      generatedAt: new Date().toISOString(),
      summary: {
        totalBots: botSummaries.length,
        workingCount,
        needsAttentionCount,
        vpnAlertsCount,
        todayCostUsd: Number(todayCostUsd.toFixed(6)),
      },
      bots: botSummaries,
    };
    return c.json(overview);
  });

  app.get("/api/fleet/inbox", async (c) => {
    const actor = await requireActor(c.req.raw);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const spaceFilter = c.req.query("spaceId")?.trim() || undefined;
    const spaces = await authorizedSpaces(deps.prisma, actor.userId, spaceFilter);
    const spaceIds = [...spaces.keys()];
    if (spaceIds.length === 0) return c.json({ items: [] });

    const [waitingRuns, vpnPrompts] = await Promise.all([
      runAsSystem("fleet.inbox.runs", () =>
        deps.prisma.run.findMany({
          where: {
            spaceId: { in: spaceIds },
            userId: actor.userId,
            status: { in: ["waiting_input", "waiting_takeover", "running"] },
            thread: memberVisibleWhere(actor.userId),
          },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            spaceId: true,
            botId: true,
            threadId: true,
            status: true,
            createdAt: true,
            bot: { select: { name: true } },
          },
        }),
      ),
      runAsSystem("fleet.inbox.vpn_prompts", () =>
        deps.prisma.vpnSwitchPrompt.findMany({
          where: { spaceId: { in: spaceIds }, status: "pending" },
          orderBy: { createdAt: "desc" },
          include: {
            computer: {
              select: {
                id: true,
                bots: { where: { archivedAt: null }, take: 1, select: { id: true, name: true } },
              },
            },
          },
        }),
      ),
    ]);

    const messageRunIds = waitingRuns
      .filter((run) => run.status === "waiting_input" || run.status === "running")
      .map((run) => run.id);
    const waitingMessages =
      messageRunIds.length > 0
        ? await runAsSystem("fleet.inbox.messages", () =>
            deps.prisma.message.findMany({
              where: { runId: { in: messageRunIds }, role: "bot" },
              orderBy: { seq: "desc" },
              select: { id: true, runId: true, threadId: true, blocks: true, createdAt: true },
            }),
          )
        : [];

    const items: FleetInboxItem[] = [];
    const seenApprovalMsgIds = new Set<string>();
    const runById = new Map(waitingRuns.map((run) => [run.id, run]));

    for (const message of waitingMessages) {
      if (!message.runId) continue;
      const run = runById.get(message.runId);
      if (!run) continue;
      const blocks = storedMessageBlocks(message);
      for (const block of blocks) {
        if (
          run.status === "waiting_input" &&
          block.kind === "ask" &&
          block.status !== "answered" &&
          block.input !== "secret"
        ) {
          if (seenApprovalMsgIds.has(message.id)) continue;
          seenApprovalMsgIds.add(message.id);
          const isApproval = isApprovalAskBlock(block);
          items.push({
            id: `ask:${message.id}`,
            kind: "approval",
            spaceId: run.spaceId,
            spaceName: spaces.get(run.spaceId) ?? "Space",
            botId: run.botId,
            botName: run.bot.name,
            threadId: message.threadId,
            runId: run.id,
            messageId: message.id,
            promptId: null,
            title: block.text,
            detail: block.detail ?? null,
            createdAt: message.createdAt.toISOString(),
            actions: isApproval
              ? [
                  { id: "approve", label: "Approve", variant: "primary" },
                  { id: "deny", label: "Deny", variant: "danger" },
                ]
              : (block.actions ?? []).map((a, idx) => ({
                  id: a.id,
                  label: a.label,
                  variant: idx === 0 ? "primary" : "default",
                })),
            metadata: {
              approvalEffectId: block.approvalEffectId ?? null,
              isApproval,
            },
          });
        } else if (
          run.status === "running" &&
          block.kind === "tool_question" &&
          block.status === "pending" &&
          Date.parse(block.expiresAt) > Date.now()
        ) {
          items.push({
            id: `tool_question:${message.id}`,
            kind: "tool_question",
            spaceId: run.spaceId,
            spaceName: spaces.get(run.spaceId) ?? "Space",
            botId: run.botId,
            botName: run.bot.name,
            threadId: message.threadId,
            runId: run.id,
            messageId: message.id,
            promptId: null,
            title: `${block.question.source}: ${block.question.message}`,
            detail: null,
            createdAt: message.createdAt.toISOString(),
            actions: [
              { id: "approve", label: "Submit", variant: "primary" },
              { id: "decline", label: "Decline", variant: "danger" },
            ],
            metadata: { fields: block.question.fields },
          });
        }
      }
    }

    for (const run of waitingRuns) {
      if (run.status !== "waiting_takeover") continue;
      items.push({
        id: `takeover:${run.id}`,
        kind: "takeover",
        spaceId: run.spaceId,
        spaceName: spaces.get(run.spaceId) ?? "Space",
        botId: run.botId,
        botName: run.bot.name,
        threadId: run.threadId,
        runId: run.id,
        messageId: null,
        promptId: null,
        title: `${run.bot.name} requested computer takeover`,
        detail: "Take control of the computer screen, then mark done or skip.",
        createdAt: run.createdAt.toISOString(),
        actions: [
          { id: "done", label: "Mark done", variant: "primary" },
          { id: "skip", label: "Skip", variant: "default" },
        ],
      });
    }

    for (const prompt of vpnPrompts) {
      const bot = prompt.computer.bots[0] ?? null;
      items.push({
        id: `vpn_switch:${prompt.id}`,
        kind: "vpn_switch",
        spaceId: prompt.spaceId,
        spaceName: spaces.get(prompt.spaceId) ?? "Space",
        botId: prompt.botId ?? bot?.id ?? null,
        botName: bot?.name ?? null,
        threadId: null,
        runId: null,
        messageId: null,
        promptId: prompt.id,
        title: `VPN "${prompt.failedProfile}" disconnected`,
        detail: prompt.suggestedProfile
          ? `Switch to fallback "${prompt.suggestedProfile}"${prompt.failureReason ? ` (${prompt.failureReason})` : ""}`
          : (prompt.failureReason ?? "Choose a working fallback VPN"),
        createdAt: prompt.createdAt.toISOString(),
        actions: [
          ...(prompt.suggestedProfile
            ? [
                {
                  id: "switch",
                  label: `Switch to ${prompt.suggestedProfile}`,
                  variant: "primary" as const,
                },
              ]
            : []),
          { id: "decline", label: "Keep Kill Switch", variant: "default" },
        ],
        metadata: {
          computerId: prompt.computerId,
          failedProfile: prompt.failedProfile,
          suggestedProfile: prompt.suggestedProfile,
        },
      });
    }

    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return c.json({ items });
  });

  app.post("/api/fleet/inbox/resolve", requestBodyLimit(64 * 1024), async (c) => {
    if (crossSiteCookieRequest(c.req.raw, deps.env)) {
      return c.json({ error: "Request origin is not allowed." }, 403);
    }
    const actor = await requireActor(c.req.raw);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const body = await bestEffort("parse fleet inbox resolve request", c.req.json());
    const parsed = FleetInboxResolveRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid resolve payload", issues: parsed.error.issues }, 400);
    }
    const batch: FleetInboxResolveItem[] =
      "items" in parsed.data ? parsed.data.items : [parsed.data];
    const spaces = await authorizedSpaces(deps.prisma, actor.userId);

    let resolved = 0;
    const failed: Array<{ id: string; error: string }> = [];

    for (const item of batch) {
      const itemId =
        item.id ?? `${item.kind}:${item.messageId ?? item.runId ?? item.promptId ?? "unknown"}`;
      if (!spaces.has(item.spaceId)) {
        failed.push({ id: itemId, error: "Forbidden space" });
        continue;
      }
      const spaceActor: Actor = { ...actor, spaceId: item.spaceId };
      try {
        if (item.kind === "approval") {
          if (!item.threadId || !item.runId || !item.messageId) {
            throw new Error("threadId, runId, and messageId are required");
          }
          const answer =
            item.answer ??
            (item.action === "approve"
              ? "allow"
              : item.action === "deny" || item.action === "cancel"
                ? "deny"
                : item.action);
          const ok = await runAsSystem("fleet.inbox.resolve_approval", () =>
            deps.events.answerRunInput({
              spaceId: spaceActor.spaceId,
              threadId: item.threadId!,
              runId: item.runId!,
              messageId: item.messageId!,
              answeredByUserId: spaceActor.userId,
              answer,
            }),
          );
          if (!ok) throw new Error("Prompt is no longer awaiting an answer");
          await wakeRun(deps.jobs, item.runId);
          resolved += 1;
        } else if (item.kind === "tool_question") {
          if (!item.threadId || !item.messageId) {
            throw new Error("threadId and messageId are required");
          }
          const action =
            item.action === "approve" || item.action === "answer" ? "accept" : "decline";
          const committed = await runAsSystem("fleet.inbox.resolve_tool_question", () =>
            answerToolQuestion(deps.prisma, {
              spaceId: spaceActor.spaceId,
              threadId: item.threadId!,
              messageId: item.messageId!,
              userId: spaceActor.userId,
              action,
              values: item.values,
            }),
          );
          if (!committed) throw new Error("Tool question is no longer pending");
          await deps.events.notify(committed.threadId, committed.seq);
          resolved += 1;
        } else if (item.kind === "takeover") {
          if (!item.botId) throw new Error("botId is required");
          const reason = item.action === "skip" || item.action === "cancel" ? "skipped" : "done";
          const answered = await runAsSystem("fleet.inbox.resolve_takeover", () =>
            answerComputerRequest(deps.routerDeps, spaceActor, item.botId!, reason, item.runId),
          );
          if (!answered) throw new Error("Computer takeover is no longer waiting");
          resolved += 1;
        } else if (item.kind === "vpn_switch") {
          if (!item.promptId) throw new Error("promptId is required");
          await runAsSystem("fleet.inbox.resolve_vpn_switch", async () => {
            const prompt = await deps.prisma.vpnSwitchPrompt.findFirst({
              where: { id: item.promptId!, spaceId: spaceActor.spaceId },
              include: {
                computer: {
                  select: {
                    id: true,
                    homeKey: true,
                    vpnProfile: true,
                    vpnLocked: true,
                    vpnFallbackProfiles: true,
                  },
                },
              },
            });
            if (prompt?.status !== "pending") {
              throw new Error("VPN switch prompt is no longer pending");
            }
            if (item.action === "decline" || item.action === "deny" || item.action === "cancel") {
              const claimed = await resolveVpnSwitchPromptAtomic(deps.prisma, {
                promptId: prompt.id,
                spaceId: spaceActor.spaceId,
                status: "declined",
                resolvedByUserId: spaceActor.userId,
                resolvedProfile: null,
              });
              if (!claimed) throw new Error("VPN switch prompt is no longer pending");
              return;
            }
            const targetProfile = item.targetProfile ?? prompt.suggestedProfile;
            if (!targetProfile) throw new Error("Choose a fallback VPN profile to switch to");
            await assertVpnProfilesVisible(deps.env, spaceActor.spaceId, [targetProfile]);
            const claimed = await resolveVpnSwitchPromptAtomic(deps.prisma, {
              promptId: prompt.id,
              spaceId: spaceActor.spaceId,
              status: "switched",
              resolvedByUserId: spaceActor.userId,
              resolvedProfile: targetProfile,
            });
            if (!claimed) throw new Error("VPN switch prompt is no longer pending");
            try {
              await setSupervisorHomeVpn(deps.env, prompt.computer.homeKey, {
                profile: targetProfile,
                locked: prompt.computer.vpnLocked,
              });
            } catch (error) {
              await deps.prisma.vpnSwitchPrompt
                .update({
                  where: { id: prompt.id },
                  data: {
                    status: "pending",
                    resolvedAt: null,
                    resolvedByUserId: null,
                    resolvedProfile: null,
                  },
                })
                .catch(() => undefined);
              throw error;
            }
            const currentFallbacks = readVpnFallbackProfiles(
              prompt.computer.id,
              prompt.computer.vpnFallbackProfiles,
            );
            const nextFallbacks = fallbackProfilesAfterSwitch(
              prompt.computer.vpnProfile,
              targetProfile,
              currentFallbacks,
            );
            await deps.prisma.computer.update({
              where: { id: prompt.computer.id },
              data: {
                vpnProfile: targetProfile,
                vpnFallbackProfiles: nextFallbacks,
                ...(item.enableAutoFallback ? { vpnAutoFallback: true } : {}),
              },
            });
          });
          await deps.events.publishSpaceChange?.(spaceActor.spaceId, "vpn");
          resolved += 1;
        }
      } catch (error) {
        failed.push({ id: itemId, error: fleetResolveError(error) });
      }
    }

    return c.json({ resolved, failed });
  });

  app.get("/api/fleet/computers/:botId/preview", async (c) => {
    if (crossSiteCookieGet(c.req.raw, deps.env)) {
      return c.json({ error: "Request origin is not allowed." }, 403);
    }
    const actor = await requireActor(c.req.raw);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const botId = c.req.param("botId");
    const spaces = await authorizedSpaces(deps.prisma, actor.userId);
    const bot = await runAsSystem("fleet.preview.bot", () =>
      deps.prisma.bot.findFirst({
        where: { id: botId, spaceId: { in: [...spaces.keys()] }, archivedAt: null },
        select: {
          id: true,
          spaceId: true,
          conversationMode: true,
          computer: {
            select: { id: true, kind: true, state: true, providerRef: true, homeKey: true },
          },
        },
      }),
    );
    if (!bot) return c.json({ error: "Bot not found" }, 404);
    if (isPrivateBot(bot)) return c.json({ error: PRIVATE_CHAT_COMPUTER_OFF }, 400);
    if (!bot.computer || bot.computer.state !== "running" || !bot.computer.providerRef) {
      return c.body(null, 204);
    }

    const now = Date.now();
    const cached = previewCache.get(bot.id);
    if (cached && now - cached.fetchedAt < PREVIEW_CACHE_TTL_MS) {
      return new Response(new Uint8Array(cached.bytes), {
        status: 200,
        headers: {
          "content-type": cached.contentType,
          "cache-control": "private, max-age=1",
        },
      });
    }

    let bytes: Uint8Array | null = null;
    let contentType = "image/jpeg";
    const creds = supervisorVpnCredentials(deps.env);
    if (creds && bot.computer.kind === "docker") {
      try {
        const res = await fetch(
          `${creds.url}/computers/${encodeURIComponent(bot.computer.providerRef)}/preview?w=480&q=65`,
          {
            headers: {
              authorization: `Bearer ${creds.token}`,
              "x-rakazo-bot-id": bot.id,
              "x-rakazo-space-id": bot.spaceId,
            },
            signal: AbortSignal.timeout(3_000),
          },
        );
        if (res.status === 204) return c.body(null, 204);
        if (res.ok) {
          const ct = res.headers.get("content-type") ?? "";
          if (ct.startsWith("image/")) {
            bytes = new Uint8Array(await res.arrayBuffer());
            contentType = ct.split(";")[0] ?? "image/jpeg";
          } else {
            const json = (await bestEffort("parse fleet preview json", res.json())) as {
              imageBase64?: string;
              mimeType?: string;
            } | null;
            if (json?.imageBase64) {
              bytes = new Uint8Array(Buffer.from(json.imageBase64, "base64"));
              contentType = json.mimeType ?? "image/jpeg";
            }
          }
        }
      } catch {
        // Fall through to sandbox observe fallback.
      }
    }

    if (!bytes) {
      try {
        const obs = await deps.sandbox.observe(toComputerRef(bot.computer), {
          operationId: `fleet.preview:${bot.id}`,
          traceId: `fleet.preview:${bot.id}`,
          spaceId: bot.spaceId,
          userId: actor.userId,
          botId: bot.id,
          signal: AbortSignal.timeout(4_000),
        });
        bytes = obs.image;
        contentType = obs.mimeType;
      } catch (error) {
        getLogger().debug("fleet.preview.unavailable", {
          botId: bot.id,
          error: error instanceof Error ? error.message : String(error),
        });
        return c.body(null, 204);
      }
    }

    if (!bytes || bytes.byteLength === 0) return c.body(null, 204);
    previewCache.delete(bot.id);
    previewCache.set(bot.id, { contentType, bytes, fetchedAt: Date.now() });
    while (previewCache.size > PREVIEW_CACHE_MAX_ENTRIES) {
      previewCache.delete(previewCache.keys().next().value!);
    }
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "content-type": contentType,
        "cache-control": "private, max-age=1",
      },
    });
  });

  const loadAuthorizedBotForSkills = async (actor: Actor, botId: string) => {
    const spaces = await authorizedSpaces(deps.prisma, actor.userId);
    return runAsSystem("fleet.skills.bot", () =>
      deps.prisma.bot.findFirst({
        where: { id: botId, spaceId: { in: [...spaces.keys()] }, archivedAt: null },
        select: {
          id: true,
          spaceId: true,
          userId: true,
          name: true,
          conversationMode: true,
          thread: { select: { id: true } },
          computer: {
            select: {
              id: true,
              scope: true,
              homeKey: true,
              kind: true,
              state: true,
              providerRef: true,
            },
          },
        },
      }),
    );
  };

  app.get("/api/fleet/skills/compiled", async (c) => {
    const actor = await requireActor(c.req.raw);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const botId = c.req.query("botId")?.trim();
    if (!botId) return c.json({ error: "botId query parameter is required" }, 400);
    const bot = await loadAuthorizedBotForSkills(actor, botId);
    if (!bot) return c.json({ error: "Bot not found" }, 404);
    if (isPrivateBot(bot)) return c.json({ error: PRIVATE_CHAT_COMPUTER_OFF }, 400);
    const spaceActor = { ...actor, spaceId: bot.spaceId };
    const skills = await runAsTenant(spaceActor, () => listCompiledSkills(deps, bot, spaceActor));
    return c.json({ skills });
  });

  app.post("/api/fleet/skills/compiled", requestBodyLimit(512 * 1024), async (c) => {
    if (crossSiteCookieRequest(c.req.raw, deps.env)) {
      return c.json({ error: "Request origin is not allowed." }, 403);
    }
    const actor = await requireActor(c.req.raw);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const body = await bestEffort("parse compiled skill request", c.req.json());
    const parsed = CreateCompiledSkillInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid compiled skill payload", issues: parsed.error.issues }, 400);
    }
    const bot = await loadAuthorizedBotForSkills(actor, parsed.data.botId);
    if (!bot) return c.json({ error: "Bot not found" }, 404);
    if (isPrivateBot(bot)) return c.json({ error: PRIVATE_CHAT_COMPUTER_OFF }, 400);
    if (!bot.computer) return c.json({ error: "Bot has no computer" }, 400);
    const spaceActor = { ...actor, spaceId: bot.spaceId };
    const skill = await runAsTenant(spaceActor, () =>
      saveCompiledSkill(deps, bot, spaceActor, parsed.data),
    );
    return c.json({ skill }, 201);
  });

  app.post("/api/fleet/skills/compiled/:skillId/run", requestBodyLimit(64 * 1024), async (c) => {
    if (crossSiteCookieRequest(c.req.raw, deps.env)) {
      return c.json({ error: "Request origin is not allowed." }, 403);
    }
    const actor = await requireActor(c.req.raw);
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    const skillId = c.req.param("skillId");
    const body = await c.req.json().catch(() => ({}));
    const raw = {
      ...(body && typeof body === "object" ? body : {}),
      botId: (body as { botId?: string })?.botId ?? c.req.query("botId"),
    };
    const parsed = RunCompiledSkillInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "Invalid run payload", issues: parsed.error.issues }, 400);
    }
    const bot = await loadAuthorizedBotForSkills(actor, parsed.data.botId);
    if (!bot) return c.json({ error: "Bot not found" }, 404);
    if (isPrivateBot(bot)) return c.json({ error: PRIVATE_CHAT_COMPUTER_OFF }, 400);
    if (!bot.computer) return c.json({ error: "Bot has no computer" }, 400);
    const spaceActor = { ...actor, spaceId: bot.spaceId };
    try {
      const result = await runAsTenant(spaceActor, () =>
        runCompiledSkill(deps, bot, spaceActor, skillId, {
          args: parsed.data.args,
          autoHeal: parsed.data.autoHeal,
        }),
      );
      return c.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message === "Compiled skill not found") return c.json({ error: message }, 404);
      getLogger().warn("fleet.skill.run_failed", {
        botId: bot.id,
        skillId,
        error: message,
      });
      return c.json({ error: "Failed to run compiled skill" }, 500);
    }
  });
}
