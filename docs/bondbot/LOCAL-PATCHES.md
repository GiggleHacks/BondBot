# BondBot (patched Rakazo)

BondBot is a patched build of [elie222/rakazo](https://github.com/elie222/rakazo) (Apache-2.0). Upstream base commit: `572755b41` (2026-11-16). The `bondbot` branch is that commit plus every local change in one commit; `git diff 572755b41..bondbot` shows exactly what was changed.

Notes below are the author owner notes. Paths, image names and rollback tags refer to the original Unraid deployment and need adapting. Do not paste API keys into this repo.

---

# Rakazo local patches - read before updating or rebuilding anything

The stack runs the locally committed image `rakazo-voice:local` (.env: RAKAZO_IMAGE=rakazo-voice, RAKAZO_IMAGE_TAG=local).
Pulling an upstream image or changing those two lines DROPS every patch below. Re-apply from the patch scripts, then rebuild.

## Always-on rules the owner asked for (universal, forever, all bots incl. new ones)

1. Model selection and thinking strength are fully user-controlled (forced High effort and forced OpenAI-compatible thinking overrides were removed in v0.19.0).
2. Reasoning is captured for bots when enabled and shown under replies (foldable; controlled by Settings › BondBot › Show reasoning). /data/reasoning-bots.txt holds `*` on the data volume. Inline <think>..</think> in a reply is moved into the block. (reasoning-capture.ts)
3. Live badge: tiny LIVE/fps pill in the computer preview, injected via apps/web/src/novnc-html.ts (needs a web container restart to load; patch8-livebadge.mjs).
4. UI: BondBot Quake wordmark + version (ui-brand-20261120), model-vendor icons (ui-model-icons-20261120), Monitor badge (v0.1.2). Optional BondBot features live in Settings › BondBot.

## How to deploy a change (gotcha learned 2026-11-20)

Build in a scratch container from rakazo-voice:local, docker cp the new files into the running containers, restart, then
BEFORE `docker commit rakazo-api-1 rakazo-voice:local` sync ALL THREE sets of files into rakazo-api-1 (commit is taken from api):
worker: /app/apps/worker/dist + /app/packages/adapters/src (from rakazo-worker-1)
web: /app/apps/web/dist + /app/apps/web/src (from rakazo-web-1) (use `docker exec -u root` for rm)
api: /app/apps/api/dist
Otherwise a container recreate silently reverts the other services. Verify with `docker run --rm --entrypoint sh rakazo-voice:local -c "grep -c ... "`.
Rollback tags: pre-thinkon-20261120, pre-higheffort-20261120, pre-left-20261120, pre-brand-20261120, pre-reasoning-v2-20261120, pre-reasoning-20261120, pre-modelicons-20261120.
Changelog: CHANGELOG-BONDBOT.md (bump apps/web/src/lib/bondbot-version.ts on UI deploys).

GOTCHA: do not use the lingui t`` macro for new strings in local patches - production builds show the message id (e.g. rQJzEg) because the catalogs do not contain them. Use plain strings.
GOTCHA: test UI changes in headless Chromium before deploying (harness recipe in ui-voicenote-20261120/: vite harness config + cdp_vn.py).

AUTO-PAY (2026-11-21): run-tool-gate.ts autoPaid (patch18.mjs in ui-autopay-20261121/) + a spending_limits row (1.00 USD total) for the owner's user. Re-apply both after an upstream update; without the row paying asks every time. A rule that requires approval, a run the owner did not start, and a run that took in someone else's message still ask.

MODEL SWITCH (2026-11-21): patch19.mjs in ui-modelswitch-20261121/ touches contracts (model_switch block, botModels.mostUsed), api (routes/model-usage.ts, model-switch-note.ts, bots.ts, router.ts) and the web header/Shell/message-view. Re-apply after an upstream update; rebuild api, worker and web.

## VPN manager: forgive one failed internet check (2026-11-21)

- File: /boot/config/rakazo-vpn-manager.py (host daemon, started from /boot/config/go). Backup: rakazo-vpn-manager.py.bak-20261121 (in /boot/config and here).
- Why: a single slow/failed `curl` probe (every ~12s) flipped a computer to "blocked" in the UI while the tunnel was fine (seen on YouTuber1 under heavy load, 04:10 UTC).
- Change: a computer shows "blocked" only after 3 probe failures in a row (FAIL_TOLERANCE, pinned by a test since 2026-12-10); probe curl --max-time 6; failed probes are logged (first of each streak, then every 25th) to /var/log/rakazo-vpn-manager.log with the reason. Tunnel-down and kill switch (iptables) logic untouched; policy changes (set/reconcile) are never smoothed.
- Re-apply / test: vpnfix-20261121/patch.py <orig> <new>; test.py <file> (10 checks). Restart: kill -TERM the python3 pid, then run the go-file line.
- Known, not changed: apply_iptables_policies() flushes then re-adds the KS/MANGLE chains every loop (non-atomic), a millisecond-scale gap. Could be made atomic with iptables-restore.

## 2026-11-23 audit fixes (v0.1.20 / 1.6.1)  see docs/bondbot/CHANGELOG-BONDBOT.md

- Host VPN manager is now infra/vpn-manager/rakazo-vpn-manager.py in the repo (moved there from infra/compose in 0.6.0) (the deployed file; it is copied to /boot/config/rakazo-vpn-manager.py, together with rakazo_vpn_http.py, rakazo_vpn_profiles.py and rakazo_vpn_tunnels.py beside it). Tests: `python3 infra/vpn-manager/test/test_vpn_manager.py` (all host commands mocked).
- Restart the daemon WITHOUT touching kernel rules (they persist): send SIGTERM to the process whose cmdline is exactly `python3 /boot/config/rakazo-vpn-manager.py`, then run the /boot/config/go launch line. Do not `pgrep -f` a pattern that also appears in your own shell command line (it will match the shell).
- Env for the daemon: RAKAZO_VPN_ALLOWED_HOSTS (extra Host headers for the :5174 dashboard; *.ts.net names are always accepted), RAKAZO_VPN_HTTP_PORT, RAKAZO_VPN_STATE_PATH, RAKAZO_VPN_SOCK. State file keeps a .bak next to it.
- Supervisor (infra/sandboxes/supervisor/src/routes.ts, runs from source with tsx): PUT /vpn/homes refuses to lock or pick a VPN unless computer egress is restricted, and refuses to lock without SANDBOX_COMPUTER_DNS (needed so DNS cannot leave around the Kill Switch). Both are set live.
- Build environment: the production image cannot build the web app or type-check the API. Use a copy of /mnt/user/appdata/rakazo-src (has node_modules) in a node:24-bookworm container: web `NODE_ENV=production node node_modules/vite/bin/vite.js build` in apps/web, tests `node node_modules/vitest/vitest.mjs run <paths>`, web type-check `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` in apps/web. The API bundle builds inside the prod image (scripts/build-server.mjs after `ln -s .pnpm/esbuild@0.28.2/node_modules/esbuild node_modules/esbuild`). The API project type-check runs out of memory below ~4GB.
- Migration applied by copying the migration folder into rakazo-migrate-1 and `docker start -a rakazo-migrate-1`.
- Deploy used: api dist + changed src into rakazo-api-1, web dist into rakazo-web-1 and rakazo-api-1, routes.ts into rakazo-supervisor-1, restart each, then `docker commit rakazo-api-1 rakazo-voice:local` (tag brand-0.1.20-20261123). Rollback image: rakazo-voice:pre-audit-20261123; VPN manager backup /boot/config/rakazo-vpn-manager.py.bak-20261123 (and /mnt/user/appdata/rakazo/rakazo-vpn-manager.py.deployed-20261123).
- Known pre-existing test failures (24, identical on the baseline): ArtifactFileCard, SettingsOverlay, SpaceSettingOverrides, bot-panel, bot-settings, chat-header, message-hover-actions, type-scale; api voice.test.ts (ElevenLabs transcribe). Pre-existing type errors: ModelSwitcher.tsx:55, lib/voice-note.ts:21.

## 2026-12-10 sync audit: known issues left open (too risky for an unattended fix)

- Host VPN daemon on cccbox is NOT redeployed by image deploys. /boot/config still runs the 2026-12-06 files (FAIL_TOLERANCE = 2, no profileless-lock reload fix). To update: back up /boot/config/rakazo*vpn*.py, copy infra/vpn-manager/{rakazo-vpn-manager.py,rakazo_vpn_http.py,rakazo_vpn_profiles.py,rakazo_vpn_tunnels.py} there, then restart as described under "2026-11-23 audit fixes" (SIGTERM the exact cmdline, rerun the go-file line). Run the tests on cccbox first: `python3 -m unittest discover -s infra/vpn-manager/test` (91 pass on Linux; 12 fail on Windows only).
- vpn-manager: PUT /homes while STATE_CORRUPT rebuilds iptables from an empty state, dropping other bots' Kill Switch until reconcile. rotate holds the global LOCK across slow tunnel bring-up.
- API: VPN changes for one computer are not serialised (the monitor can act on a stale vpnLocked; setVpn/rotate change the host before the database without a per-computer lock). removeVpnProfile can race a set that picks the same profile.
- Adapters: the batch coordinator re-runs sibling side effects after checkpoint/resume, and coordinator siblings skip validateToolArguments / message ordering.
- Auth: a PIN lockout survives a password reset.
- Desktop: Host Bridge `runCommand` spawns a bare command name, which Windows resolves in the workspace folder first (a repo can plant git.exe); npm/pnpm .cmd shims fail with shell:false. Removing a saved server leaves its encrypted login in the persistent vault. The installer sync has no checksum.
- Web: about 139 BondBot-only strings still use the Lingui macros (MultiviewTile/Workspace, bulk dialogs, bot-panel, create-bot-dialog...). Builds that run extract-template show English; a hot-patch that skips it shows message ids.
- The bot computer image (rakazo-computer-sudo:local) was not rebuilt, so upstream's rakazo-browser-egress helper is not in it yet; per-bot browser egress needs that rebuild.

## Desktop default server comes from the build (2026-11-27)

`RAKAZO_CLOUD_URL` used to be a literal in `apps/desktop/src/main/setup/setup-config.ts`. It is now
taken from the environment at build time (`apps/desktop/scripts/build.mjs` inlines it) and validated,
falling back to the local stack (`http://127.0.0.1:45173`) when unset — so a development build behaves
as before, but a shipped build must set it or it offers the local stack to users.

Set it on every desktop build, or the installers have no default server:

    RAKAZO_CLOUD_URL= pnpm --filter @rakazo/desktop build

`pnpm --filter @rakazo/desktop build` runs `scripts/build.mjs`, which is where the value is baked. Set it
in the same environment as the build, e.g. in the release workflow's build step, or in `eas.json`-style
CI env. `release-desktop.yml` now passes `vars.RAKAZO_CLOUD_URL` (and `vars.RAKAZO_PASSKEY_RP_ID`) into
that step, so on GitHub only the repository variable is needed:

    Repository → Settings → Secrets and variables → Actions → Variables → New variable
    RAKAZO_CLOUD_URL =

`RAKAZO_PASSKEY_RP_ID` is optional. When unset, passkeys use the domain in `RAKAZO_CLOUD_URL`. Set it
only when the passkey domain differs from that host, or when the cloud URL is an IP address
(passkeys then fall back to `localhost`).

Packaging and notarization are unaffected: only `scripts/build.mjs` reads the value.

## Desktop downloads

The server offers `BondBot.exe` and `BondBot.dmg` from `<data dir>/downloads`. The macOS download
appears in the app only when `BondBot.dmg` is there.
