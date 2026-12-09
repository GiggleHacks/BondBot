import { useLingui } from "@lingui/react/macro";
import type { RakazoDesktopSavedLogin } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { useEffect, useRef, useState } from "react";
import {
  clearLastLoginEmail,
  clearManualSignOut,
  hasManualSignOut,
  writeLastLoginEmail,
  writeRememberMePreference,
} from "../../lib/auth/remember-login";
import { rememberSignedIn } from "../../lib/auth/returning-user";
import { desktopBridge } from "../../lib/platform/desktop";

/**
 * Desktop-only persistent login bridge: loads remembered credentials, auto-signs in when
 * eligible, and saves or clears the encrypted password after manual sign-in.
 */
export function useDesktopSavedLogin(params: {
  mode: "in" | "up" | "forgot";
  next: string | null;
  firstAccountSetup: boolean;
  addingAccount: boolean;
  passwordAuth: boolean | undefined;
  rememberMe: boolean;
  setRememberMe: (value: boolean) => void;
  rememberMeEditedRef: React.MutableRefObject<boolean>;
  setEmail: (value: string) => void;
  emailEditedRef: React.MutableRefObject<boolean>;
  entering: React.MutableRefObject<boolean>;
  enterApp: () => void;
  setPending: (value: boolean) => void;
  setError: (value: string | null) => void;
}) {
  const {
    mode,
    next,
    firstAccountSetup,
    addingAccount,
    passwordAuth,
    rememberMe,
    setRememberMe,
    rememberMeEditedRef,
    setEmail,
    emailEditedRef,
    entering,
    enterApp,
    setPending,
    setError,
  } = params;
  const { t } = useLingui();
  const [savedLogin, setSavedLogin] = useState<RakazoDesktopSavedLogin | null>(null);
  const autoSignInStartedRef = useRef(false);

  async function persistRememberedLogin(signedEmail: string, signedPassword?: string) {
    clearManualSignOut();
    writeRememberMePreference(rememberMe);
    const cleanEmail = signedEmail.trim();
    const desktopAuth = desktopBridge()?.auth;
    if (rememberMe) {
      rememberSignedIn();
      writeLastLoginEmail(cleanEmail);
      if (signedPassword !== undefined) {
        await bestEffort(
          "save desktop login",
          desktopAuth?.saveLogin?.({
            email: cleanEmail,
            password: signedPassword,
            rememberMe: true,
          }),
        );
      } else {
        await bestEffort("remember desktop email", desktopAuth?.rememberEmail?.(cleanEmail));
      }
    } else {
      clearLastLoginEmail();
      await bestEffort("clear desktop login", desktopAuth?.clearLogin?.());
    }
  }

  async function signInWithSavedCredentials() {
    const desktopAuth = desktopBridge()?.auth;
    if (!desktopAuth || entering.current) return;
    setPending(true);
    setError(null);
    try {
      const result = await desktopAuth.signInWithSaved();
      if (result.ok) {
        clearManualSignOut();
        enterApp();
        window.location.assign(next ?? "/app");
        return;
      }
      if (result.invalidCredentials) {
        setSavedLogin((current) =>
          current ? { ...current, hasPassword: false, autoSignIn: false } : null,
        );
        setError(result.error ?? t`Saved email or password was rejected. Please sign in again.`);
      } else if (result.error) {
        setError(result.error);
      }
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      if (!entering.current) setPending(false);
    }
  }

  useEffect(() => {
    const desktopAuth = desktopBridge()?.auth;
    if (!desktopAuth || (mode !== "in" && mode !== "forgot")) return;
    let active = true;
    void bestEffort("load saved desktop login", desktopAuth.getSavedLogin()).then((saved) => {
      if (!active || !saved) return;
      setSavedLogin(saved);
      if (saved.hasPassword || saved.autoSignIn) rememberSignedIn();
      if (!emailEditedRef.current && saved.email) {
        setEmail(saved.email);
        writeLastLoginEmail(saved.email);
      }
      if (!rememberMeEditedRef.current) {
        setRememberMe(saved.rememberMe);
        writeRememberMePreference(saved.rememberMe);
      }
    });
    return () => {
      active = false;
    };
  }, [emailEditedRef, mode, rememberMeEditedRef, setEmail, setRememberMe]);

  useEffect(() => {
    const desktopAuth = desktopBridge()?.auth;
    if (
      !desktopAuth ||
      mode !== "in" ||
      firstAccountSetup ||
      addingAccount ||
      !passwordAuth ||
      !savedLogin?.hasPassword ||
      !savedLogin.autoSignIn ||
      hasManualSignOut() ||
      autoSignInStartedRef.current
    ) {
      return;
    }
    autoSignInStartedRef.current = true;
    void signInWithSavedCredentials();
  }, [addingAccount, firstAccountSetup, mode, passwordAuth, savedLogin]);

  return { savedLogin, persistRememberedLogin, signInWithSavedCredentials };
}
