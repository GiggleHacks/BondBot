export const REMEMBER_ME_KEY = "rakazo.remember-me";
export const LAST_LOGIN_EMAIL_KEY = "rakazo.last-login-email";
export const MANUAL_SIGN_OUT_KEY = "rakazo.manual-sign-out";

export function readRememberMePreference(): boolean {
  try {
    return window.localStorage.getItem(REMEMBER_ME_KEY) !== "0";
  } catch {
    return true;
  }
}

export function writeRememberMePreference(rememberMe: boolean): void {
  try {
    window.localStorage.setItem(REMEMBER_ME_KEY, rememberMe ? "1" : "0");
  } catch {
    // Private mode / blocked storage: fall back to in-memory default.
  }
}

export function readLastLoginEmail(): string {
  try {
    return window.localStorage.getItem(LAST_LOGIN_EMAIL_KEY) ?? "";
  } catch {
    return "";
  }
}

export function writeLastLoginEmail(email: string): void {
  const trimmed = email.trim();
  if (!trimmed) return;
  try {
    window.localStorage.setItem(LAST_LOGIN_EMAIL_KEY, trimmed);
  } catch {
    // Blocked storage: ignore.
  }
}

export function clearLastLoginEmail(): void {
  try {
    window.localStorage.removeItem(LAST_LOGIN_EMAIL_KEY);
  } catch {
    // Blocked storage: ignore.
  }
}

export function hasManualSignOut(): boolean {
  try {
    return window.sessionStorage.getItem(MANUAL_SIGN_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

export function markManualSignOut(): void {
  try {
    window.sessionStorage.setItem(MANUAL_SIGN_OUT_KEY, "1");
  } catch {
    // Blocked storage: ignore.
  }
}

export function clearManualSignOut(): void {
  try {
    window.sessionStorage.removeItem(MANUAL_SIGN_OUT_KEY);
  } catch {
    // Blocked storage: ignore.
  }
}
