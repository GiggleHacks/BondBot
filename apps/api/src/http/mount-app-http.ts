import { createHmac } from "node:crypto";
import type {
  AgentHomeStore,
  ArtifactStore,
  BillingProvider,
  JobPublisher,
  JobQueueOrder,
  ManagedConnectorProvider,
  MessagingSurface,
  RealtimeFanout,
  SandboxProvider,
  SecretStore,
  TransactionalEmailProvider,
} from "@rakazo/adapter-kit";
import type {
  ComposioProvider,
  createMeetingServices,
  UserDeviceHub,
  UserDevices,
} from "@rakazo/adapters";
import type { createAuth } from "@rakazo/auth";
import { isBlockedAuthPath } from "@rakazo/auth";
import { SERVER_BUILD_HEADER } from "@rakazo/contracts";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";
import type { Logger } from "@rakazo/logging";
import { requestLogging } from "@rakazo/logging/hono";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { mountAccountExportRoute } from "../account/account-export.js";
import { mountAccountImportRoute } from "../account/account-import.js";
import { mountAuditExportRoute } from "../account/audit-export.js";
import { mountAuthCapabilities } from "../auth/auth-capabilities.js";
import { emptyAuthBodyAsJson, withAuthLibraryFailures } from "../auth/auth-library-failures.js";
import type { scimDirectory } from "../auth/directory-route.js";
import { preventSessionResponseCaching, requestSessions } from "../auth/request-session.js";
import { createAuthResponseAudit } from "../auth/security-audit.js";
import { isTrustedOrigin } from "../auth/trusted-origins.js";
import { mountUserDeviceRoutes } from "../auth/user-devices.js";
import { mountBillingRoutes } from "../billing/billing-webhook.js";
import type { prepareMcpAuthorization } from "../bot-access/public-api-routes.js";
import { mountBotAccess } from "../bot-access/public-api-routes.js";
import { mountBotAvatarFiles } from "../bots/bot-avatar-file.js";
import { mountVoiceHttpRoutes } from "../calls/voice.js";
import { mountLocalComputerHost } from "../computers/local-settings.js";
import { mountScreenTarget } from "../computers/screen-proxy.js";
import { storeInboundAttachment } from "../content/artifacts.js";
import { mountPageAppRoutes } from "../content/page-app-routes.js";
import { mountSharedPages } from "../content/shared-pages.js";
import { mountDevEmails } from "../email/dev-emails.js";
import type { apiEmail } from "../email/email.js";
import { mountEmailInboundRoute } from "../email/email-inbound.js";
import { marketingEmailRoutes } from "../email/marketing-email.js";
import type { AppEnv } from "../env.js";
import {
  isPublicPluginSubmissionPath,
  pluginSubmissionRoutes,
} from "../integrations/plugin-submissions.js";
import { mountMeetingCalendarHttp } from "../meetings/calendar/calendar-routes.js";
import { mountMeetingWebhook } from "../meetings/meeting-routes.js";
import { startMessagingRuntime } from "../messaging/messaging-runtime.js";
import type { createRouter, RouterDeps } from "../router.js";
import { handleHttpError } from "../rpc-errors.js";
import type { SpaceDeletionDeps } from "../spaces/space-deletion.js";
import { afterSpaceDeparture } from "../spaces/space-departure.js";
import { cspReportRoutes } from "../telemetry/csp-report.js";
import { monitoringRoutes } from "../telemetry/monitoring.js";
import { mountVoiceNotes } from "../voice/mount-voice-notes.js";
import { mountWebhookHttpRoutes } from "../webhooks/webhook.js";
import { mountAppAssociation } from "./app-association.js";
import { clientSurfaceLogging } from "./client-build.js";
import type { createClientIpResolver } from "./client-ip.js";
import { clientIpMiddleware, requestClientIp, withClientIp } from "./client-ip.js";
import { mountFleetRoutes } from "./fleet-routes.js";
import { databaseProbe, healthRoutes, QUIET_HEALTH_PATHS } from "./health.js";
import { trackInFlightRequests } from "./in-flight-requests.js";
import { mountApiRequestBodyLimits } from "./request-body-limit.js";
import { mountRpcRoute } from "./rpc-route.js";
import { mountScriptAssets } from "./script-assets.js";
import { SYSTEM_CONTEXT_PATHS } from "./system-context-routes.js";
import { mountFileRoutes } from "./upload-routes.js";

type MeetingServices = Awaited<ReturnType<typeof createMeetingServices>>;
type ApiEmailBundle = ReturnType<typeof apiEmail>;

