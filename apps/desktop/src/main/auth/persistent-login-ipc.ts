import { appWindowTargets, desktop } from "../desktop-state.js";
import type { IpcCaller } from "../ipc/ipc.js";
import { handleIpc, sentFrom } from "../ipc/ipc.js";
import { serverHeadersFor } from "../setup/setup-config.js";
import type { PersistentLoginStore } from "./persistent-login.js";

function activeTargetUrl(event: IpcCaller): string | null {
  if (!sentFrom("app", event) || !desktop.mainWindow || desktop.mainWindow.isDestroyed()) {
    return null;
  }
  return appWindowTargets.get(desktop.mainWindow) ?? null;
}

export function registerPersistentLoginIpc(store: PersistentLoginStore) {
  handleIpc("desktop.auth.getSavedLogin", async (event) => {
    const targetUrl = activeTargetUrl(event);
    if (!targetUrl) return null;
    return store.getSavedLogin(targetUrl);
  });

  handleIpc("desktop.auth.saveLogin", async (event, rawInput) => {
    const targetUrl = activeTargetUrl(event);
    if (!targetUrl || typeof rawInput !== "object" || rawInput === null) return false;
    const { email, password, rememberMe } = rawInput as Record<string, unknown>;
    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      typeof rememberMe !== "boolean"
    ) {
      return false;
    }
    return store.saveLogin(targetUrl, { email, password, rememberMe });
  });

  handleIpc("desktop.auth.rememberEmail", async (event, rawEmail) => {
    const targetUrl = activeTargetUrl(event);
    if (!targetUrl || typeof rawEmail !== "string") return false;
    return store.rememberEmail(targetUrl, rawEmail);
  });

  handleIpc("desktop.auth.markSignedOut", async (event) => {
    const targetUrl = activeTargetUrl(event);
    if (!targetUrl) return;
    await store.markSignedOut(targetUrl);
  });

  handleIpc("desktop.auth.clearLogin", async (event) => {
    const targetUrl = activeTargetUrl(event);
    if (!targetUrl) return;
    await store.clearLogin(targetUrl);
  });

  handleIpc("desktop.auth.signInWithSaved", async (event) => {
    const targetUrl = activeTargetUrl(event);
    if (!targetUrl) return { ok: false, error: "Desktop auth is unavailable." };
    const senderSession = event.sender.session;
    const headers = serverHeadersFor(targetUrl, desktop.currentSetup);
    return store.signInWithSaved(targetUrl, {
      headers,
      fetchFn: (input, init) =>
        senderSession.fetch(input, { ...init, bypassCustomProtocolHandlers: true }),
    });
  });
}
