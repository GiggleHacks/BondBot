import { Trans, useLingui } from "@lingui/react/macro";
import type { RakazoDesktopSavedLogin } from "@rakazo/contracts";
import { signInProviders } from "@rakazo/contracts";
import {
  credentialIssue,
  MAX_PASSWORD_LENGTH,
  PIN_LENGTH,
  signupRequiresEmailVerification,
  suggestEmailCorrection,
} from "@rakazo/core";
import { Button, Checkbox, Field, FieldGroup, FieldLabel, Input, Label } from "@rakazo/ui-web";
import { ChevronLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { EMAIL_CODE_LENGTH, EmailCodeInput } from "../../components/account/EmailCodeInput";
import { PasskeySignIn, usePasskeySignIn } from "../../components/account/PasskeySignIn";
import { PinInput } from "../../components/account/PinInput";
import { SocialSignInButtons } from "../../components/account/SocialSignInButtons";
import { QuakeText } from "../../components/brand/QuakeText";
import { startPixelFx } from "../../components/fx/pixel-fx";
import { WindowChrome } from "../../components/WindowChrome";
import { authClient } from "../../lib/auth/auth";
import type { AuthCapabilities } from "../../lib/auth/auth-capabilities";
import { fetchAuthCapabilities } from "../../lib/auth/auth-capabilities";
import {
  readFirstAccountSetupToken,
  storeFirstAccountSetupToken,
} from "../../lib/auth/first-account-token";
import {
  clearLastLoginEmail,
  clearManualSignOut,
  hasManualSignOut,
  readLastLoginEmail,
  readRememberMePreference,
  writeLastLoginEmail,
  writeRememberMePreference,
} from "../../lib/auth/remember-login";
import { rememberSignedIn } from "../../lib/auth/returning-user";
import { newAccountDestination, signInNext } from "../../lib/auth/sign-in-next";
import { holdSsoAutoStart, ssoAutoStartAllowed } from "../../lib/auth/sso-auto-start";
import { runSsoFlow } from "../../lib/auth/sso-flow";
import { desktopBridge, windowChromeKind } from "../../lib/platform/desktop";
import { clearSpaceSelection } from "../../lib/query/rpc";
import { authErrorText, credentialIssueText } from "../../lib/query/user-error";
import "./landing/landing.css";
import { CodeBackdrop } from "./landing/CodeBackdrop";
import { RobotBackdrop } from "./landing/RobotBackdrop";

type AuthMode = "in" | "up" | "forgot";

const fieldClass = "mt-2";
export const submitClass = "mt-3 w-full";

export function AuthPage({
  mode,
  at,
}: {
  mode: AuthMode;
  /** Where the form lives when another screen shows it in place of sign-in's own address. */
  at?: string;
}) {
  const { t } = useLingui();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const chooserPath = at ?? (mode === "up" ? "/sign-up" : "/sign-in");
  const emailStep = location.pathname === `${chooserPath}/email`;
  const next = signInNext(searchParams.get("next"));
  // Switching between sign-in and sign-up keeps where the person was going; a form shown in place
  // of sign-in also keeps the rest of its own address, such as a page app's Space.
  const kept = new URLSearchParams(at ? searchParams : undefined);
  kept.delete("error");
  if (next) kept.set("next", next);
  const nextQuery = kept.toString() ? `?${kept}` : "";
  const [email, setEmail] = useState(() => (mode === "up" ? "" : readLastLoginEmail()));
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [rememberMe, setRememberMe] = useState(() => readRememberMePreference());
  const [savedLogin, setSavedLogin] = useState<RakazoDesktopSavedLogin | null>(null);
  const emailEditedRef = useRef(false);
  const autoSignInStartedRef = useRef(false);
  // A 6-digit PIN in place of the password. It is sent and stored as the password.
  const [usePin, setUsePin] = useState(false);
  const setupPage = mode !== "forgot" && !at;
  const fragmentSetupToken = setupPage
    ? new URLSearchParams(location.hash.slice(1)).get("setup")
    : null;
  const [capturedSetupToken, setCapturedSetupToken] = useState(readFirstAccountSetupToken);
  const setupToken = fragmentSetupToken ?? capturedSetupToken;
  const [emailBlurred, setEmailBlurred] = useState(false);
  const [warnedEmail, setWarnedEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(() => {
    const code = searchParams.get("error");
    if (!code) return null;
    return authErrorText({ code }, t`Could not continue`);
  });
  const [pending, setPending] = useState(false);
  const entering = useRef(false);
  const passkey = usePasskeySignIn({ onSignedIn: enterApp, onError: setError });
  const [resetSent, setResetSent] = useState(false);
  // Signup triggers a session refresh that remounts the anonymous auth page.
  const sent = resetSent || searchParams.get("verify") === "email";
  const [reset, setReset] = useState<AuthCapabilities | null>(null);
  const firstAccountCreated = mode === "in" && location.state?.firstAccountCreated === true;
  const firstAccountSetup = setupPage && !firstAccountCreated && reset?.firstAccountSetup === true;
  const setupClosed = firstAccountCreated || (reset !== null && reset.firstAccountSetup !== true);
  const emailSuggestion = mode === "up" || firstAccountSetup ? suggestEmailCorrection(email) : null;
  useEffect(() => {
    if (setupClosed && capturedSetupToken) {
      storeFirstAccountSetupToken(null);
      setCapturedSetupToken(null);
    }
    if (!fragmentSetupToken) return;
    if (!setupClosed) {
      storeFirstAccountSetupToken(fragmentSetupToken);
      setCapturedSetupToken(fragmentSetupToken);
      setError(null);
    }
    navigate(
      { pathname: location.pathname, search: location.search, hash: "" },
      { replace: true, state: location.state },
    );
  }, [
    capturedSetupToken,
    fragmentSetupToken,
    location.pathname,
    location.search,
    location.state,
    navigate,
    setupClosed,
  ]);
  const showAccountSwitch =
    mode !== "in" ||
    (reset?.registrationOpen !== false && (desktopBridge() || reset?.signUpPage !== false));
  const [capabilityError, setCapabilityError] = useState(false);
  const [capabilityAttempt, setCapabilityAttempt] = useState(0);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const useCode =
    Boolean(reset?.passwordAuth && reset.emailCode) && mode !== "forgot" && !firstAccountSetup;
  // A blank password asks for an emailed code, so code-only accounts need no toggle.
  const codeMode = useCode && !usePin && !password;
  const codeStep = useCode && codeSent;
  const providers = reset ? signInProviders(reset) : [];
  const chooser = Boolean(
    reset?.passwordAuth && providers.length > 0 && !emailStep && mode !== "forgot" && !codeStep,
  );
  // The chooser and the email step share a card. A server with no providers keeps today's form.
  const presented = Boolean(
    reset?.passwordAuth && providers.length > 0 && mode !== "forgot" && !sent && !codeStep,
  );
  const passwordFieldId = mode === "in" ? "current-password" : "new-password";
  const title =
    sent || codeStep ? (
      <Trans>Check your email</Trans>
    ) : presented && mode === "in" ? (
      <Trans>Welcome back</Trans>
    ) : mode === "in" ? (
      "Sign in"
    ) : mode === "up" ? (
      <Trans>Create your account</Trans>
    ) : (
      <Trans>Reset your password</Trans>
    );

  useEffect(() => {
    setReset(null);
    setCapabilityError(false);
    let active = true;
    void fetchAuthCapabilities()
      .then((capabilities) => {
        if (active) setReset(capabilities);
      })
      .catch(() => {
        if (active) setCapabilityError(true);
      });
    return () => {
      // Do not abort on unmount: a guard redirect that bounces through this
      // page only mounts it for a render or two, and the cancelled fetch then
      // surfaces as a failed request. `active` drops the result; the request
      // keeps its own time bound.
      active = false;
    };
  }, [mode, capabilityAttempt]);

  // A server whose only way in is one provider starts it at once, on sign-up too since a first
  // visit lands there, but never after the provider sent back an error. Desktop keeps the click,
  // as its sign-in opens a window.
  const onlyProvider =
    (mode === "in" || (mode === "up" && reset?.registrationOpen !== false)) &&
    reset &&
    !reset.passwordAuth &&
    providers.length === 1 &&
    (!reset.sso || reset.sso.availability === "available") &&
    !searchParams.has("error") &&
    !desktopBridge()
      ? providers[0]?.id
      : undefined;
  useEffect(() => {
    // The hold also keeps this from starting twice; when it cannot be saved, nothing starts.
    if (onlyProvider && ssoAutoStartAllowed() && holdSsoAutoStart()) {
      void signInWithProvider(onlyProvider);
    }
  }, [onlyProvider]);

  function updateEmail(value: string) {
    emailEditedRef.current = true;
    setEmail(value);
    setEmailBlurred(false);
  }

  function updateRememberMe(checked: boolean) {
    setRememberMe(checked);
    writeRememberMePreference(checked);
  }

  async function persistRememberedLogin(signedEmail: string, signedPassword?: string) {
    clearManualSignOut();
    writeRememberMePreference(rememberMe);
    const cleanEmail = signedEmail.trim();
    const desktopAuth = desktopBridge()?.auth;
    if (rememberMe) {
      rememberSignedIn();
      writeLastLoginEmail(cleanEmail);
      if (signedPassword !== undefined) {
        await desktopAuth
          ?.saveLogin?.({ email: cleanEmail, password: signedPassword, rememberMe: true })
          .catch(() => undefined);
      } else {
        await desktopAuth?.rememberEmail?.(cleanEmail).catch(() => undefined);
      }
    } else {
      clearLastLoginEmail();
      await desktopAuth?.clearLogin?.().catch(() => undefined);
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
        setError(
          result.error ?? t`Saved email or password was rejected. Please sign in again.`,
        );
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
    void desktopAuth
      .getSavedLogin()
      .then((saved) => {
        if (!active || !saved) return;
        setSavedLogin(saved);
        rememberSignedIn();
        if (!emailEditedRef.current && saved.email) {
          setEmail(saved.email);
          writeLastLoginEmail(saved.email);
        }
        setRememberMe(saved.rememberMe);
        writeRememberMePreference(saved.rememberMe);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [mode]);

  useEffect(() => {
    const desktopAuth = desktopBridge()?.auth;
    if (
      !desktopAuth ||
      mode !== "in" ||
      firstAccountSetup ||
      !reset?.passwordAuth ||
      !savedLogin?.hasPassword ||
      !savedLogin.autoSignIn ||
      hasManualSignOut() ||
      autoSignInStartedRef.current
    ) {
      return;
    }
    autoSignInStartedRef.current = true;
    void signInWithSavedCredentials();
  }, [firstAccountSetup, mode, reset?.passwordAuth, savedLogin]);

  function clearSetupToken() {
    storeFirstAccountSetupToken(null);
    setCapturedSetupToken(null);
  }

  function goToSetupSignIn(accountCreated: boolean) {
    setPassword("");
    navigate(`/sign-in${nextQuery}`, {
      replace: true,
      state: { firstAccountCreated: accountCreated },
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reset?.passwordAuth) return;
    if (codeStep) {
      // An unfinished code would spend one of the code's three attempts.
      if (code.length === EMAIL_CODE_LENGTH) await verifyCode(code);
      return;
    }
    const issue = credentialIssue({
      email,
      password: mode === "forgot" || codeMode ? undefined : password,
    });
    if (issue) {
      setError(credentialIssueText(issue));
      return;
    }
    if (emailSuggestion && warnedEmail !== email) {
      setWarnedEmail(email);
      setEmailBlurred(true);
      return;
    }
    if (usePin && mode !== "forgot" && password.length !== PIN_LENGTH) {
      setError("A PIN is 6 digits");
      return;
    }
    setPending(true);
    setError(null);
    let setupAccountCreated = false;
    try {
      if (firstAccountSetup) {
        if (!setupToken) return;
        const response = await fetch("/api/auth/first-account", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: email.trim(), password, token: setupToken }),
        });
        if (response.status === 409) {
          clearSetupToken();
          setReset({ ...reset, firstAccountSetup: false });
          goToSetupSignIn(false);
          return;
        }
        if (response.status === 403) {
          clearSetupToken();
          setPassword("");
          setError(t`This setup link is invalid or expired.`);
          return;
        }
        if (!response.ok) {
          const problem =
            response.status === 400 &&
            response.headers.get("content-type")?.includes("application/json")
              ? await response.json()
              : null;
          setError(
            response.status === 429
              ? t`Setup is busy. Try again shortly.`
              : authErrorText(problem, t`Could not create your account`),
          );
          return;
        }
        setupAccountCreated = true;
        storeFirstAccountSetupToken(null);
        const result = await authClient.signIn.email({
          email: email.trim(),
          password,
          rememberMe,
        });
        setCapturedSetupToken(null);
        if (result.error) {
          goToSetupSignIn(true);
          return;
        }
        await persistRememberedLogin(email, password);
        enterApp();
        return;
      }
      if (mode === "forgot") {
        if (!reset?.passwordReset || !reset.resetUrl) {
          setError(t`Password recovery is not configured for this server`);
          return;
        }
        const result = await authClient.requestPasswordReset({
          email: email.trim(),
          redirectTo: reset.resetUrl,
        });
        if (result.error) {
          setError(authErrorText(result.error, t`Could not send reset email`));
          return;
        }
        setResetSent(true);
        return;
      }
      const trimmedEmail = email.trim();
      if (codeMode) {
        const request = await authClient.emailOtp.sendVerificationOtp({
          email: trimmedEmail,
          type: "sign-in",
        });
        if (request.error) {
          setError(authErrorText(request.error, t`Could not continue`));
          return;
        }
        setCode("");
        setCodeSent(true);
        return;
      }
      const result =
        mode === "up"
          ? await authClient.signUp.email({
              email: trimmedEmail,
              password,
              name: name || trimmedEmail.split("@")[0] || "User",
            })
          : await authClient.signIn.email({ email: trimmedEmail, password, rememberMe });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not continue`));
        return;
      }
      await persistRememberedLogin(trimmedEmail, password);
      if (mode === "up" && signupRequiresEmailVerification(result.data)) {
        setSearchParams({ verify: "email", ...(next ? { next } : {}) });
        return;
      }
      enterApp();
    } catch {
      if (setupAccountCreated) {
        clearSetupToken();
        goToSetupSignIn(true);
      } else {
        setError(t`Could not reach the server`);
      }
    } finally {
      if (!entering.current) setPending(false);
    }
  }

  async function verifyCode(otp: string) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const trimmedEmail = email.trim();
      const result = await authClient.signIn.emailOtp({
        email: trimmedEmail,
        otp,
        // Only used when this creates the account.
        name: mode === "up" ? name || trimmedEmail.split("@")[0] || "User" : undefined,
      });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not continue`));
        setCode("");
        return;
      }
      await persistRememberedLogin(trimmedEmail);
      enterApp();
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      if (!entering.current) setPending(false);
    }
  }

  function enterApp() {
    clearSpaceSelection();
    // The routes move a signed-in user on once the session refetch lands. Navigating
    // first beats it, so the guards bounce through sign-in and the shell.
    entering.current = true;
    setPending(true);
  }

  async function signInAsDemo(account: { email: string; password: string }) {
    setPending(true);
    setError(null);
    try {
      const result = await authClient.signIn.email(account);
      if (result.error) {
        setError(authErrorText(result.error, t`Could not continue`));
        return;
      }
      // Sign-up sends a signed-in user to new-account onboarding; the demo account already exists.
      if (mode === "up") navigate(`/sign-in${nextQuery}`, { replace: true });
      enterApp();
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      if (!entering.current) setPending(false);
    }
  }

  function leaveCodeStep() {
    setCodeSent(false);
    setCode("");
    setError(null);
  }

  async function signInWithProvider(provider: string) {
    setError(null);
    try {
      const result = await runSsoFlow(
        (disableRedirect, callbackURL) =>
          authClient.signIn.social({
            disableRedirect,
            provider,
            newUserCallbackURL: callbackURL(newAccountDestination(next)),
            callbackURL: callbackURL(next ?? "/app"),
            errorCallbackURL: callbackURL(at ? `${at}${nextQuery}` : "/sign-in"),
          }),
        ["/app", "/onboarding", "/integrations/setup", "/sign-in", ...(next ? [next] : [])],
      );
      if (result.error) setError(authErrorText(result.error, t`Could not continue`));
    } catch {
      setError(t`Could not continue`);
    }
  }

  const emailTypoHint =
    emailSuggestion && emailBlurred ? (
      <p role="status" className="mt-2 text-body text-warning">
        <Trans>
          Did you mean{" "}
          <button
            type="button"
            className="font-medium underline"
            onClick={() => updateEmail(emailSuggestion)}
          >
            {emailSuggestion}
          </button>
          ?
        </Trans>
      </p>
    ) : null;

  if (!sent && !reset && !capabilityError) {
    return <div className="h-full bg-background" />;
  }
  if (firstAccountSetup) {
    const setupError = error ? (
      <p role="alert" className="mt-3 text-body-sm text-destructive">
        {error}
      </p>
    ) : null;
    return (
      <AuthFrame title={<Trans>Set up Rakazo</Trans>} onSubmit={submit}>
        {setupToken ? (
          <>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="setup-email">
                  <Trans>Email</Trans>
                </FieldLabel>
                <Input
                  id="setup-email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(event) => updateEmail(event.target.value)}
                  onBlur={() => setEmailBlurred(true)}
                />
                {emailTypoHint}
              </Field>
              <Field>
                <FieldLabel htmlFor="setup-password">
                  <Trans>Password</Trans>
                </FieldLabel>
                <Input
                  id="setup-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={16}
                  maxLength={MAX_PASSWORD_LENGTH}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </Field>
            </FieldGroup>
            <div className="mt-3 flex w-full items-center gap-2">
              <Checkbox
                id="setup-remember-me"
                checked={rememberMe}
                disabled={pending}
                onCheckedChange={(checked) => updateRememberMe(checked === true)}
              />
              <Label
                htmlFor="setup-remember-me"
                className="cursor-pointer text-body text-muted-foreground"
              >
                <Trans>Remember me</Trans>
              </Label>
            </div>
            {setupError}
            <Button className={submitClass} type="submit" disabled={pending}>
              <Trans>Create account</Trans>
            </Button>
          </>
        ) : (
          <>
            {setupError ?? (
              <p className="text-center text-body text-muted-foreground">
                <Trans>Open the setup link from your server.</Trans>
              </p>
            )}
            <a
              className="text-body text-muted-foreground underline"
              href="https://github.com/elie222/rakazo/blob/main/docs/self-host-accounts.md#first-account-setup-link"
            >
              <Trans>Get a setup link</Trans>
            </a>
          </>
        )}
      </AuthFrame>
    );
  }

  if (!sent && mode === "up" && reset?.registrationOpen === false) {
    return <Navigate to={`/sign-in${nextQuery}`} replace />;
  }

  return (
    <AuthFrame
      onSubmit={submit}
      title={title}
      surface={presented}
      leading={
        presented && emailStep ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => {
              setError(null);
              if (location.state?.authChooser) navigate(-1);
              else navigate(`${chooserPath}${nextQuery}`, { replace: true });
            }}
          >
            <ChevronLeft />
            <Trans>Back</Trans>
          </Button>
        ) : null
      }
    >
      {firstAccountCreated ? (
        <p role="status" className="mb-4 text-center text-body text-muted-foreground">
          <Trans>Your account was created.</Trans>
        </p>
      ) : null}
      {sent ? (
        <div className="w-full text-center">
          <Link to={`/sign-in${nextQuery}`} className="font-medium text-foreground">
            <Trans>Back to sign in</Trans>
          </Link>
        </div>
      ) : (
        <>
          {capabilityError ? (
            <div role="alert" className="w-full text-center">
              <p>
                <Trans>Could not load sign-in options</Trans>
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCapabilityAttempt((attempt) => attempt + 1)}
              >
                <Trans>Retry</Trans>
              </Button>
            </div>
          ) : null}
          {!reset?.passwordAuth && mode !== "forgot" ? (
            <SocialSignInButtons
              providers={providers}
              disabled={pending}
              onPress={(providerId) => void signInWithProvider(providerId)}
            />
          ) : null}
          {error && !reset?.passwordAuth ? (
            <p
              role="alert"
              className="mx-auto mt-4 w-full max-w-sm text-center text-body-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
          {chooser ? (
            <>
              <SocialSignInButtons
                providers={providers}
                disabled={pending || passkey.pending}
                onPress={(providerId) => void signInWithProvider(providerId)}
                onEmail={() => {
                  setError(null);
                  navigate(`${chooserPath}/email${nextQuery}`, { state: { authChooser: true } });
                }}
                onPasskey={mode === "in" && passkey.supported ? passkey.start : undefined}
              />
              {error ? (
                <p
                  role="alert"
                  className="mx-auto mt-4 w-full max-w-sm text-center text-body-sm text-destructive"
                >
                  {error}
                </p>
              ) : null}
              {showAccountSwitch ? (
                <p className="mt-8 text-center text-muted-foreground">
                  {mode === "in" ? (
                    <>
                      <Trans>Don’t have an account?</Trans>{" "}
                      <Link to={`/sign-up${nextQuery}`} className="font-medium text-foreground">
                        <Trans>Sign up</Trans>
                      </Link>
                    </>
                  ) : (
                    <>
                      <Trans>Already have an account?</Trans>{" "}
                      <Link to={`/sign-in${nextQuery}`} className="font-medium text-foreground">
                        <Trans>Sign in</Trans>
                      </Link>
                    </>
                  )}
                </p>
              ) : null}
            </>
          ) : null}
          {reset?.passwordAuth && !chooser ? (
            <>
              {mode === "up" && !codeStep ? (
                <div className="mb-4 w-full">
                  <Label htmlFor="name" className="text-muted-foreground">
                    <Trans>Name</Trans>
                  </Label>
                  <Input
                    id="name"
                    name="name"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t`Your name`}
                    size="xl"
                    className={fieldClass}
                  />
                </div>
              ) : null}
              {codeStep ? (
                <EmailCodeInput
                  value={code}
                  onChange={setCode}
                  onComplete={(value) => void verifyCode(value)}
                />
              ) : (
                <div className="w-full">
                  <Label htmlFor="email" className="text-muted-foreground">
                    <Trans>Email</Trans>
                  </Label>
                  <Input
                    id="email"
                    name="email"
                    autoComplete={mode === "in" ? "username webauthn" : "username"}
                    value={email}
                    onChange={(event) => updateEmail(event.target.value)}
                    onBlur={() => setEmailBlurred(true)}
                    placeholder={t`Your email address`}
                    type="email"
                    required
                    size="xl"
                    className={fieldClass}
                  />
                  {emailTypoHint}
                </div>
              )}
              {mode !== "forgot" && !codeStep ? (
                <div className="mt-4 w-full">
                  {usePin ? (
                    <div className="flex flex-col items-center gap-2">
                      <Label className="self-start text-muted-foreground">PIN</Label>
                      <PinInput value={password} onChange={setPassword} label="PIN" autoFocus />
                    </div>
                  ) : (
                    <>
                      <Label htmlFor={passwordFieldId} className="text-muted-foreground">
                        <Trans>Password</Trans>
                      </Label>
                      <Input
                        id={passwordFieldId}
                        name="password"
                        autoComplete={mode === "in" ? "current-password" : "new-password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t`Password`}
                        type="password"
                        required={!useCode}
                        // The server holds anything but a 6-digit PIN to the longer minimum.
                        minLength={mode === "up" ? PIN_LENGTH : undefined}
                        maxLength={MAX_PASSWORD_LENGTH}
                        size="xl"
                        className={fieldClass}
                      />
                    </>
                  )}
                  <div className="mt-2 flex items-center justify-between gap-3 text-body">
                    <Button
                      type="button"
                      variant="text"
                      size="sm"
                      onClick={() => {
                        setUsePin(!usePin);
                        setPassword("");
                        setError(null);
                      }}
                    >
                      {usePin ? "Use a password" : "Use a 6-digit PIN"}
                    </Button>
                    {mode === "in" && reset?.passwordReset ? (
                      <Link
                        to={`/forgot-password${next ? `?next=${encodeURIComponent(next)}` : ""}`}
                        className="font-medium text-foreground"
                      >
                        <Trans>Forgot password?</Trans>
                      </Link>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {mode === "in" && !codeStep ? (
                <div className="mt-3 flex w-full items-center gap-2">
                  <Checkbox
                    id="remember-me"
                    checked={rememberMe}
                    disabled={pending}
                    onCheckedChange={(checked) => updateRememberMe(checked === true)}
                  />
                  <Label
                    htmlFor="remember-me"
                    className="cursor-pointer text-body text-muted-foreground"
                  >
                    <Trans>Remember me</Trans>
                  </Label>
                </div>
              ) : null}
              {error ? (
                <p role="alert" className="mt-3 w-full text-body text-destructive">
                  {error}
                </p>
              ) : null}
              <Button
                type="submit"
                size="xl"
                disabled={pending || (codeStep && code.length < EMAIL_CODE_LENGTH)}
                className={submitClass}
              >
                {pending ? (
                  <Trans>Working…</Trans>
                ) : codeMode ? (
                  <Trans>Continue</Trans>
                ) : mode === "in" ? (
                  <Trans>Sign in</Trans>
                ) : mode === "forgot" ? (
                  <Trans>Send reset link</Trans>
                ) : (
                  <Trans>Create account</Trans>
                )}
              </Button>
              {mode === "in" &&
              !codeStep &&
              savedLogin?.hasPassword &&
              !savedLogin.autoSignIn &&
              email.trim().toLowerCase() === savedLogin.email.toLowerCase() ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xl"
                  disabled={pending}
                  className={submitClass}
                  onClick={() => void signInWithSavedCredentials()}
                >
                  <Trans>Continue as {savedLogin.email}</Trans>
                </Button>
              ) : null}
              {mode === "in" && !codeStep ? (
                <PasskeySignIn
                  autoFillOnly={presented}
                  disabled={pending}
                  className={submitClass}
                  onSignedIn={enterApp}
                  onError={setError}
                />
              ) : null}
              {reset?.demoAccount && mode !== "forgot" && !codeStep ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xl"
                  disabled={pending}
                  className={submitClass}
                  onClick={() => reset.demoAccount && void signInAsDemo(reset.demoAccount)}
                >
                  <Trans>Sign in with demo account</Trans>
                </Button>
              ) : null}
              {codeStep ? (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  disabled={pending}
                  className="mt-3 text-muted-foreground"
                  onClick={leaveCodeStep}
                >
                  <Trans>Back</Trans>
                </Button>
              ) : null}
              {!codeStep && showAccountSwitch ? (
                <p className="mt-8 text-center text-muted-foreground">
                  {mode === "in" ? (
                    <>
                      <Trans>Don’t have an account?</Trans>{" "}
                      <Link
                        to={`/sign-up${presented ? "/email" : ""}${nextQuery}`}
                        replace={presented}
                        state={location.state}
                        className="font-medium text-foreground"
                      >
                        <Trans>Sign up</Trans>
                      </Link>
                    </>
                  ) : mode === "up" ? (
                    <>
                      <Trans>Already have an account?</Trans>{" "}
                      <Link
                        to={`/sign-in${presented ? "/email" : ""}${nextQuery}`}
                        replace={presented}
                        state={location.state}
                        className="font-medium text-foreground"
                      >
                        <Trans>Sign in</Trans>
                      </Link>
                    </>
                  ) : (
                    <Link to={`/sign-in${nextQuery}`} className="font-medium text-foreground">
                      <Trans>Back to sign in</Trans>
                    </Link>
                  )}
                </p>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </AuthFrame>
  );
}

export function PasswordResetPage() {
  const { t } = useLingui();
  const [params] = useSearchParams();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(
    params.get("error") || !params.get("token") ? t`This reset link is invalid or expired` : null,
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const token = params.get("token");
    if (!token) return;
    if (password !== confirmation) {
      setError(t`Passwords do not match`);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await authClient.resetPassword({ newPassword: password, token });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not reset password`));
        return;
      }
      setComplete(true);
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthFrame onSubmit={submit} title={<Trans>Choose a new password</Trans>}>
      {complete ? (
        <div role="status" className="w-full text-center">
          <p className="text-heading3">
            <Trans>Password updated</Trans>
          </p>
          <Link to="/sign-in" className="mt-6 inline-block font-medium">
            <Trans>Sign in</Trans>
          </Link>
        </div>
      ) : (
        <>
          <PasswordField
            id="new-password"
            label={t`New password`}
            value={password}
            onChange={setPassword}
          />
          <PasswordField
            id="confirm-password"
            label={t`Confirm password`}
            value={confirmation}
            onChange={setConfirmation}
            className="mt-4"
          />
          {error ? (
            <p role="alert" className="mt-3 w-full text-body text-destructive">
              {error}
            </p>
          ) : null}
          <Button
            type="submit"
            size="xl"
            disabled={pending || !params.get("token")}
            className={submitClass}
          >
            {pending ? <Trans>Working…</Trans> : <Trans>Reset password</Trans>}
          </Button>
          <Link to="/sign-in" className="mt-6 font-medium">
            <Trans>Back to sign in</Trans>
          </Link>
        </>
      )}
    </AuthFrame>
  );
}

export function AuthFrame({
  title,
  surface = false,
  leading,
  onSubmit,
  children,
}: {
  title: React.ReactNode;
  surface?: boolean;
  leading?: React.ReactNode;
  onSubmit: (event: React.FormEvent) => void;
  children: React.ReactNode;
}) {
  const desktop = desktopBridge();
  const server = desktop?.server;
  const hasWindowChrome = windowChromeKind(desktop) !== "none";
  const robotSlot = useRef<HTMLDivElement>(null);
  // The pixel cursor trail belongs to these screens only and stops once they close.
  useEffect(() => startPixelFx(), []);
  return (
    // Always dark: the robot is drawn on black whatever the app theme is.
    <div
      className="bb-landing relative isolate flex min-h-full flex-col bg-black text-foreground"
      data-rakazo-surface="auth"
      data-theme="dark"
    >
      <CodeBackdrop />
      <RobotBackdrop slotRef={robotSlot} />
      {hasWindowChrome ? (
        <div className="app-drag relative flex items-center gap-2 px-5 py-2">
          <WindowChrome />
        </div>
      ) : null}
      <div className="relative flex flex-1 flex-col items-center px-6 pb-6">
        {/* The robot's head is drawn into this space by the backdrop. */}
        <div ref={robotSlot} className="h-[clamp(100px,19vh,220px)] w-full shrink-0" />
        <div className="bb-wordmark mt-1 mb-4">
          <QuakeText text="BOND BOT" zoom={3} />
        </div>
        <form
          onSubmit={onSubmit}
          className={`bb-auth-card flex w-full flex-col rounded-3xl border border-border bg-background/75 px-8 pt-6 pb-7 shadow-2xl backdrop-blur-md sm:px-10 ${
            surface ? "max-w-[620px]" : "max-w-[560px]"
          }`}
        >
          {leading ? <div className="mb-4 self-start">{leading}</div> : null}
          <h1
            aria-live="polite"
            className="mb-4 text-balance text-center text-heading1 font-medium tracking-tight"
          >
            {title}
          </h1>
          <div className="flex w-full flex-col items-center">{children}</div>
        </form>
      </div>
      {server ? (
        <div className="relative flex justify-center pb-2">
          <Button type="button" variant="text" size="sm" onClick={() => void server.change()}>
            <Trans>Change server</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  className = "",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={`w-full ${className}`}>
      <Label htmlFor={id} className="text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        name={id}
        autoComplete="new-password"
        type="password"
        required
        minLength={PIN_LENGTH}
        maxLength={MAX_PASSWORD_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        size="xl"
        className={fieldClass}
      />
    </div>
  );
}
