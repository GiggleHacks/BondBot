import { expect, it, vi } from "vitest";
import {
  getSignedOutAccess,
  publicSignedOutAccess,
  updateSignedOutAccess,
} from "./signed-out-access.js";

function deps(row: Record<string, unknown> | null = null) {
  const upsert = vi.fn(async ({ create, update }) => {
    row = { ...row, ...(row ? update : create) };
  });
  const prisma = {
    user: { findUnique: async () => ({ email: "admin@example.test", emailVerified: true }) },
    deploymentSettings: { findUnique: async () => row, upsert },
  };
  return { upsert, d: { prisma, env: { adminEmails: ["admin@example.test"] } } as never };
}

it("defaults to sign-up shown and no redirect", async () => {
  const { d } = deps();
  expect(await getSignedOutAccess(d, "u")).toEqual({
    signUpPage: true,
    hideSignIn: false,
    signedOutRedirectUrl: null,
  });
  expect(await publicSignedOutAccess((d as never as { prisma: never }).prisma)).toEqual({
    signUpPage: true,
    signedOutRedirectUrl: null,
  });
});

it("saves settings and publishes hide as no sign-up page plus the redirect", async () => {
  const { d, upsert } = deps();
  await updateSignedOutAccess(d, "u", {
    hideSignIn: true,
    signedOutRedirectUrl: " http://example.test/x ",
  });
  expect(upsert).toHaveBeenCalledOnce();
  expect(await publicSignedOutAccess((d as never as { prisma: never }).prisma)).toEqual({
    signUpPage: false,
    signedOutRedirectUrl: "http://example.test/x",
  });
});

it("refuses to hide sign-in without a redirect address", async () => {
  const { d, upsert } = deps();
  await expect(updateSignedOutAccess(d, "u", { hideSignIn: true })).rejects.toThrow(
    "redirect address",
  );
  expect(upsert).not.toHaveBeenCalled();
});

it("refuses non-http(s) URLs and non-admins", async () => {
  const { d, upsert } = deps();
  await expect(
    updateSignedOutAccess(d, "u", { signedOutRedirectUrl: "javascript:alert(1)" }),
  ).rejects.toThrow("http or https");
  expect(upsert).not.toHaveBeenCalled();
  const nonAdmin = { ...(d as object), env: { adminEmails: [] } } as never;
  await expect(updateSignedOutAccess(nonAdmin, "u", { signUpPage: false })).rejects.toThrow(
    "Admins only",
  );
  await expect(getSignedOutAccess(nonAdmin, "u")).rejects.toThrow("Admins only");
});

it("refuses a redirect address that carries credentials", async () => {
  const { d, upsert } = deps();
  await expect(
    updateSignedOutAccess(d, "u", { signedOutRedirectUrl: "https://user:pass@example.test/" }),
  ).rejects.toThrow("credentials");
  expect(upsert).not.toHaveBeenCalled();
});

it("clears a saved redirect address, and refuses to clear it while sign-in is hidden", async () => {
  const { d } = deps({
    signUpPage: true,
    hideSignIn: false,
    signedOutRedirectUrl: "https://example.test/",
  });
  expect(await updateSignedOutAccess(d, "u", { signedOutRedirectUrl: "" })).toMatchObject({
    signedOutRedirectUrl: null,
  });
  await expect(
    updateSignedOutAccess(d, "u", { hideSignIn: true, signedOutRedirectUrl: null }),
  ).rejects.toThrow("redirect address");
});
