import type { SignedOutAccess } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Db } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";
import type { RouterDeps } from "../router.js";
import { requireAdmin } from "./admins.js";

type Deps = { prisma: Db } & { env: Pick<RouterDeps["env"], "adminEmails"> };

export async function readSignedOutAccess(prisma: Db): Promise<SignedOutAccess> {
  const saved = await runAsSystem("read the web sign-in visibility settings", () =>
    prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { signUpPage: true, hideSignIn: true, signedOutRedirectUrl: true },
    }),
  );
  return {
    signUpPage: saved?.signUpPage ?? true,
    hideSignIn: saved?.hideSignIn ?? false,
    signedOutRedirectUrl: saved?.signedOutRedirectUrl ?? null,
  };
}

/** What the public capabilities publish: hiding sign-in implies no sign-up page. */
export async function publicSignedOutAccess(prisma: Db) {
  const saved = await readSignedOutAccess(prisma);
  return {
    signUpPage: saved.signUpPage && !saved.hideSignIn,
    signedOutRedirectUrl: saved.hideSignIn ? saved.signedOutRedirectUrl : null,
  };
}

export async function getSignedOutAccess(deps: Deps, userId: string) {
  await requireAdmin(deps, userId);
  return readSignedOutAccess(deps.prisma);
}

export async function updateSignedOutAccess(
  deps: Deps,
  userId: string,
  input: Partial<SignedOutAccess>,
): Promise<SignedOutAccess> {
  await requireAdmin(deps, userId);
  let url =
    input.signedOutRedirectUrl === undefined
      ? undefined
      : input.signedOutRedirectUrl?.trim() || null;
  if (url !== undefined && url !== null) {
    const parsed = URL.parse(url);
    if (parsed?.username || parsed?.password) {
      throw new ClientError("BAD_REQUEST", "The redirect address must not contain credentials");
    }
    if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
      throw new ClientError("BAD_REQUEST", "The redirect address must be an http or https URL");
    }
    if (parsed.href.length > 2_048) {
      throw new ClientError(
        "BAD_REQUEST",
        "The redirect address must be at most 2048 characters after URL normalization",
      );
    }
    url = parsed.href;
  }
  const saved = await readSignedOutAccess(deps.prisma);
  const nextUrl = url === undefined ? saved.signedOutRedirectUrl : url;
  if ((input.hideSignIn ?? saved.hideSignIn) && !nextUrl) {
    throw new ClientError("BAD_REQUEST", "Set a redirect address before hiding sign-in");
  }
  const data = {
    ...(input.signUpPage === undefined ? {} : { signUpPage: input.signUpPage }),
    ...(input.hideSignIn === undefined ? {} : { hideSignIn: input.hideSignIn }),
    ...(url === undefined ? {} : { signedOutRedirectUrl: url }),
  };
  await runAsSystem("an admin changes the web sign-in visibility", () =>
    deps.prisma.deploymentSettings.upsert({
      where: { id: "default" },
      create: { id: "default", ...data },
      update: data,
    }),
  );
  return readSignedOutAccess(deps.prisma);
}
