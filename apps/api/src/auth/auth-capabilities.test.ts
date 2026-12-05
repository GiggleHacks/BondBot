import { Hono } from "hono";
import { expect, it } from "vitest";
import { loadEnv } from "../env.js";
import { mountAuthCapabilities } from "./auth-capabilities.js";

const base = {
  DATABASE_URL: "postgres://rakazo:rakazo@127.0.0.1:5433/rakazo",
  NODE_ENV: "test",
};

async function capabilities(saved: Record<string, unknown> | null) {
  const app = new Hono();
  mountAuthCapabilities(app, {
    env: loadEnv(base),
    auth: {
      ssoAvailability: () => undefined,
      registrationOpen: () => true,
      emailCodeSignIn: false,
      passkeyRpId: null,
    },
    email: undefined,
    billing: undefined,
    prisma: { deploymentSettings: { findUnique: async () => saved } },
  } as unknown as Parameters<typeof mountAuthCapabilities>[1]);
  return (await app.request("/api/auth/capabilities")).json();
}

it("publishes the saved sign-up page and signed-out redirect settings", async () => {
  expect(await capabilities(null)).toMatchObject({ signUpPage: true, signedOutRedirectUrl: null });
  expect(
    await capabilities({
      signUpPage: true,
      hideSignIn: true,
      signedOutRedirectUrl: "https://example.test/",
    }),
  ).toMatchObject({ signUpPage: false, signedOutRedirectUrl: "https://example.test/" });
});
