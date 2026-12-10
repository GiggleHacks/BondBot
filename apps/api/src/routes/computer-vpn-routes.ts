import { ORPCError } from "@orpc/server";
import { switchBotComputer } from "@rakazo/adapters";
import { fallbackProfilesAfterSwitch, normalizeFallbackProfiles } from "@rakazo/core";
import {
  assertCanChangeBot,
  IsolationError,
  listPendingVpnSwitchPrompts,
  readVpnFallbackProfiles,
  resolvePendingPromptsForComputer,
  resolveVpnSwitchPromptAtomic,
} from "@rakazo/db";
import { canManageBondbotUpdate } from "../bondbot-update/bondbot-update-service.js";
import {
  addVpnProfiles,
  assembleVpnOverview,
  assertVpnProfilesVisible,
  buildBotVpnStatus,
  clearSupervisorVpnCooldown,
  fetchSupervisorVpnStatus,
  removeVpnProfile,
  rotateBotComputerVpn,
  setSupervisorHomeVpn,
  setupSupervisorVpn,
  testVpnProfile,
} from "../computer-vpn.js";
import type { RouterContext } from "./context.js";

const BOT_VPN_SELECT = {
  id: true,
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
} as const;

export function computerVpnRoutes(ctx: RouterContext) {
  const { deps, repos, authed } = ctx;

  async function loadOverview(
    actor: Parameters<typeof canManageBondbotUpdate>[1],
    overrideSupervisorStatus?: Awaited<ReturnType<typeof fetchSupervisorVpnStatus>>,
    overrideCanManage?: boolean,
  ) {
    const [bots, supervisorStatus, pendingPrompts] = await Promise.all([
      deps.prisma.bot.findMany({
        where: { spaceId: actor.spaceId, archivedAt: null },
        select: BOT_VPN_SELECT,
      }),
      overrideSupervisorStatus ?? fetchSupervisorVpnStatus(deps.env),
      listPendingVpnSwitchPrompts(deps.prisma, actor.spaceId),
    ]);
    // Skip admin DB lookup when VPN + Kill Switch are already operational.
    const needsSetupPermissionCheck =
      overrideCanManage === undefined &&
      (!supervisorStatus.supported || !supervisorStatus.killSwitchAvailable);
    const canManageSetup =
      overrideCanManage ??
      (needsSetupPermissionCheck ? await canManageBondbotUpdate(deps, actor) : undefined);
    return assembleVpnOverview(
      bots,
      supervisorStatus,
      actor.spaceId,
      canManageSetup,
      pendingPrompts,
    );
  }

  return {
    vpnState: authed.computer.vpnState.handler(async ({ context }) => loadOverview(context.actor)),
    setupVpn: authed.computer.setupVpn.handler(async ({ context }) => {
      if (!(await canManageBondbotUpdate(deps, context.actor))) {
        throw new ORPCError("FORBIDDEN", {
          message: "Only this server's admin can install or enable VPN support.",
        });
      }
      const supervisorStatus = await setupSupervisorVpn(deps.env);
      return loadOverview(context.actor, supervisorStatus, true);
    }),
    addVpnProfiles: authed.computer.addVpnProfiles.handler(({ context, input }) =>
      addVpnProfiles(deps.env, context.actor.spaceId, input),
    ),
    removeVpnProfile: authed.computer.removeVpnProfile.handler(async ({ context, input }) => {
      await removeVpnProfile(deps.prisma, deps.env, context.actor.spaceId, input.id);
      return { ok: true as const };
    }),
    testVpnProfile: authed.computer.testVpnProfile.handler(({ context, input }) =>
      testVpnProfile(deps.env, context.actor.spaceId, input.id),
    ),
    setVpn: authed.computer.setVpn.handler(async ({ context, input }) => {
      let bot = await repos.getBot(context.actor, input.botId);
      if (!bot.computer) throw new IsolationError();
      // VPN and Kill Switch are bot settings: a private bot's are its creator's or an owner's.
      await assertCanChangeBot(deps.prisma, context.actor, bot);

      if (input.locked && !input.profile) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Select a VPN country before enabling Kill Switch lock",
        });
      }

      if (input.switchToDedicated && bot.computer.scope === "team") {
        const { switched } = await switchBotComputer(
          { ...deps, repos },
          context.actor,
          bot.id,
          "dedicated",
        );
        if (switched)
          deps.analytics?.capture(context.actor.userId, {
            name: "bot_setting_changed",
            setting: "computer",
          });
        bot = await repos.getBot(context.actor, input.botId);
        if (!bot.computer) throw new IsolationError();
      }

      const idsToCheck: string[] = [];
      if (input.profile !== null && input.profile !== bot.computer.vpnProfile) {
        idsToCheck.push(input.profile);
      }
      if (input.fallbackProfiles?.length) {
        idsToCheck.push(...input.fallbackProfiles);
      }
      const visibleIds =
        idsToCheck.length > 0
          ? await assertVpnProfilesVisible(deps.env, context.actor.spaceId, idsToCheck)
          : undefined;

      if (bot.computer.vpnLocked && input.profile === null) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Unlock Kill Switch before switching to Direct",
        });
      }

      const currentFallbacks = readVpnFallbackProfiles(
        bot.computer.id,
        bot.computer.vpnFallbackProfiles,
      );
      const nextFallbacks =
        input.fallbackProfiles !== undefined
          ? normalizeFallbackProfiles(input.profile, input.fallbackProfiles, visibleIds)
          : normalizeFallbackProfiles(input.profile, currentFallbacks);
      const nextAutoFallback =
        input.autoFallback !== undefined ? input.autoFallback : bot.computer.vpnAutoFallback;

      const hostChanged =
        input.profile !== bot.computer.vpnProfile || input.locked !== bot.computer.vpnLocked;
      const bridgeState = hostChanged
        ? await setSupervisorHomeVpn(deps.env, bot.computer.homeKey, {
            profile: input.profile,
            locked: input.locked,
          })
        : undefined;

      const updatedComputer = await deps.prisma.computer.update({
        where: { id: bot.computer.id },
        data: {
          vpnProfile: input.profile,
          vpnLocked: input.locked,
          vpnFallbackProfiles: nextFallbacks,
          vpnAutoFallback: nextAutoFallback,
        },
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
      });

      if (input.profile !== bot.computer.vpnProfile) {
        await resolvePendingPromptsForComputer(deps.prisma, bot.computer.id, "switched", {
          resolvedByUserId: context.actor.userId,
          resolvedProfile: input.profile,
        });
      }

      return buildBotVpnStatus(bot.id, updatedComputer, bridgeState, null, null);
    }),
    resolveVpnSwitchPrompt: authed.computer.resolveVpnSwitchPrompt.handler(
      async ({ context, input }) => {
        const prompt = await deps.prisma.vpnSwitchPrompt.findFirst({
          where: { id: input.promptId, spaceId: context.actor.spaceId },
          include: {
            computer: {
              select: {
                id: true,
                homeKey: true,
                vpnProfile: true,
                vpnLocked: true,
                vpnFallbackProfiles: true,
                vpnAutoFallback: true,
              },
            },
          },
        });
        if (prompt?.status !== "pending") {
          return loadOverview(context.actor);
        }

        if (input.action === "decline") {
          await resolveVpnSwitchPromptAtomic(deps.prisma, {
            promptId: prompt.id,
            spaceId: context.actor.spaceId,
            status: "declined",
            resolvedByUserId: context.actor.userId,
            resolvedProfile: null,
          });
          return loadOverview(context.actor);
        }

        const targetProfile = input.targetProfile ?? prompt.suggestedProfile;
        if (!targetProfile) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Choose a working fallback VPN to switch to.",
          });
        }
        await assertVpnProfilesVisible(deps.env, context.actor.spaceId, [targetProfile]);

        // Claim before touching the host, so a concurrent decline or switch cannot leave the host
        // on a VPN the database does not record (the fleet inbox resolves prompts the same way).
        const claimed = await resolveVpnSwitchPromptAtomic(deps.prisma, {
          promptId: prompt.id,
          spaceId: context.actor.spaceId,
          status: "switched",
          resolvedByUserId: context.actor.userId,
          resolvedProfile: targetProfile,
        });
        if (claimed) {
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
              ...(input.enableAutoFallback ? { vpnAutoFallback: true } : {}),
            },
          });
        }

        return loadOverview(context.actor);
      },
    ),
    rotateVpn: authed.computer.rotateVpn.handler(async ({ context, input }) => {
      const bot = await repos.getBot(context.actor, input.botId);
      if (!bot.computer) throw new IsolationError();
      await assertCanChangeBot(deps.prisma, context.actor, bot);
      return rotateBotComputerVpn(
        deps.prisma,
        deps.env,
        context.actor.spaceId,
        { id: bot.id, computer: bot.computer },
        input,
      );
    }),
    clearVpnCooldown: authed.computer.clearVpnCooldown.handler(({ context, input }) =>
      clearSupervisorVpnCooldown(deps.env, context.actor.spaceId, input.id, input.domain),
    ),
  };
}