export interface MountAppHttpParams {
  env: AppEnv;
  logger: Logger;
  clientIp: ReturnType<typeof createClientIpResolver>;
  auth: ReturnType<typeof createAuth>;
  prisma: PrismaClient;
  realtime: RealtimeFanout;
  secrets: SecretStore;
  artifacts: ArtifactStore;
  home: AgentHomeStore;
  sandbox: SandboxProvider;
  jobs: JobPublisher & JobQueueOrder;
  events: ThreadEvents;
  email?: TransactionalEmailProvider;
  localEmailEmulator: ApiEmailBundle["localEmailEmulator"];
  onEmailError: (error: unknown) => void;
  billing?: RouterDeps["billing"];
  billingProvider?: BillingProvider;
  directory: Awaited<ReturnType<typeof scimDirectory>>;
  pushTokens: RouterDeps["pushTokens"];
  deviceSessions: { prisma: PrismaClient; devices: UserDevices };
  meetings: MeetingServices["meetings"];
  meetingProvider: MeetingServices["provider"];
  meetingMedia?: { mount(app: Hono): void };
  meetingCalendar: MeetingServices["calendar"];
  userDeviceHub?: UserDeviceHub;
  userDevices?: UserDevices;
  userDeviceSecret: string;
  messaging?: MessagingSurface;
  messagingInstallations?: RouterDeps["messagingInstallations"];
  messagingDelivery?: RouterDeps["messagingDelivery"];
  teamChat?: Parameters<typeof startMessagingRuntime>[0]["teamChat"];
  mcpAuth: Awaited<ReturnType<typeof prepareMcpAuthorization>>;
  routerDeps: RouterDeps;
  router: ReturnType<typeof createRouter>;
  spaceDeletionDeps: SpaceDeletionDeps;
  composio?: ComposioProvider;
  pipedream?: ManagedConnectorProvider;
  digitalocean?: { describe(): { id: string } };
}

