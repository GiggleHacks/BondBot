import { Trans, useLingui } from "@lingui/react/macro";
import type { SignedOutAccess } from "@rakazo/contracts";
import { Button, buttonVariants, Input, SectionHeading } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { useId, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ErrorNotice } from "../../components/ErrorNotice";
import { PageLoading } from "../../components/PageLoading";
import {
  SettingsGroup,
  SettingsRow,
  SettingsSwitchRow,
} from "../../components/settings/SettingsRows";
import { WindowChrome } from "../../components/WindowChrome";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorDetails } from "../../lib/query/user-error";

/** Admin page: whether the web app shows sign-up, and where signed-out visitors go. */
export function AdminSignedOutAccessPage() {
  const { t } = useLingui();
  const me = useQuery(useSpaceQueries().me.queryOptions());
  if (me.isPending) return <PageLoading />;
  if (!me.data?.isAdmin) return <Navigate to="/app" replace />;
  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
      <WindowChrome />
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <Link
          to="/admin"
          className={buttonVariants({ variant: "ghost", size: "icon" })}
          aria-label={t`Back`}
        >
          <ChevronLeft className="rtl:rotate-180" />
        </Link>
        <SectionHeading as="h2">
          <Trans>Web sign-in</Trans>
        </SectionHeading>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-4 py-6">
          <SignedOutAccessSettings />
        </div>
      </main>
    </div>
  );
}

function SignedOutAccessSettings() {
  const { t } = useLingui();
  const urlId = useId();
  const queries = useSpaceQueries();
  const current = useQuery(queries.signedOutAccess.get.queryOptions());
  const [url, setUrl] = useState<string | null>(null);
  const save = useSave({
    save: (patch: Partial<SignedOutAccess>, client) => client.signedOutAccess.update(patch),
    stale: [queries.signedOutAccess.get.key()],
    onSaved: () => setUrl(null),
    failed: t`Couldn't save sign-in settings`,
  });

  const access = current.data;
  if (!access) {
    if (!current.isLoadingError) return <PageLoading />;
    return (
      <ErrorNotice error={errorDetails(current.error, t`Could not load sign-in settings`)}>
        <Button
          variant="outline"
          size="sm"
          disabled={current.isFetching}
          onClick={() => void current.refetch()}
        >
          <Trans>Retry</Trans>
        </Button>
      </ErrorNotice>
    );
  }
  const hasUrl = Boolean(access.signedOutRedirectUrl);
  return (
    <SettingsGroup>
      <SettingsSwitchRow
        label={t`Sign-up page`}
        description={t`Show the sign-up page on the web`}
        data-testid="signed-out-sign-up-toggle"
        checked={access.signUpPage && !access.hideSignIn}
        disabled={save.pending || access.hideSignIn}
        onCheckedChange={(signUpPage) => save.run({ signUpPage })}
      />
      <SettingsRow
        label={<Trans>Redirect address</Trans>}
        labelFor={urlId}
        control={
          <Input
            id={urlId}
            type="url"
            spellCheck={false}
            value={url ?? access.signedOutRedirectUrl ?? ""}
            disabled={save.pending}
            onChange={(event) => setUrl(event.target.value)}
            onBlur={() => {
              if (url !== null && url.trim() !== (access.signedOutRedirectUrl ?? ""))
                save.run({ signedOutRedirectUrl: url });
            }}
          />
        }
      />
      <SettingsSwitchRow
        label={t`Hide sign-in`}
        description={t`Send signed-out visitors to the redirect address; /sign-in still opens`}
        data-testid="signed-out-hide-toggle"
        checked={access.hideSignIn}
        disabled={save.pending || !hasUrl}
        onCheckedChange={(hideSignIn) => save.run({ hideSignIn })}
      />
    </SettingsGroup>
  );
}
