import { useTimeout } from "@rakazo/chat-ui/hooks";
import { Button } from "@rakazo/ui-web";
import { CircleAlert, CircleCheck, Download, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";

type AndroidApp = {
  appVersion?: () => string;
  checkUpdate?: () => void;
  switchServer?: () => void;
  currentServerUrl?: () => string;
  /** False when the app was built without an update server. Older apps lack it and always have one. */
  updatesEnabled?: () => boolean;
};
type Outcome = { status: "current" | "available" | "offline" | "silent"; text: string };

/** The spinner stays at least this long, so a fast answer is still seen. */
const MIN_SPIN_MS = 1100;
/** An older app never answers; stop spinning after this. */
const GIVE_UP_MS = 12_000;

/** In the Android app only: the app's version and a button that checks for a newer one now. */
export function AppUpdateSetting() {
  const app =
    typeof window === "undefined"
      ? undefined
      : (window as unknown as { BondBotNative?: AndroidApp }).BondBotNative;
  const [checking, setChecking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const started = useRef(0);
  // The app's answer, held until the spinner has been seen.
  const [answer, setAnswer] = useState<{ outcome: Outcome; wait: number } | null>(null);

  useEffect(() => {
    const w = window as unknown as {
      bondbotUpdateResult?: (status: string, text: string) => void;
    };
    w.bondbotUpdateResult = (status, text) =>
      setAnswer({
        outcome: { status: status as Outcome["status"], text },
        wait: Math.max(0, MIN_SPIN_MS - (Date.now() - started.current)),
      });
    return () => {
      delete w.bondbotUpdateResult;
    };
  }, []);
  useTimeout(
    () => {
      setChecking(false);
      setOutcome(answer?.outcome ?? null);
      setAnswer(null);
    },
    answer ? answer.wait : null,
    answer,
  );
  // An answer ends the wait, so an earlier check can never report silence over a later one.
  useTimeout(
    () => {
      setChecking(false);
      setOutcome({ status: "silent", text: "" });
    },
    checking && !answer ? GIVE_UP_MS : null,
    started.current,
  );

  const canCheckUpdate = Boolean(app?.checkUpdate && app.updatesEnabled?.() !== false);
  const canSwitchServer = typeof app?.switchServer === "function";
  if (!canCheckUpdate && !canSwitchServer) return null;
  const version = app?.appVersion?.() ?? "";
  const serverUrl = app?.currentServerUrl?.() ?? "";

  function check() {
    if (checking || !canCheckUpdate) return;
    navigator.vibrate?.(15);
    started.current = Date.now();
    setOutcome(null);
    setChecking(true);
    app?.checkUpdate?.();
  }

  return (
    <SettingsGroup title="BondBot app" data-testid="app-update-setting">
      <style>{`@keyframes bb-pop{0%{opacity:0;transform:translateY(6px) scale(.9)}60%{transform:translateY(0) scale(1.04)}100%{opacity:1;transform:none}}@keyframes bb-sweep{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}.bb-pop{animation:bb-pop .45s ease-out both}.bb-sweep{animation:bb-sweep 1.1s ease-in-out infinite}`}</style>
      {canSwitchServer ? (
        <SettingsRow
          label="Server"
          description={serverUrl || "Switch between BondBot servers."}
          control={
            <Button
              variant="outline"
              size="sm"
              onClick={() => app?.switchServer?.()}
              data-testid="android-switch-server"
            >
              Switch server
            </Button>
          }
        />
      ) : null}
      {canCheckUpdate ? (
        <SettingsRow
          label="Updates"
          control={
            <Button
              variant="outline"
              size="sm"
              disabled={checking}
              onClick={check}
              data-testid="app-update-check"
              className="min-w-40 gap-2 active:scale-95"
            >
              {checking ? (
                <>
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                  Checking…
                </>
              ) : (
                "Check for updates"
              )}
            </Button>
          }
        >
          {version ? (
            <p className="mt-1 text-body-sm text-muted-foreground">Installed version: {version}</p>
          ) : null}
          {checking ? (
            <div
              className="relative mt-3 h-1 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="Checking for updates"
            >
              <div className="bb-sweep absolute inset-y-0 w-2/5 rounded-full bg-primary" />
            </div>
          ) : null}
          {outcome ? <Result outcome={outcome} onRetry={check} /> : null}
        </SettingsRow>
      ) : null}
    </SettingsGroup>
  );
}

function Result({ outcome, onRetry }: { outcome: Outcome; onRetry: () => void }) {
  if (outcome.status === "current") {
    return (
      <p className="bb-pop mt-3 flex items-center gap-2 text-body text-emerald-500" role="status">
        <CircleCheck className="size-5 shrink-0" aria-hidden="true" />
        You're up to date{outcome.text ? ` (BondBot ${outcome.text})` : ""}.
      </p>
    );
  }
  if (outcome.status === "available") {
    return (
      <p className="bb-pop mt-3 flex items-center gap-2 text-body text-amber-500" role="status">
        <Download className="size-5 shrink-0" aria-hidden="true" />
        BondBot {outcome.text} is available. Tap Update in the box that opened.
      </p>
    );
  }
  return (
    <div className="bb-pop mt-3 flex items-start gap-2 text-body text-red-500" role="status">
      <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div>
        {outcome.status === "offline"
          ? "Can't reach the update server. Check your connection and try again."
          : "The app didn't answer. Update BondBot by hand once, then try again."}
        <div>
          <button type="button" onClick={onRetry} className="mt-1 text-body-sm underline">
            Try again
          </button>
        </div>
      </div>
    </div>
  );
}
