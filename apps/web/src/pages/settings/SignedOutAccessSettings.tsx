import { Trans, useLingui } from "@lingui/react/macro";
import type { SignedOutAccess } from "@rakazo/contracts";
import { Input } from "@rakazo/ui-web";
import { useEffect, useId, useState } from "react";
import { SettingsRow, SettingsSwitchRow } from "../../components/settings/SettingsRows";
import { clearAuthCapabilities } from "../../lib/auth/auth-capabilities";
import { useSave } from "../../lib/query/query";
import { rpc } from "../../lib/query/rpc";

/** Admin-only Labs rows: whether the web app shows sign-up, and where signed-out visitors go. */
export function SignedOutAccessSettings() {
  const { t } = useLingui();
  const urlId = useId();
  const [saved, setSaved] = useState<SignedOutAccess | null>(null);
  const [url, setUrl] = useState("");
  const save = useSave({
    save: (patch: Partial<SignedOutAccess>, client) => client.signedOutAccess.update(patch),
    onSaved: (next) => {
      clearAuthCapabilities();
      setSaved(next);
      setUrl(next.signedOutRedirectUrl);
    },
    failed: t`Couldn't save sign-in settings`,
  });

  useEffect(() => {
    let alive = true;
    rpc.signedOutAccess.get().then(
      (next) => {
        if (!alive) return;
        setSaved(next);
        setUrl(next.signedOutRedirectUrl);
      },
      // Only admins may read it; for anyone else the rows stay hidden.
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);

  if (!saved) return null;
  return (
    <>
      <SettingsSwitchRow
        label={t`Sign-up page`}
        description={t`Show the sign-up page on the web`}
        data-testid="signed-out-sign-up-toggle"
        checked={saved.signUpPage && !saved.hideSignIn}
        disabled={save.pending || saved.hideSignIn}
        onCheckedChange={(signUpPage) => save.run({ signUpPage })}
      />
      <SettingsSwitchRow
        label={t`Hide sign-in`}
        description={t`Send signed-out visitors away from the web app; /sign-in still opens`}
        data-testid="signed-out-hide-toggle"
        checked={saved.hideSignIn}
        disabled={save.pending}
        onCheckedChange={(hideSignIn) => save.run({ hideSignIn })}
      />
      {saved.hideSignIn ? (
        <SettingsRow
          label={<Trans>Send signed-out visitors to</Trans>}
          labelFor={urlId}
          control={
            <Input
              id={urlId}
              type="url"
              spellCheck={false}
              value={url}
              disabled={save.pending}
              onChange={(event) => setUrl(event.target.value)}
              onBlur={() => {
                if (url.trim() !== saved.signedOutRedirectUrl)
                  save.run({ signedOutRedirectUrl: url });
              }}
            />
          }
        />
      ) : null}
    </>
  );
}