export async function mountAppHttp(params: MountAppHttpParams) {
  const {
    env,
    logger,
    clientIp,
    auth,
    prisma,
    realtime,
    secrets,
    artifacts,
    home,
    sandbox,
    jobs,
    events,
    email,
    localEmailEmulator,
    onEmailError,
    billing,
    billingProvider,
    directory,
    pushTokens,
    deviceSessions,
    meetings,
    meetingProvider,
    meetingMedia,
    meetingCalendar,
    userDeviceHub,
    userDevices,
    userDeviceSecret,
    messaging,
    messagingInstallations,
    messagingDelivery,
    teamChat,
    mcpAuth,
    routerDeps,
    router,
    spaceDeletionDeps,
    composio,
    pipedream,
    digitalocean,
  } = params;

  const app = new Hono();
  app.onError(handleHttpError);
  const inFlight = trackInFlightRequests();
  app.use("*", inFlight.middleware);
  app.use("*", requestLogging(logger, { quietWhenOk: QUIET_HEALTH_PATHS }));
  app.use("*", clientSurfaceLogging());
  app.use("*", clientIpMiddleware(clientIp, env.clientIpHeader));
  app.use(
    "*",
    cors({
      origin: (origin, c) => {
        if (isPublicPluginSubmissionPath(c.req.path)) return "*";
        if (!origin) return env.webOrigin;
        return isTrustedOrigin(origin, env) ? origin : "";
      },
      credentials: true,
      exposeHeaders: [SERVER_BUILD_HEADER, "x-voice-id"],
    }),
  );
  const { readSession, sendRenewedCookies, requestSession, sessionActor } = requestSessions({
    auth,
    prisma,
  });
  app.use("*", sendRenewedCookies);
  preventSessionResponseCaching(app);
  mountAppAssociation(app, env);
  if (env.nodeEnv === "development") mountDevEmails(app, localEmailEmulator);
  app.route(
    "/",
    monitoringRoutes(
      env.browserMonitoring,
      fetch,
      async (request) => (await readSession(request))?.user.id,
    ),
  );
  app.route("/", cspReportRoutes(requestClientIp));
  app.route(
    "/",
    pluginSubmissionRoutes({
      prisma,
      email,
      adminEmails: env.adminEmails,
      webOrigin: env.webOrigin,
      clientIp: requestClientIp,
      onEmailError,
    }),
  );
  app.route("/", marketingEmailRoutes(prisma, env.authSecret));
  mountApiRequestBodyLimits(app);
  mountScreenTarget(app, prisma, env.screenProxySecret);
  mountScriptAssets(app);
  mountBotAvatarFiles(app, prisma, async (request) => (await readSession(request, true))?.user.id);
  mountSharedPages(app, { prisma, artifacts }, requestClientIp);
  mountPageAppRoutes(app, { ...routerDeps, sessionActor }, requestClientIp);
  const auditAuthResponse = createAuthResponseAudit();
  for (const [path, reason] of SYSTEM_CONTEXT_PATHS) {
    app.use(path, (_c, next) => runAsSystem(reason, next));
  }
  directory?.mount(app, {
    prisma,
    pushTokens,
    devices: deviceSessions,
    events,
    meetingCalendar,
    afterDeparture: (actor, departure) =>
      afterSpaceDeparture(
        { prisma, sandbox, jobs, events, meetings, meetingCalendar },
        actor,
        departure,
      ),
  });
  mountAuthCapabilities(app, { env, auth, email, billing, prisma });
  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    const path = new URL(c.req.url).pathname.replace("/api/auth", "");
    if (isBlockedAuthPath(path)) {
      return c.json({ error: "Not available in version 1" }, 404);
    }
    const ip = requestClientIp(c);
    const response = await withAuthLibraryFailures(() =>
      auth.handler(withClientIp(emptyAuthBodyAsJson(c.req.raw), ip)),
    );
    await auditAuthResponse(path, ip, response);
    return response;
  });
  mountLocalComputerHost(app, {
    token: env.desktopStackToken,
    sandboxProvider: env.sandboxProvider,
    prisma,
  });
  if (userDeviceHub && userDevices) {
    mountUserDeviceRoutes(app, {
      prisma,
      hub: userDeviceHub,
      devices: userDevices,
      forwardSecret: userDeviceSecret,
      pairingSecret: createHmac("sha256", env.encryptionKey)
        .update("rakazo:user-device-pair:v1")
        .digest("hex"),
      session: async (request) => {
        const found = await readSession(request);
        return found ? { userId: found.user.id, sessionId: found.session.id } : null;
      },
      trustedOrigin: (origin) => isTrustedOrigin(origin, env),
    });
  }
  if (messagingInstallations) {
    // Slack's registered redirect; the signed-in app finishes it so only the installer can.
    app.get("/api/v1/messaging/install/slack/callback", (c) => {
      const target = new URL("/messaging/slack/callback", env.webOrigin);
      target.search = new URL(c.req.url).search;
      return c.redirect(target.toString());
    });
  }
  mountRpcRoute(app, router, requestSession, env);
  mountFleetRoutes(app, {
    prisma,
    sandbox,
    home,
    artifacts,
    events,
    jobs,
    env,
    routerDeps,
    sessionActor,
  });
  mountBotAccess(app, { ...routerDeps, router, encryptionKey: env.encryptionKey }, mcpAuth);
  mountAccountExportRoute(app, { prisma, auth, artifacts, home });
  mountAuditExportRoute(app, { prisma, sessionActor, env });
  mountVoiceHttpRoutes(app, { prisma, secrets, env }, (c) => sessionActor(c.req.raw), env);
  const voiceNotes = mountVoiceNotes(
    app,
    { prisma, secrets, artifacts, events, jobs, sandbox },
    env,
    (c) => sessionActor(c.req.raw),
  );
  mountFileRoutes(app, { prisma, artifacts, events, env }, sessionActor);
  mountAccountImportRoute(
    app,
    { ...spaceDeletionDeps, maxArtifactBytes: env.maxUploadSizeBytes, realtime },
    sessionActor,
  );
  if (meetingProvider) mountMeetingWebhook(app, meetings);
  meetingMedia?.mount(app);
  if (meetingCalendar) mountMeetingCalendarHttp(app, meetingCalendar, sessionActor);
  mountWebhookHttpRoutes(app, { prisma, secrets, events, jobs });
  if (env.inboundEmail) {
    mountEmailInboundRoute(app, {
      prisma,
      events,
      jobs,
      ...env.inboundEmail,
      storeAttachment: ({ spaceId, userId, ...input }) =>
        storeInboundAttachment(
          { prisma, artifacts, maxUploadSizeBytes: env.maxUploadSizeBytes },
          { spaceId, userId },
          input,
        ),
    });
  }
  if (billing && billingProvider) {
    mountBillingRoutes(app, {
      billing,
      provider: billingProvider,
      webOrigin: env.webOrigin,
      authenticate: sessionActor,
    });
  }
  const messagingRuntime =
    messaging && messagingDelivery && teamChat
      ? await startMessagingRuntime({
          app,
          prisma,
          events,
          jobs,
          sandbox,
          secrets,
          artifacts,
          env,
          messaging,
          messagingInstallations,
          delivery: messagingDelivery,
          teamChat,
        })
      : undefined;

  app.route(
    "/",
    healthRoutes(
      () => ({
        runtime: env.agentRuntime,
        sandbox: env.sandboxProvider,
        integrations: [composio, pipedream, digitalocean].flatMap((provider) =>
          provider ? [provider.describe().id] : [],
        ),
        messaging: Boolean(messaging),
        email: email?.describe().id ?? null,
        billing: billingProvider?.describe().id ?? null,
        jobs: env.wakeupDriver,
        realtime: realtime.describe().id,
        secrets: secrets.describe(),
        degraded: secrets.describe().capabilities.degraded ?? false,
        revision: env.gitSha ?? null,
      }),
      databaseProbe(prisma),
    ),
  );

  return { app, inFlight, voiceNotes, messagingRuntime };
}
