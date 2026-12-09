import type { AuthCapabilities } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { fetchAuthCapabilities } from "../lib/auth/auth-capabilities";
import { rememberSignedIn } from "../lib/auth/returning-user";
import { desktopBridge } from "../lib/platform/desktop";
import { PageLoading } from "./PageLoading";

type Capabilities = Pick<AuthCapabilities, "signUpPage" | "signedOutRedirectUrl">;
// Matches the sign-up routes, which ignore case and a trailing slash.
const SIGN_UP_PATH = /^\/sign-up(?:\/email)?\/?(?=[?#]|$)/i;

/**
 * Where a signed-out visitor goes instead of `to`: off the app when the deployment hides its
 * sign-in (the desktop app keeps normal behavior, sign-up included), or sign-in in place of a sign-up page it hides.
 */
export function signedOutDestination(
  to: string,
  capabilities: Capabilities | undefined,
  desktop: boolean,
): { external?: string; to: string } {
  if (capabilities?.signedOutRedirectUrl && !desktop) {
    return { to, external: capabilities.signedOutRedirectUrl };
  }
  if (capabilities?.signUpPage === false && !desktop && SIGN_UP_PATH.test(to)) {
    return { to: to.replace(SIGN_UP_PATH, "/sign-in") };
  }
  return { to };
}

/**
 * Sends a signed-out visitor to `to`, as the deployment allows. With `children`, `to` is the
 * current address and the children show unless the deployment sends the visitor elsewhere.
 */
export function SignedOutRedirect({ to, children }: { to: string; children?: ReactNode }) {
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [hasDesktopLogin, setHasDesktopLogin] = useState(false);
  const desktopAuth = desktopBridge()?.auth;
  const [desktopChecked, setDesktopChecked] = useState(() => !desktopAuth?.getSavedLogin);
  useEffect(() => {
    let live = true;
    // On failure the normal destination stands.
    fetchAuthCapabilities().then(
      (loaded) => live && setCapabilities(loaded),
      () => live && setCapabilities({}),
    );
    if (desktopAuth?.getSavedLogin) {
      desktopAuth.getSavedLogin().then(
        (saved) => {
          if (!live) return;
          if (saved?.email) {
            rememberSignedIn();
            setHasDesktopLogin(true);
          }
          setDesktopChecked(true);
        },
        () => live && setDesktopChecked(true),
      );
    }
    return () => {
      live = false;
    };
  }, [desktopAuth]);
  const effectiveTo =
    !children && hasDesktopLogin && SIGN_UP_PATH.test(to)
      ? to.replace(SIGN_UP_PATH, "/sign-in")
      : to;
  const destination =
    capabilities && desktopChecked
      ? signedOutDestination(effectiveTo, capabilities, Boolean(desktopBridge()))
      : null;
  const external = destination?.external;
  useEffect(() => {
    if (external) window.location.replace(external);
  }, [external]);
  if (!destination || external) return <PageLoading />;
  if (children && destination.to === to) return children;
  return <Navigate to={destination.to} replace />;
}
