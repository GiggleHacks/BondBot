# BondBot changelog

Version is shown at the top left of the sidebar (apps/web/src/lib/bondbot-version.ts). Bump it on every deploy.
Format: major.minor.patch (patch = small fix, minor = new feature, major = big change).

## v0.31.0 / 1.33.0 (2026-12-12)  Desktop Access Sign-In & Mobile Computer Controls

- **Desktop** — Sign in to a server protected by Cloudflare Access through your system browser, including with a passkey. [Setup guide](../self-host-clients.md#connect-the-desktop-app-through-cloudflare-access)
- **Mobile** — Bot computer controls stay at the edge of the screen. Zoom, scrolling, and extra keys are available under **More controls**.
- **Web** — Chat action buttons fit on narrow screens, and expanded single-tool cards show one timestamp. Settings shows one **Computers** entry.
- **Self-host** — Source updates verify that the checkout matches the fetched commit. Database migrations use the image built for that update and have up to ten minutes to finish.
- **Self-host upgrade** — BondBot moved to `GiggleHax/BondBot`. Update any custom Git remotes or container image overrides pointing to the old organization. The new image namespace is `ghcr.io/gigglehax/bondbot`.

## v0.30.0 / 1.32.0 (2026-12-11)  Sparse Chat Timestamps

- **Chat timestamps**: tool activity shows wall-clock times at useful boundaries, and expanded activity shows start times for long calls. The clocks stay consistent when you reopen the chat.
- **Reply timestamps**: delayed replies can show when they were posted, even if they include an attachment or tool activity is hidden.

## v0.29.0 / 1.31.0 (2026-12-11)  Run Timeline & macOS Memory

- **Run timeline**: progress milestones appear next to the tool actions they describe, both during a run and when you reopen the chat. They no longer repeat in Reasoning.
- **Replies**: repeated finish checks no longer publish the same final reply twice.
- **macOS RAM meter**: reclaimable file cache no longer counts as used memory.

## v0.28.2 / 1.30.2 (2026-12-11)  VPN Prompt Buttons & Quieter Upstream Notice

- **VPN prompt**: the choice between giving one bot its own computer and applying to the whole Team Computer no longer spills text out of its buttons. The labels are shorter and wrap when a bot name is long.
- **Rakazo base notice**: it now appears only when upstream is 1,000 or more commits ahead. A new upstream version number on its own no longer raises it, and a dismissed notice returns only after another 1,000 commits.

## v0.28.1 / 1.30.1 (2026-12-11)  Fewer Sidebar Buttons

- **Sidebar**: removed the bell (Approvals Inbox) button from the top of the sidebar. Approval requests still appear in each bot's chat, and Mission Control still shows which bots need you.

## v0.28.0 / 1.30.0 (2026-12-11)  Smoother Streaming & Default Working Habits

- **Streaming draws far less**: a reply streaming in no longer redraws every message in the chat for each chunk. In the nightly benchmark, work per streamed chunk drops from about 42 ms to 15 ms and long stalls while streaming go from 37 to none.
- **No stalled sentence ends**: text held back by batching is sent as soon as the model pauses, so the end of a sentence no longer waits for the next tool call. The last word reaches the screen in about half the time.
- **Typing effect keeps up**: a streamed chunk now appears in one step instead of trailing behind the stream. A reply that arrives all at once still types in.
- **Shorter finish check**: the check after a turn waits at most 8 seconds instead of 20 (`RAKAZO_FINISH_CHECK_TIMEOUT_MS` still overrides it), and its log line records how long it took.
- **Default working habits**: every bot now gets a short built-in paragraph: try before saying it cannot, do the task rather than describe it, look up independent things together, reach unlisted tools through `find_tool`, match effort to the request, and mention what the user will care about. Bots also say they run on BondBot.

## v0.27.2 / 1.29.2 (2026-12-10)  Upstream Rakazo 0.24 Sync & Audit Fixes

- **Upstream Rakazo sync**: merged upstream Rakazo `main` up to `c7d372a1e` (desktop 0.24.0, 240 commits past the previous base), including per-bot browser egress routing, organization allowed domains, approval-period tracking for host computer access, and moving the followed-stream helper into `@rakazo/core`. BondBot's model/thinking controls, reasoning capture, VPN Kill Switch and plain-string UI rules are kept.
- **Bots**: the per-call wrap-up guard that stops a turn at its tool-call budget works again (parallel calls could overshoot it).
- **VPN**: a Kill Switch lock set without a profile now survives a VPN manager restart; a tunnel is marked blocked only after 3 failed checks in a row again; a changed tunnel no longer reuses its old probe result; supervisor `/vpn/*` request bodies are size-capped.
- **Permissions & privacy**: only people who can change a bot's settings can switch, rotate or unlock its VPN; VPN switch prompts are claimed before the host changes; raw supervisor and database errors are no longer shown to members; fleet and voice-note responses are not cached; **Stop all** no longer fails when another member has a private chat running.
- **Voice notes**: finishing the same upload twice no longer transcribes it twice; a keyboard push-to-talk hold of 350-499 ms no longer leaves the microphone recording.
- **Desktop**: Local Host Bridge folder grants are cleared when the app switches to another server.

## v0.27.0 / 1.29.0 (2026-12-08)  Bots Finish the Job, Live Updates & Finish Check

- **Bots keep going**: bots now finish the whole request instead of stopping partway to ask "shall I continue?", try a genuinely different approach when a step fails, and put predictable steps into one `browser_act`, `computer_act` or shell call. A bot that keeps repeating a call that does not fail gets a nudge to change course before the loop guard stops it.
- **Live updates**: in chats a person started, a bot posts one short line saying what it understood before its first tool call, then a line at each milestone (at most 8 per run). Routines, reactions, webhooks, tickets and bot-to-bot runs stay quiet. Each account can turn this off under **Settings › BondBot › Live work updates**; `RAKAZO_LIVE_COMMENTARY=false` turns it off for the whole server.
- **Finish check**: after a chat turn that used tools, a short check asks whether the answer finished the request. If part is missing and the bot can do it alone, it goes back and finishes it, at most 3 times. It sees messages sent mid-task, so "never mind" stops it. Settings: `RAKAZO_FINISH_CHECK`, `RAKAZO_FINISH_CHECK_MAX_CONTINUATIONS`, `RAKAZO_FINISH_CHECK_TIMEOUT_MS`.
- **Defaults**: a turn may make up to 100 tool calls unless `MAX_TOOL_CALLS_PER_TURN` says otherwise (`0` = unlimited); replies stream by default; reasoning models think at low effort unless the bot or connection picks another level.
- **New bot dialog**: long model names no longer push the dialog off screen.

## v0.26.1 / 1.28.1 (2026-12-07)  Strict Upstream Rakazo Tracking & Working Notice Dismiss

- **Accurate upstream base tracking**: updated `RAKAZO_BASE_COMMIT` to the synced `e8a71010c` upstream base commit, raised `RAKAZO_SIGNIFICANT_AHEAD_COMMITS` from 50 to 200 so the upstream badge only appears when genuinely far behind, and added automatic GitHub commit-ancestry and tag verification against `GiggleHax/BondBot` so stale base constants can no longer cause false warnings.
- **Working notice dismissal**: fixed `BondBotUpdatePopover` so clicking **Dismiss** hides the `Rakazo base` warning section and closes the popover instead of leaving the warning visible on screen.

## v0.26.0 / 1.28.0 (2026-12-06)  Upstream Rakazo Base Update, Security Hardening & Fleet Fixes

- **Upstream Rakazo sync**: merged 206 upstream Rakazo commits (including outbound bot phone calls, chat Markdown export, MCP event watches, configurable API key & rate limits, Ukrainian locale, Claude Code/Codex plugin manifests, runtime CA certificates, and Escape-to-close overlays), preserving all BondBot features.
- **Security & isolation hardening**: added CSRF origin enforcement on mutating `/api/fleet/*` endpoints, scoped Local Host Bridge command session grants to exact arguments with revoke-epoch re-validation, bounded file reads and `SIGKILL` timeout escalation, made supervisor VPN boot verification fail closed when the host VPN manager is unreachable, and eliminated path traversal in supervisor home snapshot paths and compiled skill entrypoints.
- **VPN & supervisor reliability**: serialized VPN profile rotation under `RLock` to prevent Kill-Switch downgrade races, added a temporary guard routing rule during tunnel rebuilds to close IP-leak windows, fixed `_Manager.__getattr__` to raise `AttributeError`, guarded home snapshot restores against running containers and cross-device rename data loss, bounded streaming `exec` memory usage, and cleaned up orphan warm-pool directories.
- **Fleet Mission Control & UI fixes**: aligned web `fleet-api.ts` and `ApprovalsInboxDrawer` with API contracts for overview summaries, inbox resolution, and compiled skills; fixed Fleet Wall 1s preview abort loops and blob URL leaks; fixed Fleet overview `unreadCount` off-by-one; added abort/bot-switch guards in `CompiledSkillsPanel` and `ApprovalsInboxDrawer`; and synced `WebRtcIpHandlingPolicy` into hosted Linux desktop browser policies.
- **Performance & CI hygiene**: lazy-loaded Fleet modals, bulk action dialogs, and the bot creation dialog to trim the initial web bundle, split `vaultRoutes` out of `apps/api/src/routes/bots.ts` under the 1,000-line limit, normalized web type-scale tokens across Fleet and bulk components, updated all 17 desktop locale catalogs and iOS screenshot catalog entries, and fixed native capture and stealth GPU tests.

## v0.25.0 / 1.27.0 (2026-12-06)  VPN Stealth 2.0, Fleet Mission Control, Multi-Bot Creation & Persistent Login

- **VPN Stealth 2.0 & OPSEC hardening**: added pre-warmed VPN boot orchestration (`vpn-boot.ts`), modular host VPN manager (`rakazo_vpn_*.py`) with `corrupt` tunnel state handling, `computer/rotateVpn` and `computer/clearVpnCooldown` endpoints, OPSEC audit trails and auto-rotation guards, plus **Dismiss all** for VPN privacy warnings.
- **Fleet Mission Control**: added Fleet view across desktop, web, and mobile (`FleetView`, `ApprovalsInboxDrawer`, `FanoutDrawer`, `CompiledSkillsPanel`, `FleetMetricsCharts`, `FleetPresetSelector`) with fanout prompts, compiled skills, and fleet API endpoints.
- **Multi-bot creation & bot sounds**: expanded the New Bot flow (`create-bot-dialog.tsx`) to create multiple bots at once with creation feedback sounds (`bot-create-sounds.ts`).
- **Desktop persistent login & Local Host Bridge**: added encrypted remembered login credentials for passwordless desktop re-entry (`persistent-login.ts`) and opt-in Local Host Bridge (`host-bridge.ts`) with path allowlists, command allowlists, session grants, and JSONL audit logs.
- **Computer warm pool, snapshots & preview takeover**: added pre-warmed container pool (`warm-pool.ts`), CoW home snapshots (`home-snapshot-routes.ts`), supervisor `browser-routes.ts`, interactive computer preview **Take control** / release buttons, and `20261206140000_perf_indexes` database performance indexes.
- **Chat UX & upstream visibility**: fixed dark-mode user chat bubble fallback visibility (`chat-column.tsx`), multiview mini-chat overflow, and added the Rakazo upstream update indicator (`BONDBOT_UPDATE_UNAVAILABLE`).

## v0.24.4 / 1.26.4 (2026-12-06)  Universal chat bubble colors & BondBot Chat Colors customizer

- **Universal chat colors**: removed per-bot bubble tinting so bot replies no longer shift with the bot's avatar color; bot avatars and speaker names keep each bot's color, while human and bot messages default to a clear Telegram-style contrast (`#2b5278` vs `#182533`) on web, desktop, and mobile.
- **BondBot › Chat colors**: added a live human-vs-bot conversation preview, preset look cards (`Telegram`, `iMessage`, `Tinted`, `Forest`, `Daylight`), quick accent swatches, and full color pickers for your bubble, your text, bot bubble, bot text, and chat background, automatically keeping human and bot bubbles visually distinct.

## v0.24.3 / 1.26.3 (2026-12-06)  Consistent user chat bubble colour & ignorable VPN privacy warnings

- **User chat bubble colour**: kept the user's message bubble a single consistent colour (`#444954`) across every theme and chat so dark themes like Monokai, Ebony and Proton Mail never blend user bubbles with bot bubbles.
- **VPN privacy warnings**: added an **Ignore** button on dismissible VPN privacy warnings (shared IP, missing VPN, mismatched country) in the VPN popover, bot Network card, Settings › VPN, and warning toast, persisted across reloads.

## v0.24.2 / 1.26.2 (2026-12-06)  Desktop updates install themselves

- The desktop app installs a downloaded update on its own, and reopens, once you step away: its windows are hidden or minimised, or the computer has been idle for three minutes.
- Servers pick up a new desktop release every 5 minutes instead of 15, and the app checks every 5 minutes too.

## v0.24.1 / 1.26.1 (2026-12-06)  Plainer server avatars, dark blue switch

- Server avatars no longer carry a coloured letter badge.
- The switch animation is always dark blue instead of the server's colour.

## v0.24.0 / 1.26.0 (2026-12-06)  Server switching from avatars

- **Server avatars**: with more than one server connected, each other server shows as an avatar beside your own in the sidebar footer, Click one to switch. The old pills above the server stats are gone.
- **Quiet switch animation**: the old window breaks into small pixels, spreading out from your avatar, in about half a second. Nothing behind it moves.
- **Remembered servers**: setup's Existing instance address field lists every server you connected before; picking one fills in its headers too.

## v0.23.0 / 1.25.0 (2026-12-06)  VPN fallback prompts, out-of-the-box setup & reliability audit

- **VPN reliability & backup fallbacks**: fixed WireGuard reconnect instability (per-tunnel `PersistentKeepalive=25`, `conntrack` state flush on tunnel recovery, dual-backend `DOCKER-USER` detection for `iptables-nft` and `iptables-legacy`, and immediate event notifications to the supervisor). Added per-bot ordered backup VPN profiles with an interactive **"Switch to backup VPN?"** permission banner in chat, optional per-bot auto-failover, and failover/decline notifications.
- **Out-of-the-box experience**: bot computers now ship with passwordless `sudo` (`RAKAZO_COMPUTER_SUDO=true` default), `ffmpeg`, `yt-dlp`, Node.js/pnpm, and common CLI utilities preinstalled; new installs start the bundled Whisper/Kokoro voice server (`stt`), `updater`, and `vpn` containers automatically, and include guided first-run Setup & VPN checklists.
- **Universal Android APK**: Android builds now support entering or switching servers at runtime with zero hardcoded host URLs and publish cleanly via GitHub Actions.
- **Audit bug fixes & optimizations**: fixed server-side bot search filtering, bounded SSE replay buffer memory, added missing `DELETE /api/voice/notes/:id` cleanup, eliminated N+1 database queries on bot/group lists, and hardened updater progress/retry handling.

## Unreleased  Voice notes work on a new install

- The bundled speech server no longer has to be listed in `RAKAZO_OPENAI_COMPAT_PRIVATE_HOSTS`. Before, voice notes on a new install failed with "Voice note processing failed".

## v0.22.0 / 1.24.0 (2026-12-05)  Always-visible VPN settings & one-click server setup

- **Settings › VPN** is now always shown under **Computers** instead of disappearing when the host VPN manager is not running yet.
- Guided setup & one-click install: when VPN prerequisites are missing, **Settings › VPN** displays a live checklist (Docker computers, restricted egress & Kill Switch DNS, and VPN manager service) and a one-click **Install & Enable VPNs** action for server admins that builds/starts the `rakazo-vpn` container, installs host egress firewall rules, and configures Kill Switch DNS (`1.1.1.1, 1.0.0.1`) automatically.
- Installer defaults: `install-images.sh` now writes `SANDBOX_COMPUTER_DNS=1.1.1.1,1.0.0.1` alongside `SANDBOX_COMPUTER_EGRESS=restricted` on supported Linux Docker hosts.

## v0.21.6 / 1.23.6 (2026-12-05)  Proton Mail theme, chat palette & audit fixes

- Appearance & chat colors: added the **Proton Mail** Carbon theme (`proton-mail`) and matching **Proton Mail** Spectrum palette (`spectrum-proton`), and refined the existing Spectrum chat palettes.
- Bulk actions & voice fixes: prevented duplicate voice prompt sends in `BulkSendPromptDialog`, scoped bulk `Escape`/`Ctrl+A` shortcuts to the sidebar, fixed `Ctrl+click` selection anchor updates and partial-failure retries, fixed bulk Mark as Read/Unread cache updates, and expanded `VOICE_NOTES_STT_URL` fallback to TTS-only voice providers and `effectiveVoiceStatus`.
- Settings, sidebar & CI: updated BondBot settings search entries to match current labels, excluded opt-in toggles from **Turn all on/off**, fixed `Connect apps` footer label measurement and `AppMarkStack` RTL spacing, resolved the Windows/Linux GitHub Release creation race, and cleared all repo check ratchets and Biome formatting errors.

## v0.21.5 / 1.23.5 (2026-12-05)  Rename option on right-click and visible edit icon in BotSettings

- Right-click menu: added **Rename…** with `RenameChatDialog` for bots and groups.
- Bot settings: added a visible pencil edit icon and focused input styling on `InlineProfileField`, and ensured **Edit Profile** closes Multiview and the mobile drawer so BotSettings opens in view.

## v0.21.4 / 1.23.4 (2026-12-05)  STT fallback return shape & test types

- Fixed the `/api/voice/transcribe` `VOICE_NOTES_STT_URL` fallback return shape and context-menu test types.

## v0.21.3 / 1.23.3 (2026-12-05)  Voice dictation in bulk Send Prompt dialog

- Added voice recording and transcription controls (Mic, Discard, Stop & transcribe, Stop & send) to the bulk **Send Prompt** dialog.
- Allowed `/api/voice/transcribe` to fall back to `VOICE_NOTES_STT_URL` when no workspace voice credential is configured.

## v0.21.2 / 1.23.2 (2026-12-05)  Fix bulk right-click crash and remove selection pill

- Replaced standalone `ContextMenuLabel` with a plain header in `BulkBotContextMenu` to satisfy Base UI's `MenuGroupLabel` invariant, and removed the floating bottom selection pill.

## v0.21.1 / 1.23.1 (2026-12-05)  Refined bulk selection & model/prompt dialogs

- Removed the top selection bar and inline checkboxes so sidebar rows stay stationary; turned the header Select toggle into **Select all / Clear**; replaced the bulk Change Model popover with an inline model picker and effort pills; enlarged the bulk Send Prompt dialog.

## v0.21.0 / 1.23.0 (2026-12-05)  Multi-bot bulk selection & VPN alert fix

- Multi-bot selection: Windows-style selection in the sidebar with click-and-drag marquee boxes, `Ctrl/Cmd+click` toggle, `Shift+click` range, `Ctrl/Cmd+A`, `Escape` clear, and a header **Select all** toggle.
- Bulk actions: right-click selected bots to open bulk **Change Model** (model + effort level, Space default, or effort-only), **Send Prompt** (with confirmation warning for 5+ bots), **Move to** section, **Pin/Unpin all**, **Mark as Read/Unread**, **Archive**, and **Delete** with bounded concurrency and per-bot retry on failure.
- VPN alerts: bots without a VPN profile or Kill Switch stay in `direct` state and no longer show `VPN stopped working` / `VPN BLOCKED` alerts when unreachable.
- Settings & releases: added opt-in BondBot switches for **Timezone prompt**, **Bot-coloured bubbles**, and **Connect apps button** (with connected app logos), passed `RAKAZO_CLOUD_URL` and `RAKAZO_PASSKEY_RP_ID` into Windows and Linux release builds, and published Linux AppImage builds.

## v0.20.1 / 1.22.1 (2026-12-05)  Hide the sidebar

- Sidebar: a new button in the sidebar footer hides the whole sidebar on desktop, leaving the chat the full window (the Chats/Board rail stays). A show button at the top left of the chat and Multiview headers brings it back at its previous width, icon strip included. The choice is remembered per account, and the sidebar toggle and New shortcuts also bring it back.

## v0.20.0 / 1.22.0 (2026-12-05)  Rakazo update, privacy checks, network card, pixel model-switch wave

- Base: merged 512 upstream Rakazo commits (math in replies, multi-quote replies, avatar files, new checks), keeping every BondBot change.
- Model switching: the model chip at the top of the chat is gone; the picker by Send stays. Saving a new model plays a short wave of chunky pixels from the picker in the maker's colour (Settings › BondBot › Model switch wave).
- Server stats: chunky 12-block pixel meters for CPU and RAM and stepped signal bars for ping. The stats route now checks the session with the API.
- Side panel: a slightly different surface from the chat, for depth.
- Voice notes: recordings are deleted after two weeks (the transcript stays), are no longer listed in Files, and an expired one says "Audio expired". Fixed the waveform decoder locking up after a few notes.
- Bot panel: a Network card with the bot's public IP, country, route, Kill Switch and computer; Routines moved below Pages and Scratchpad.
- VPN: every VPN in the picker and in Settings › VPN shows its exit or server IP; Settings › VPN counts the files. Test plays a dark sonar blip on success and a dead-line buzz on failure; Test all runs one file at a time and plays one sound at the end. A Space may keep up to 60 VPN files.
- Privacy checks: warnings when bots share one IP ("Warning: These two bots are sharing the same IP address"), when a VPN drops to the server's own IP, when a bot has no VPN while others do, and when a VPN comes out in another country than its label. Each shows once as a toast, in the bot's panel and VPN picker, in Settings › VPN, and as an amber dot on the sidebar flag.
- BondBot settings: regrouped into Look, Workspace and Chat & motion, with one Turn all on/off button; avatar motion always runs.
- Fixes from the code audit: one tab sends the shared outbox at a time; a cancelled send no longer stalls the queue; large uploads keep at most a tenth of the disk free; the update screen backs off while the API restarts; named admins alone may update a server that has them; source updates start pnpm on Windows; VPN state is not polled on servers without VPN support.
- README: a Multiview section with an illustration.

## v0.19.4 / 1.21.4 (2026-12-04)  Default-on BondBot features, companion text for voice notes, new Spectrum palettes, and refreshed app icon

- BondBot Settings (`BondBotSettingsPanel.tsx`): added a top **Enable all BondBot features** master switch and **Turn all on** button; changed BondBot optional features, Show reasoning, Typing effect, Screen backdrop, and Theme animation to default **On** for unset preferences while preserving existing saved `"off"` choices.
- Voice notes & composer: keep the text composer active while recording a voice note so typed/pasted draft text and attachments are staged as companion text (`companion-text.txt`) and sent together in the same message; extracted `saveVoiceNoteCompanions` into `apps/api/src/voice/voice-note-files.ts`.
- Chat colors: added four new Spectrum palettes — **Tactical**, **Cobalt**, **Ember**, and **Matrix** (`chat-spectrum.css`, `theme.js`, `appearance-pickers.tsx`).
- Branding & icons: updated desktop `icon.ico` / `icon.png`, `app-icons/default.png`, `apps/web/public/app-icons/default.webp`, and `DesktopDownloadSettings.tsx` icon source (`/icon-512.png`).

## v0.19.3 / 1.21.3 (2026-12-04)  Silent background auto-updates & server binary pre-sync

- Windows desktop app: removed the interrupting **Update Now / Later** launch prompt so updates now check every 15 minutes and silently download & verify in the background, only showing a non-blocking **Restart to update** toast once already ready on disk — and automatically installing silently when you quit the app (`installOnQuit` -> `--updated /S`).
- Server (`infra/updater`): added a periodic background updater (`BONDBOT_AUTO_UPDATE_INTERVAL_MINUTES`, default 15 minutes) that automatically detects newer BondBot releases on GitHub, pulls, rebuilds, migrates, and rolls out updates without manual clicks.
- API (`desktop-downloads-sync`): server periodically checks GitHub Releases for newer `BondBot.exe` builds and caches them into `<dataDir>/downloads` with SHA-256 verification so desktop clients always download quickly from their server.
- Added automated GitHub Actions release workflow (`.github/workflows/bondbot-windows-release.yml`) to build and attach `BondBot.exe` + `BondBot.exe.json` on version bumps.

## v0.19.2 / 1.21.2 (2026-12-04)  Windows update download progress window

- Windows desktop app: clicking **Update Now** on the launch update prompt now immediately opens a modal download progress window showing live percentage, MB downloaded / total MB, status (`Downloading update…` -> `Starting installer…`), and a `Cancel` button.
- Desktop in-app updater (`DesktopUpdates.tsx`): added a visual progress bar to both the floating update toast and **Settings → Updates** while downloading.

## v0.19.1 / 1.21.1 (2026-12-04)  Visible tinted window dividers

- Raised `--sidebar-border` contrast and added subtle theme-matched accent color across all dark themes (cool blue `#4D9BFF52` on Dark, cyan `#00F0FF4D` on Corrupted, violet `#B8B2FF4D` on Void, teal `#3FE0D04D` on Abyss, magenta `#FF3EA54D` on Neon) for both the bots sidebar divider and the right-hand side panel divider (`ResizableSidePanel` resize handle also highlights with `sidebar-border`).

## v0.19.0 / 1.21.0 (2026-12-04)  BondBot Settings tab, optional features, sound previews & user model control

- Consolidated all pending BondBot updates into one release: the December 4 audit fixes (35 bug fixes and 11 performance improvements), dark-only Appearance themes (Dark, Corrupted, Void, Abyss, Neon) with Spectrum / Spectrum Pastel / Spectrum Neon chat palettes, live VPN tunnel reachability, and optional avatar motion.
- Dedicated **BondBot** Settings tab (web, Windows desktop, Android app, and native mobile): gathers all BondBot additions, themes, typography, sound settings, app updates, and optional features in one place.
- Individual persistent toggles for BondBot additions, defaulting to Off for fresh users while preserving already-saved preferences: Header quick model switcher, Multiview workspace, Screen docked above chat, Connection signal bars, Sidebar server stats, Stop all button, Large file uploads (up to 10 GiB), Voice notes recorder, Show reasoning, Typing effect, Fold long sent messages, Screen backdrop, Theme animation, and Animate avatars with reduced motion. Disabled features stop background polling (host stats, connection monitor).
- Improved Sound settings with direct audition previews: play/stop any sound directly from Settings before enabling it — Message sent, Tool activity, Needs attention, Error, Bot thinking (individual Play buttons for Radar blip, Numbers station, Tritone, and Cluster), and Bot typing (Pin drop) — with granular per-sound enable/disable switches. Background tabs no longer play tick sounds.
- Removed automatic model/thinking overrides: `thinkingLevelFor()` now respects the user's chosen model and thinking level (clamped only to what the model supports, defaulting to Medium when unset) instead of forcing High; removed the forced `reasoning: true` override on OpenAI-compatible models; removed hardcoded `"High"` badges from `ModelSwitcher` and `ModelSwitchNote`.
- Audit & cleanup: removed dead `AudioArtifactPreview` component, unified the 5-module VPN manager (`rakazo_vpn_tunnels.py` + `rakazo_vpn_health.py`), and passed all 169 repo convention/security checks and 70 VPN manager tests.

## v0.18.0 (2026-12-04)  Large files in chat

- Large files in chat: web and desktop can drag in files up to 10 GiB (videos included; .webm, .mkv and .avi are now accepted) and the bot gets them on its computer. They upload in pieces and resume after a dropped connection; an upload that would leave under 500 GiB free is refused up front. Large files show as a download card with no preview. Android keeps the old limit. Needs the whole server updated (API, worker, supervisor, web) and one database migration (artifact size past 2 GiB). Settings: MAX_LARGE_UPLOAD_SIZE_MB, UPLOAD_MIN_FREE_GB. Tested before release with unit tests and one local client-to-server run with a stand-in database.
- Avatars now move on web and desktop even when the system asks for reduced motion (on Windows: Animation effects off). Covers every animated avatar: Operators, pixel sets, the Rakazo and organic bodies, studio shapes and the working ring on photos. Other effects still follow the system setting, and mobile avatars still follow the phone's.

## v0.17.0 (2026-12-03)  Operator avatars, Spectrum chat colours, voice-note setup

- Chat colours: a new Spectrum choice (Settings > General > Chat colors) gives each kind of activity its own hue as a tinted block with a coloured edge. A folded tool run keeps one dot per kind of tool used. Web and desktop.
- Voice notes: the compose files now include a speech server with a writable model cache, and the API downloads the model if it is missing instead of failing the note.
- New avatar family, Operators: Null, Grin, Dead Air and Mute, picked by vote. 64 by 64 pixel figures redrawn live (up to 60 frames a second on large avatars while a bot is busy, 30 at sidebar size) with idle, thinking and typing movement, in the bot's colour. They hold still when the system asks for reduced motion (on Windows: Animation effects off), like the other animated avatars. Mobile shows a still drawing per activity. The Evil robots and Constructs families are removed; bots saved with one of those sets now show an Operator, with no database change. Files: packages/core/src/avatars/operators/, packages/ui-web/src/operator-avatar.tsx, lib/avatar-frame-loop.ts. Not seen on a phone.
- Multiview: drag a bot from the sidebar onto a tile and that tile shows it. A bot already in another tile swaps places with it. Tiles show a dashed outline during the drag and the one under the pointer lights up. Dragging to reorder the sidebar works as before. Desktop only; each tile's computer picker still does the same. Files: pages/shell/multiview/MultiviewDropTarget.tsx, MultiviewWorkspace.tsx. Mouse drag checked in headless Chrome against the drop layer alone, not seen in the real app yet.

## v0.16.1 (2026-12-03)  Theme animation plays on devices that ask for less motion

- Theme animation: the switch now wins over the device's reduce-motion setting (Windows "Animation effects" off). Until it is touched it follows the device, so the animated themes sit still on such a device; turning it on plays them anyway, including Corrupted's jolt. The saved value is on, off, or nothing (follow the device). Found on the live deploy: the themes rendered but stayed on one frame.

## v0.16.0 (2026-12-03)  Animated themes and more Appearance choices

- Animated themes, picked by vote: Corrupted, Void, Abyss and Whiteout (right after Dark in Appearance). Each has its own palette and, on web and desktop, a pixel animation behind the open chat: Corrupted tears colour bars across the screen and briefly jolts the messages sideways, Void flies through stars past a turning planet, Abyss drifts glowing specks and jellyfish up through dark water, Whiteout snows past pine trees. Always optional: Settings > Preferences shows a Theme animation switch when one of these themes is chosen (on by default), reduced motion gets one still frame unless the switch is turned on (0.16.1), and the animation pauses when the chat is off screen. Mobile gets the palettes only. Files: components/theme-backdrop/ (effects.ts is loaded only when an animated theme is chosen), NAMED_THEMES.backdrop in ui-tokens. Voting page: artifact BondBot theme vote (theme-lab/index.html). Not seen in the real app yet.
- Appearance themes: System, Light and Dark, then twelve named themes. Dark: Black (true black for OLED), Graphite (the old Dark gray, now a clearly lighter charcoal), Midnight (old Dark blue), Amethyst (old Dark purple, richer), Forest, Ocean, Ember, Merlot, Neon. Light: Paper (warm cream), Sky, Blossom. Saved choices keep working (the old ids stay). Each menu entry shows a small swatch in that theme's own colours. Every theme passes the same contrast tests as Light and Dark; Midnight's white-on-blue button was below 4.5:1 and is a step deeper now. One source: NAMED_THEMES and themePaletteOverrides in packages/ui-tokens (tokens.css regenerated), mirrored in apps/web/public/theme.js. Web settings, command menu and mobile menu all read the list from there. Not seen in the real app yet, only in a preview built from tokens.css.
- New thinking and typing sounds, picked by vote from synthesized candidates. Reasoning now ticks as thinking and the reply as typing, each with its own sound. Each bot keeps one thinking voice, chosen from its id so it sounds the same everywhere: Radar blip, Numbers station, Tritone or Cluster. Typing is a very soft Pin drop for every bot. Every tick is one of several slightly detuned takes, so a patter never repeats exactly. The old relay tick is gone. Same switch as before (While a bot thinks or writes). Files: lib/sounds/tick-voices.ts (voices and synthesis), chat-sounds.ts, chat-sound-events.ts. Not heard in the real app yet.
- Desktop app: if your server cannot be reached at launch (for example during an update), the setup window now keeps retrying it every 5 seconds and opens by itself, and Existing instance shows the address instead of an empty field. Needs a rebuilt desktop app.

## Server-side (2026-11-21, no UI version bump)

- Auto-pay: with a spending limit set, a pay click that the limit allows no longer asks 'Pay on <site>?' (run-tool-gate.ts, autoPaid). Saved-card and saved-login approvals still ask. The limit still refuses anything over it, in another currency (limit currencies are only usd/eur/gbp/ils) or whose price cannot be read, and counts the click just before the press. With NO limit set, paying still asks every time. Limit set by the owner: 1.00 USD in total (period none; Settings can change it). DB row in spending_limits; patch in ui-autopay-20261121/. Rollback tag: pre-autopay-20261121 (and delete the spending_limits row to restore the old behaviour fully).

## v0.1.12 (2026-11-21)

- Model dropdown: tap the model icon in the chat header; Most used (top 3 by runs in the last 30 days) then All models (connected models), current ticked, each with a tiny High. Tap one to switch that bot. Rows dim and the tapped one shows pixel dots while the server saves; on failure a pixel x and a message, nothing changes.
- Pixel animation (about 0.45 s, canvas): plays ONLY after the server has confirmed the switch (rpc.bots.update resolved): old icon breaks into big pixels, new icon sharpens, pixel wipe along the screen edges in the maker's colour, pixel tick, short buzz. Respects reduced motion.
- Faint edge colour around the chat per model maker: Anthropic orange, DeepSeek blue, Grok text-colour (silver on dark, black on light); others none. Setting 'Model colour around the chat' in Account settings turns it off.
- Chat note: after a saved switch the server adds a textless system message {kind: model_switch} ('Switched to Claude Sonnet 5.5 · High' with the maker's icon and time). It has no text so the model never reads it. Best effort: failing to add it never undoes the switch (logged as bot.model_switch_note_failed).
- New API: botModels.mostUsed (routes/model-usage.ts); new block kind model_switch in contracts; recordModelSwitch in apps/api/src/model-switch-note.ts, called from bots.update. Files in ui-modelswitch-20261121/; browser test 30/30 + logic tests. Rollback tag: pre-modelswitch-20261121.

## v0.1.11 (2026-11-21)

- Removed the emoji reaction (smiley) button from the action row under messages (message-hover-actions.tsx, SHOW_REACTION_BUTTON = false; flip to true to bring it back). Row is now Reply, Copy, More. Browser test 11/11 in ui-removeemoji-20261121/. Rollback tag: pre-removeemoji-20261121.

## v0.1.10 (2026-11-21)

- Dedicated Copy button in the action row under every message (React, Reply, **Copy**, More): one tap copies the message text, the icon flips to a tick for ~2s; the More button no longer turns into the tick. Messages with nothing to copy (a lone image) get no Copy button. message-hover-actions.tsx; patch + 10-check real-browser test (incl. real clipboard) in ui-copybutton-20261121/. Rollback tag: pre-copybutton-20261121.

## v0.1.9 (2026-11-21)

- Phone Back gesture: Back now closes the newest open layer instead of leaving the app: docked-screen full screen, then the side panel, the computer window, the menu, and settings/other overlays (each open layer owns one browser history step; closing in the app removes it, so no phantom Back press). lib/back-layers.ts (manager + useBackLayer), wired in Shell.tsx and DockedScreen.tsx. Overlays (URL-driven) now add a history entry when opened and step back when closed by hand (use-shell-navigation.ts); opened by reload/deep link they behave as before. Phone widths only. Patch + 19-check real-browser history test in ui-backgesture-20261121/. Rollback tag: pre-backgesture-20261121.

## v0.1.8 (2026-11-21)

- Phone split view: monitor button in the chat header docks the live screen above the chat. Drag the grip divider up/down (84px minimum, 70% of the view maximum, 40% while the keyboard is up; height remembered), full-screen button (x closes, Chat returns to the split, Escape also exits), x closes the dock. View-only; a sleeping computer shows a message and a Wake button. The screen now loads while docked (use-computer.tsx `docked` option) and the bot panel takes over frame reporting while it is open. Files: pages/shell/DockedScreen.tsx, lib/screen-dock.ts, chat-header.tsx, Shell.tsx, use-computer.tsx; patch + browser test (29/29) in ui-splitview-20261121/. Rollback tag: pre-splitview-20261121.

## v0.1.7 (2026-11-20)

- Chat header: VPN chip is icons only (status dot, shield, country flag; no 'VPN LOCKED' / 'SG' words - the status is still its tooltip and screen-reader label; colour/icon show locked/blocked/fallback/direct). New round model chip between the VPN chip and the bot chip showing the model vendor logo (tap opens the bot panel). Bot panel / sidebar chips unchanged. Files: chat-header.tsx, computer-vpn-control.tsx (iconsOnly prop), ModelBrandIcon.tsx (className prop); patch + browser test in ui-header-20261120/ (16/16). Rollback tag: pre-header-20261120.

## v0.1.6 (2026-11-20)

- Reasoning now streams LIVE while the bot thinks (label 'Thinking...', follows the newest line), above the reply that streams in below it; the saved reply keeps it as the first block, labelled 'Reasoning'. Worker publishes chunks (350 ms, cut at spaces, secrets redacted) as thread.progress {reasoning} events (transient, pruned after the run); core reducer keeps one growing reasoning block first; avatar 'thinking' state not disturbed. Files: reasoning-capture.ts (takeReasoningChunk), run-turn.ts, core/events.ts, core/logo-avatar-activity.ts, message-view.tsx; patch + tests in ui-livereasoning-20261120/. Browser-tested with the real MessageView (10/10). Rollback tag: pre-livereasoning-20261120.

## v0.1.5 (2026-11-20)

- Voice notes (any audio attachment) now look like Telegram voice notes: round play/pause button, real waveform, elapsed / total time, tap or drag the waveform to seek, 1x / 1.5x / 2x speed (sticks), arrow keys +-5s, one note plays at a time, download icon kept, file name only on hover. Loads as it scrolls into view (files over 8 MB wait for play). Files: components/VoiceNotePlayer.tsx, lib/voice-note.ts; patch + browser test in ui-voicenote-20261120/. Tested in headless Chromium (14/14). Rollback tag: pre-voicenote-20261120.
- Note for future UI work: new user-facing strings must NOT use the lingui t`` macro (production builds show the message id like "rQJzEg" unless the catalog has it); use plain strings.

## v0.1.4 (2026-11-20)

- Fix: the Reasoning block was captured and saved but never drawn for normal replies (text + reasoning go through the narration renderer, which skipped the reasoning kind). Now drawn there too (patch10-narration-reasoning.mjs). Rollback tag: pre-narrreason-20261120.

## v0.1.3 (2026-11-20)

- Computer preview (and full window): tiny LIVE / fps badge bottom-right. Green `LIVE 24 fps` = connected + measured frames per second; `LIVE 0 fps` = connected but screen idle; amber CONNECTING / RECONNECTING; red OFFLINE = picture is frozen. Injected into the noVNC page by the proxy (apps/web/src/novnc-html.ts); patch: ui-brand-20261120/patch/patch8-livebadge.mjs. Rollback tag: pre-livebadge-20261120.
- v0.1.3 hotfix: the first badge build wrapped WebSocket in a subclass, which noVNC rejects ("Raw channel missing property: send"), so the computer screen went blank. Fixed by returning a genuine WebSocket (patch9-livebadge-fixed.mjs). Tested in headless Chromium against the real desktop and an animated screen (26-40 fps).

## Server-side (2026-11-20, no UI version bump)

- Thinking is always on for OpenAI-compatible models (Supports thinking switch no longer matters); inline <think>..</think> in a reply is moved into the Reasoning block.
- Every reasoning-capable model always runs at high effort (thinkingLevelFor in pi-runtime-models.ts ignores the per-bot setting). Rollback tags: pre-thinkon-20261120, pre-higheffort-20261120.

## v0.1.2 (2026-11-20)

- Add dedicated-computer Monitor badge above the sidebar VPN chip (sky-blue when running, muted when asleep; top-left avatar corner in collapsed mini mode).

## v0.1.1 (2026-11-20)

- Fix: BondBot mark now sits at the far left of the sidebar header in the browser/phone (an invisible 72px desktop-window spacer was pushing it to the middle).

## v0.1.0 (2026-11-20)  first numbered version

- BondBot wordmark in the Quake 1 console font (top left of the sidebar) with the version underneath; collapsed sidebar shows only the B.
- Model-vendor icon left of each bot's name (Claude "A", Grok X, DeepSeek whale, ...); smaller VPN chip.
- Reasoning dropdown under bot replies (small grey text, open by default, tap the heading to fold). Settings > Show reasoning. Captured for all bots (/data/reasoning-bots.txt).
- Fix: voice notes failed with a non-integer timeout ("delay is out of range").
- Fix: bot list failed to load after adding model info to the roster (spaces route now includes it).
- Local patches from before: bots can use sudo; bot traffic through the Proton VPN with kill switch; bot homes on the array disk; local speech-to-text.

## 0.1.13 (2026-11-21)

- Chat note "Switched to ... · High" made smaller (10.5px, 18px pill) and centred; time moved to tooltip. Files: ui-noteslim-20261121/. Rollback tag: pre-notesmall-20261121.

## 0.1.14 (2026-11-21)

- Model switch animation replaced: pixel effect -> a quick (0.38s) glowing scan line sweeping down the whole page in the maker colour; chip icon swaps as the line crosses it. Files: ui-scanfx-20261121/. Rollback tag: pre-scanfx-20261121.

## 0.1.15 (2026-11-21)

- Voice notes: bubble appears in the chat the instant you release (thin, same size as the player), status underneath: Offline · will send when connected -> Sending -> Transcribing (animated waveform + dots), retry/delete on failure. Player made thinner (260px wide, 48px tall). The old strip above the composer is hidden (SHOW_IN_COMPOSER=false in VoiceNoteQueue.tsx). voice-notes.ts: new snapshot field finishing. Files: ui-voicepending-20261121/. Rollback tag: pre-voicepending-20261121.

## 0.1.16 (2026-11-21)

- Split view: Wake and Retry screen now act inside the dock instead of opening the full-screen computer. use-computer.tsx (dockedRef), use-computer-controls.tsx (openComputer inPlace flag, Retry), Shell.tsx (onWake). Files: ui-dockwake-20261121/. Rollback tag: pre-dockwake-20261121.

## 0.1.17 (2026-11-21)

- Split view: a Refresh button is always in the dock (corner icon next to Full screen/Close, plus a middle Refresh when the pane says Connecting to the screen and has no Wake/Retry). Wakes a stopped computer or reconnects a running one, in place, never full screen; frees itself after 6 s if the screen read hangs. Files: ui-dockrefresh-20261121/ (patch22.mjs then patch22b.mjs). Rollback tag: pre-dockrefresh-20261121.

## 0.1.18 (2026-11-21)

- Split view screen: pinch to zoom like a photo (1x-5x), one finger pans when zoomed, double-tap zooms 2.5x in/out, small 1x chip resets; also in the docked full-screen view. View-only dock only (the control overlay is unchanged). touch-action none on the screen area. Files: ui-pinchzoom-20261121/. Rollback tag: pre-pinchzoom-20261121.

## 0.1.19 (2026-11-22)

- Connection signal bars in the header (right side): 3 green = live, 2 amber = slow/reconnecting, 1 red + slash = offline. Pings /api/auth/ok every 10 s (3 s after a failure), also watches live streams (follow-stream.ts reports open/close) and the browser online flag. Tap = instant check + panel (speed, last answer, Tailscale hint). Files: lib/connection-status.ts, components/ConnectionBars.tsx, chat-header.tsx, follow-stream.ts; tests in ui-connbars-20261122/. Rollback tag: pre-connbars-20261122.

## 0.1.20 / 1.6.1 (2026-11-23)  audit fixes (items 1-11)

- Kill Switch (host VPN manager): lock rules are installed before tunnels come up; one bad profile is skipped instead of stopping the manager; all firewall rules apply in one atomic iptables-restore (-w) with return codes checked; empty/oversized/invalid request bodies are rejected (they used to mean "no VPN, unlocked"); state file is fsynced with a .bak fallback; reconcile never drops a lock that is absent from the payload; the status port (5174) serves read-only GET only with a Host check, country values are validated and the dashboard no longer uses innerHTML; the socket server is threaded with a timeout.
- Locks: moving a bot with a locked Kill Switch to the Team computer is refused; locking/choosing a VPN needs restricted computer egress and SANDBOX_COMPUTER_DNS (so DNS cannot leak around the kill switch).
- Voice notes (server): uploads are capped by the declared size and 20 open notes per user; assembly streams from disk; ffmpeg has a duration limit, a protocol whitelist and a kill-on-abort; at most 2 decode jobs at once; orphan audio and old failed notes are swept; live transcription skips needless re-decodes; duplicate declares and deletes are race-safe; errors shown to members no longer contain paths.
- Voice notes (app): a failed storage write no longer leaves the mic on; IndexedDB failure falls back to memory; interrupted capture is saved and sent; hold-to-talk releases on blur; deleting an uploading note cancels it; requests have timeouts and backoff; AbortSignal.timeout replaced for older iPhones; 401/403 pause the queue instead of failing notes.
- About 40 strings that showed raw ids in production are now plain text (voice notes, VPN menus, Show reasoning).
- Speed/housekeeping: index on runs(userId, createdAt); polling pauses when the tab is hidden; /health no longer logged on success; dead VoiceNoteQueue mount removed.
- Rollback tag: rakazo-voice:pre-audit-20261123. Host VPN manager backup: /boot/config/rakazo-vpn-manager.py.bak-20261123.

## 0.1.21 / 1.6.2 (2026-11-24)  audit fixes & optimizations

- Uploads & outbox (web): fixed `xhrSend` hanging on HTTP `204 No Content` responses (voice note part uploads) and leaking abort listeners; `SendQueue` now schedules backoff retry timers, scopes `threads.send` to the queued item's Space, and triggers session recheck on 401; `PendingOutbox` allows cancelling `confirm` items, shows Retry on backed-off items, and displays non-image filenames.
- Voice notes (web + api): `/api/voice-notes/:clientId/complete` now validates, deduplicates, and writes companion attachments _before_ marking the note `queued` (only while `uploading`); server `assemble()` streams through a single file handle, reuses the assembled `source` file instead of concatenating twice, and skips redundant `advance()` calls on post-send part PUTs; client fixes progress double-counting, per-note companion failure isolation, in-flight part XHR cancellation on discard, companion staging during mic init, map cleanup, and server-side `sending` status display; removed dead `VoiceNoteQueue.tsx` and unused `liveUpload` code.
- Docked screen & UI: closing the docked screen now releases computer control and stops keep-awake pings; cleared stale tap timers across bot switches; enabled desktop mouse click-to-control and zoom reset on takeover; fixed duplicate SVG clipPath IDs for Brazil flags; `/host-stats` now requires a session cookie, handles missing `/proc` safely, and caches samples for 1.5s.
- Host VPN manager & bot lifecycle: batched WireGuard/link status queries (`wg show all dump` + `ip link show`) outside `LOCK`; preserved `PROBE_CACHE` and running state when `docker ps` fails; checked return codes in `ensure_tunnel_up()`; cleared dedicated VPN bridge rules when a bot is deleted; dynamic host country labels in VPN popover.
- Voice player, reasoning, & polling: `VoiceNotePlayer` shares one `AudioContext` with a 2-slot decode queue, resets cleanly on `artifactId` changes, syncs `sharedSpeed` across players, and updates duration on `loadedmetadata`; `reasoning-capture` always strips inline `<think>` blocks, drops empty text blocks, runs the live streaming timer only while thinking, and cleans buffers on abnormal exit; paused hidden-tab timers (`ConnectionMonitor`, noVNC live badge, idle voice-note sweeps), stabilized `setBotVpn`, silenced `/api/auth/ok` and supervisor `/health` OK logs, and fixed the two pre-existing TS errors (`ModelSwitcher.tsx:55`, `voice-note.ts:21`).

## Rakazo base update to v0.16.0 (2026-11-25, not deployed, no version bump)

- Merged upstream v0.16.0 (was 572755b41) into cccbox v0.1.22 and ported the patches into upstream's new file layout.
- Dropped because upstream covers it: the compact "Awake" row, the dock Retry workaround, computer-mode-switch.ts (the Kill Switch unlock guard moved into switchBotComputer).
- Type-check and build pass. Unit tests still failing are ones that already failed before the merge or on upstream, or that expect behaviour BondBot changes on purpose (always-high effort, forced thinking, separate Copy button, hidden Voice tab, untranslated Thai strings). Not checked in a browser; no Docker image built.
- Before deploying: back up the database (upstream drops some computer execution columns). cccbox's patch-in-place recipe in LOCAL-PATCHES.md does not fit a base change; build a full image from infra/compose/Dockerfile.
- Ported the file Share button (phone share sheet) that was live on cccbox but built from an older tree, so it was missing from the 0.1.22 sync.
- Moved the sidebar CPU/RAM widget (host-stats.js) into the source; on cccbox it had only been hand-added to the built page.

## Deployed to cccbox (2026-11-25 19:27 ICT)

- Rakazo v0.16.0 base is live. Images rakazo-voice:v016-20261125 (tagged :local) and rakazo-computer-sudo:v016 (tagged :local), both built off the server and loaded with docker load.
- New compose file from v0.16.0; sudo override is overrides/computer-spec.v016.ts. 41 migrations applied (rehearsed on a copy first).
- Verified: health, web, 332 migrations, throwaway computer boot (sudo, internet, LAN blocked), speech-to-text reachable. Not exercised: a real bot run, voice notes, VPN switching, phone layouts.
- `content-encryption migrate` (upstream 0.14 note) has NOT been run, to keep rollback simple.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v016-20261125/rollback.sh (loses data written after the deploy).

## 0.2.0 / 1.7.0 (2026-11-25)  landing, pixel effects, profile photo, themes

- Sign-in / sign-up landing: everything centered on black. The BondBot skull (apps/web/public/brand/bondbot-landing-robot.webp, pixel art with blue eyes) sits at the top: faint scrambling Quake-font code fills the screen, then the skull forms outward from its eyes in about 2.5 s, each glyph scrambling and settling into a solid pixel in the picture's own colors (contrast raised, slightly darker). Idle: every 6 s a band of it breaks back into code and re-forms; rare single-glyph glitches. A very faint wall of scrolling code sits behind, faded out in the middle. Below: the "BOND BOT" wordmark (blue glow; letters drop in one by one, then a shimmer runs along it every few seconds), then the form. Reduced motion draws everything once. Files: pages/auth/landing/ (robot-ascii.ts pure, RobotBackdrop.tsx, CodeBackdrop.tsx, code-lines.ts, landing.css), AuthFrame in pages/auth/Auth.tsx, components/brand/QuakeText.tsx (moved out of BondBotMark). "Sign in to Rakazo" is now "Sign in". Desktop first-run screen and og tags say BondBot.
- Favicon and app icons (favicon.ico/png, apple-touch-icon, icon-192/512) are the skull's face, pixelated.
- PIN instead of a password (web + desktop screens): "Use a 6-digit PIN" under the password field on sign-up and sign-in. Typing it plays real touch-tones per digit and a short dial-up modem handshake when complete (components/account/PinInput.tsx, lib/fx/dial-tones.ts, Web Audio, no files). The PIN is the account password: stored and checked the same way, no schema change. Server (packages/auth/src/pin-password.ts): new passwords must be 8+ characters or exactly 6 digits; one digit repeated and straight runs (000000, 123456) are refused; 5 wrong PINs for an email address lock PIN sign-in for it for an hour, counted across instances with Verification rows, on top of the per-IP limits; /change-password is rate limited too. A PIN is much weaker than a password: keep this server off the public internet. Mobile has no PIN pad, but a PIN typed into its password field works.
- Pixel effects: pixel trail behind the mouse (components/fx/pixel-fx.ts, loaded after first paint) and a stepped flicker/lift on hover (styles/pixel-fx.css). Settings > Preferences > Pixel effects turns both off on that device (localStorage bondbot.pixelFx); reduced motion also turns them off; touch never draws.
- Profile photo: Settings > Account > Photo (click or drop an image; Remove photo). Cropped to a 192px webp in the browser and saved on the account (better-auth user.image). The account menu header shows the photo and opens Settings. Mobile profile screen has a Photo row (pick + square crop, remove). Server rejects anything but empty, https URLs, or png/jpeg/webp/gif data URLs up to 200k characters (isUserImageValue in contracts; auth user create/update hooks). `me` now returns `image`.
- Themes: Appearance now offers System, Light, Dark, Dark blue and Dark purple (web dropdown, command palette, mobile menu). Tinted palettes are data-palette blocks in tokens.css generated from darkPaletteOverrides in ui-tokens.

## Deployed to cccbox: 0.2.0 (2026-11-25 20:48 ICT)

- Image rakazo-voice:v020-20261125 (tagged :local), built off the server from f2cbef845 and loaded with docker load. api, web, worker and supervisor recreated. No schema change.
- Rehearsed on cccbox first against a throwaway Postgres: easy and short passwords refused, PIN sign-up and sign-in, lockout after five wrong PINs.
- Verified live: services healthy, v0.2.0 in the sidebar, Settings shows Photo, the theme list and Pixel effects. Not exercised: the signed-out landing on the live server, photo upload, a bot run.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v020-20261125/rollback.sh (image pre-v020-20261125; a database dump from just before is beside it).

## v0.2.1 (2026-11-26)

- "Rakazo" is now "BondBot" in what people read: web screens and notices, the installed web app's name, desktop window and dialog text, account emails, passkey and authenticator labels, meeting names and notices, and server error messages.
- Translated text is renamed where it is shown (core `rebrand`/`rebrandCatalog`, hooked into web catalog loading, desktop `t()` and email text), so catalogs and message ids are untouched and upstream merges stay clean. Plain English strings were edited directly.
- Removed the "Enjoying Rakazo?" GitHub star prompt, which pointed at the upstream repository.
- Left as Rakazo on purpose: "Rakazo Cloud" (upstream's hosted service), the mobile app, the desktop app's installed name, bot instructions and the built-in "Rakazo" help skill, web addresses, package names and ids.
- Fixed: three desktop menu messages had lost their translations (their keys had been edited to "BondBot"); they use the original keys again and are renamed when shown.

## Deployed to cccbox: 0.2.1 (2026-11-26 05:54 ICT)

- Image rakazo-voice:v021-20261126 (tagged :local), built off the server from the 0.2.1 working tree on top of 283ad475a (not yet committed at deploy time). api, web, worker and supervisor recreated. No schema change.
- Rehearsed against a throwaway Postgres: PIN and password sign-up and sign-in, and the PIN lockout.
- Verified live: services healthy, no error logs, API reports 1.7.1, page title and installed app name say BondBot, served files carry 0.2.1 and the rename step. Not checked on screen: Chrome could not open the site.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v021-20261126/rollback.sh (image pre-v021-20261126; a database dump from just before is beside it).

## v0.2.2 (2026-11-26)

- The pixel cursor trail now shows only on the sign-in screens (sign-in, sign-up, password reset, join organization) and is removed once you are in. AuthFrame starts and stops it (components/fx/pixel-fx.ts). The hover flicker is unchanged, and Settings > Pixel effects still turns both off.

## Deployed to cccbox: 0.2.2 (2026-11-26 06:12 ICT)

- Image rakazo-voice:v022-20261126 (tagged :local), built off the server from the uncommitted 0.2.2 working tree on top of 283ad475a. api, web, worker and supervisor recreated. No schema change.
- Rehearsed against a throwaway Postgres (PIN and password sign-up, sign-in, lockout). Verified live: services healthy, no error logs, API reports 1.7.2, served files carry 0.2.2. Not checked on screen.
- Rollback to 0.2.1: bash /mnt/user/appdata/rakazo/backup-pre-v022-20261126/rollback.sh

## 0.2.2 follow-up fixes (2026-11-27, no version bump)

- Image uploads from the send queue failed with "Upload failed (400)": lib/send-queue.ts posted a plain JSON body to `/rpc/artifacts/create`. The RPC server expects `{ json, meta }` and answers `{ json }`; the upload now wraps the request and reads replies and errors from inside it.
- Docked screen reconnects by itself: when the screen of a RUNNING computer shows "Screen not connected", it retries when the app returns to the foreground, the network comes back, and on a 2/4/8/16/32 s backoff, then waits for a retry from the user. A stopped computer is never woken (pages/shell/computers/use-computer-controls.tsx).
- Long voice notes could fail with "The value of delay is out of range": the transcription timeout was not a whole number when the file size was not divisible by 3. It is now rounded up (apps/api/src/voice-notes.ts).
- Voice note player made into a compact pill (components/VoiceNotePlayer.tsx) and audio attachments ordered above their transcript text in `MessageView` (pages/shell/chat/message-view.tsx).

## v0.3.0 / 1.8.0 (2026-11-27)

- Multiview: view 2, 3, or 4 bot computers at once on desktop (`2 cols`, `3 cols` or `1 featured + 2 stacked`, `2x2` grid), and max 2 stacked screens on mobile with pill/swipe paging when 3 or 4 are configured.
- Each tile shows a live screen (view-only by default; button or double-click takes control with bot-busy confirmation and an animated focus glow), bot swapper, `Maximize`, and a `More` menu with `Wake computer` / `Turn off computer`, `Refresh screen`, `Save screenshot`, `Open full screen`, `Open full chat`, model switcher, VPN controls, and tile removal.
- Each tile includes a collapsible, drag-resizable mini chat underneath with live replies, send/stop composer, and inline approval cards.

## v0.4.0 / 1.9.0 (2026-11-27)

- In-app BondBot update indicator: checks `GiggleHax/BondBot` `main` on GitHub and shows a crisp red notification dot on `BONDBOT` in the sidebar (and mobile navigation button) for workspace owners/admins when a newer version is available.
- Clickable update popover with version comparison (`vCurrent -> vNext`), changelog notes, optional `Skip` per version, and 1-click update with an animated progress bar (`Checking GitHub` -> `Downloading` -> `Building` -> `Migrating` -> `Restarting` -> auto-reload).
- Works across both Docker Compose deployments (via the `updater` sidecar `/bondbot/status` and `/bondbot/apply` endpoints) and local git checkouts (`git pull --ff-only`, `pnpm install`, `pnpm build`).

## v0.4.1 / 1.9.1 (2026-11-27)  Rakazo base update

- Merged upstream Rakazo main (164 commits after v0.16.0, up to ff3f24666; no newer upstream release exists) into BondBot 0.4.0. All BondBot features, names and looks are kept.
- New from upstream, among others: organization vault and shared sign-ins, organization model connections, shared skills/plugins/MCP servers/app connections, bot API keys with an API, MCP server and CLI, app icon picker, image rows with a cached lightbox, option cards for questions, read-aloud moved into the message menu, line breaks in replies, settings layout cleanup, many fixes. 15 new migrations (additive).
- Conflicts resolved by keeping BondBot behaviour: forced thinking for OpenAI-compatible models now sits on top of upstream's new compatible-model defaults; the five-theme Appearance dropdown is kept over upstream's three-way toggle; voice notes, VPN reconcile, Windows download and the BondBot README are kept; the server image installs ffmpeg plus upstream's fonts; desktop app id stays BondBot and takes upstream's new launcher entry.
- Fixed while merging: the authorization test now covers the 0.4.0 updater routes, and the generated standalone Compose file includes the 0.4.0 updater settings.
- Checked: type-check passes in every workspace (mobile included); Biome and the repo checks show nothing new beyond BondBot's existing baseline. Unit tests: every failure was either already failing on 0.4.0 or is an upstream test expecting behaviour BondBot changes on purpose (always-high effort, forced thinking, auto-pay under a spending limit, ElevenLabs hidden). One more fails only because of an ignored local `packages/i18n/locales/messages.pot`.

## Deployed to cccbox: 0.4.1 (2026-11-27)

- Image rakazo-voice:v041-20261127 (tagged :local), built off the server from c2a98805c and loaded with docker load. New docker-compose.images.yml from the repo (three new optional settings). api, web, worker and supervisor recreated; the sudo computer override and the speech server are unchanged and still work.
- Rehearsed first on a copy of the live database: the 15 new migrations applied (338 to 353), and the new API, booted on a network with no internet, passed health, refused an easy PIN, and handled PIN and password sign-up and sign-in.
- Verified live: services healthy, no error logs, 353 migrations, API reports 1.9.1, the web bundle carries 0.4.1, page title BondBot, speech server reachable. Not exercised: a real bot run, voice notes, VPN switching, the new organization features, the screen in a browser.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v041-20261127/rollback.sh (image pre-v041-20261127; a database dump from just before is beside it).

## v0.5.0 / 1.10.0 (2026-11-28)

- Multiview: the divider between a screen and its chat drags, scrolls (wheel up gives the chat more room) and takes arrow keys, up to nearly the whole tile. A second layout, picked in the Multiview header, gives each bot a full-height chat column with its screen as a small window at the top end (click it for full screen; it can be hidden). That column's composer is text only.
- Wake in the bot panel starts the computer where it is. A separate Full screen button on the preview opens the full window.
- Sleeping bots are drawn grey with a moon (sidebar, chat header, Multiview). The roster is re-read when a computer wakes or stops.
- The bot panel shows the computer's memory and processor use faintly under the name (Docker computers). Read on opening and focus, never polled. Needs the updated supervisor.
- "Connect apps" left the foot of the sidebar; it is now Settings > Integrations (the command palette entry stays).
- Hover no longer flickers or lifts, which is what made the VPN chip jump; hover scaling is gone too. The "Pixel effects" setting is removed; the sign-in cursor trail stays and follows reduced motion.
- Sounds while bots work (message sent, soft ticking while a reply streams, working, needs you, error), turned on with Settings > Play sounds while bots work, now in browsers too. The app's own sound replaces the system notification sound. The sounds are synthesized for BondBot.
- Linux desktop app uses the desktop's own window frame and buttons, and can be packed as BondBot.AppImage (pnpm --filter @rakazo/desktop pack:linux).
- Scrollbars follow the theme.
- Sign-in page is smaller and holds still: the robot and the BOND BOT wordmark are drawn once.
- Checked: type-check passes (the two old billing errors aside); unit tests and repo checks match 0.4.1's failures; 87 targeted browser tests pass and 4 fail the same way on 0.4.1. Not heard or seen on a real server before deploy: the sounds in a live chat, real memory and CPU figures in the panel.

## Deployed to cccbox: 0.5.0 (2026-11-28 07:51 ICT, by the in-app updater)

- Updated with the app's own Update button (image built on cccbox from 1771c3aaf, about 6 minutes). Database dumped to /mnt/user/appdata/rakazo/backup-pre-v050-20261128/ while it built; no schema change.
- Verified live: api, web, worker and supervisor healthy, API reports 1.10.0, the three compose files and the sudo computer override are in use, speech server reachable. One expected "run.queue_delayed" during the restart.
- Seen: the update screen stayed at "Reconnecting 94%" although the server had finished (fixed in 0.5.1).
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v050-20261128/rollback.sh

## v0.5.1 / 1.10.1 (2026-11-28)

- Updates: the red dot is gone. An "Update to vX" button with Skip sits above the CPU and RAM meter. While updating it shows a checklist (download, build, database, restart), a moving bar, size and speed while downloading, time left (from the last update's length), the current build step, and that refreshing is safe.
- Fixed: the page stayed at 94% for ever after a successful update, because it waited on /health, which the web server does not answer with JSON. It now follows the update's own record and reloads when that says finished. A page loaded during an update picks it up.
- The updater sidecar reports live progress. It does not update itself: rebuild and replace its image once (rakazo-updater) for speed, time left and build steps.
- Sounds are on by default (migration turns them on for existing accounts, which also turns on phone push sounds). Each kind has its own switch in Settings > General > Notifications. Thinking ticks are far quieter and sparser, the tool burst quieter, and the send, tool and thinking sounds have four versions each.
- Fixed: the send sound did not play on a real server (0.5.0 too). The build packed small sound files into the page's code, which the content security policy refuses to load. Sounds now stay files.
- Settings > General has two optional looks, both off by default and kept per device. "Colorful chat" colours thinking, tool steps by what they touch (red when one failed), headings, emphasised words, code, links, quotes and errors. "Terminal font" uses Cascadia Mono where installed and the device's monospace elsewhere. The Dark blue theme goes well with it.
- The bot panel's reading is now `RAM 1.2 GB  CPU 8%`, green, amber or red by how full it is.
- Linux (and Windows) desktop with the system window frame: the logo is at the far left again; the room for macOS window buttons is no longer reserved.

## Deployed to cccbox: 0.5.1 (2026-11-28 08:42 ICT, by hand)

- Image built from 3f9b839115 (app) and efbc7ad5f2 (updater, replaced for the first time since 0.4.0).
- Rehearsed against a throwaway copy of the database: the one migration applied, the API started, PIN sign-up and sign-in worked, new accounts start with sounds on.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v051-20261128/ just before. The updater's time estimate was seeded with the 0.5.0 update's length.
- Verified live: all services healthy, API reports 1.10.1, no error lines, the three compose files and the sudo computer override are in use, speech server reachable, the send sound file is served.
- Not checked: the update screen with live speed and time left (it shows at the next update), and the sounds by ear.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v051-20261128/rollback.sh (0.5.0 app and updater; the database stays).

## v0.6.0 / 1.11.0 (2026-11-28)

- VPN files are now managed in the app instead of by hand on the server. Settings > VPN uploads one or many WireGuard (.conf) files at once, tests each one (it says which country and IP bots appear from, or what went wrong) and removes them. Step-by-step help for making a file, with Proton VPN as the example.
- New bot has a VPN choice under the name, with "Block the internet if the VPN stops working" (Kill Switch) on by default. A bot made with a VPN gets its own computer. With no file yet, "Connect through a VPN" uploads one right there and tests it.
- The VPN chip menu links to Settings > VPN. It no longer says "Proton VPN" or assumes Thailand when the host country is unknown; country names come from the browser, so any country works.
- Each Space only sees the files it uploaded, plus files an operator put in the VPN manager's folder (shown as "Added on the server", which the app cannot delete). A bot can only be given a VPN its Space can see. A VPN still used by a bot cannot be removed.
- VPN manager (infra/vpn-manager/, moved from infra/compose/): new upload, remove and test calls; uploaded files are checked (refused if they run commands or do not send all traffic) and saved root-only beside a small note naming their Space; tunnels keep a 25 s keepalive so "connected" stays true on idle tunnels; stale routing rules for a mark or table are cleared before a tunnel is set up. It can now also run as an optional Compose service (`--profile vpn`). Setup guide: docs/bondbot/VPN.md.
- No database change. Existing hand-placed files keep working as shared files.

## Deployed to cccbox: 0.6.0 (2026-11-28 10:20 ICT, updater started over ssh)

- Host VPN manager replaced first (/boot/config/rakazo-vpn-manager.py, old copy in backup-pre-v060-20261128/ and .bak-20261128). After the restart the same bots were on the same VPNs and Kill Switches, all five tunnels up with keepalive, no duplicate routing rules.
- App built on cccbox by the updater from b2dd0c0319. Database dumped to /mnt/user/appdata/rakazo/backup-pre-v060-20261128/ first; no schema change.
- Verified live: services healthy, API reports 1.11.0, no error lines, the supervisor reports the VPN manager with Kill Switch available. A real tunnel tested "connected" (JP). A dummy file went through upload, test ("server did not answer"), a refused removal by another owner, and removal, both against the VPN manager and through the supervisor; nothing was left behind. The new screens were checked in a browser with sample data.
- Not checked: the screens against live data while signed in, and a real file uploaded through the app.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v060-20261128/rollback.sh (0.5.1 app image, compose file and VPN manager; the database stays).

## v0.7.0 / 1.12.0 (2026-11-28)

- Chat list: unread chats show a Telegram-style count bubble (bot replies and other people's messages since you last read it, up to 999+), also on avatars when the sidebar is collapsed. A chat only marked unread keeps a plain dot. The native mobile app is unchanged.
- The server now sends that count with the chat list. Marking a chat read from the list no longer leaves old messages to be counted again, and its "New" divider now starts at the first message after that.
- Settings > VPN: a test shows just the ping and IP address, or "No response", "No internet", "Not going through VPN". New "Test all" button. The long result sentences are gone.
- The VPN manager reports the ping, so the host copy (/boot/config/rakazo-vpn-manager.py) has to be updated by hand. An older manager still works and shows "Working" without a ping.
- VPN flags: a file named like wg-US-CA-1076 is now read as United States (it was read as country "WG" and had no flag), and every country has a flag (flag-icons package), not just 15.
- No database change.

## Deployed to cccbox: 0.7.0 (2026-11-28 about 09:50 ICT, updater started over ssh)

- Host VPN manager replaced first (old copy in backup-pre-v070-20261128/). Same bots on the same VPNs and Kill Switches afterwards, no duplicate routing rules, all seven tunnels tested "connected" with a ping, and the two uploaded US files now read as United States.
- App built on cccbox by the updater from 1694403b2d. Database dumped to /mnt/user/appdata/rakazo/backup-pre-v070-20261128/ first; no schema change.
- Verified live: services healthy, API reports 1.12.0, no API error lines, flag files served, a VPN test through the supervisor returns a ping.
- Not checked while signed in: the unread bubbles, Test all and the new flags on live data.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v070-20261128/rollback.sh (0.6.0 app image, compose file and VPN manager; the database stays).

## v0.8.0 / 1.13.0 (2026-11-28)

- Quick switch (model dropdown in the chat header): a star beside each model pins it to a Starred section at the top, above Most used (the 3 most used that are not starred) and All models. Stars are per account, so phone and desktop match. Needs migration 20270105000000_starred_models before the new API serves it.
- Screen above chat on desktop too: the monitor button in the chat header (phone only before) now shows at every width, in the browser and the desktop app. While the screen is above the chat, the right panel's Computer box says 'Shown above chat' instead of drawing a second copy, and the dock hides while the full window or Multiview is open.
- Screen above chat fixes: on desktop its Full screen button opens the full window (Take control, Teach, screenshot); its buttons move below the chat's find bar while that is open; an account can star at most 100 models.
- Database change: migration 20270105000000_starred_models adds the starred_models table (additive; the old release never reads it).

## Deployed to cccbox: 0.8.0 (2026-11-28 about 11:40 ICT, updater started over ssh)

- App built on cccbox by the updater from d47a716b4a. Database dumped to /mnt/user/appdata/rakazo/backup-pre-v080-20261128/ first (with .env and the compose files).
- Verified live: services healthy, API reports 1.13.0, no API or worker error lines, web answers 200 and carries the new code, starred_models table in place with row security on.
- Not checked while signed in: stars and the screen above chat on live data.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v080-20261128/rollback.sh (0.7.0 app image and compose file; the database stays).

## v0.9.0 / 1.14.0 (2026-11-28)

- Multiview has a third layout, "Text only": every screen is closed and each bot is a full-height chat column.
- Each bot's screen can also be closed on its own (monitor button in its tile header); the chat then takes the whole tile. A closed screen stops streaming. Both choices are kept per device.
- Also first shipped here, already on main: the app offers a macOS download when the server has BondBot.dmg.

## Deployed to cccbox: 0.9.0 (2026-11-28 about 20:40 ICT, by hand)

- Image built from 2b7514c5b2. No schema change. Rehearsed against a throwaway copy of the database: API started, PIN sign-up and sign-in worked.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v090-20261128/ first (with .env and the compose files).
- Verified live: services healthy, API reports 1.14.0, web answers 200 and carries the new view, speech server reachable. One expected "run.queue_delayed": a run in progress at the restart resumed about a minute later.
- Not checked while signed in: the new view on live data.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v090-20261128/rollback.sh (0.8.0 app image and compose file; the database stays).

## v0.13.1 / 1.18.1 (2026-11-29)

- Settings > Bot style opens a gallery of all 20 avatars with their names, grouped by family, instead of a list of names. Mobile keeps its native menu.

## Deployed to cccbox: 0.13.3 (2026-11-29, by hand)

- Image rakazo-voice:v0133-20261129 built from main 296e385dd; api, web, worker and supervisor recreated. No schema, compose, updater or VPN manager change, so not rehearsed.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0133-20261129/ first (with .env and the compose files).
- Verified live: services healthy, API reports 1.18.3, no api, worker or web error lines, web carries 0.13.3, 8 of 8 VPN tunnels up. One supervisor error line was a bot asking its computer for an action it does not support, not this change.
- Checked before deploying in a local copy of the app: four columns with the screens on top, and dragging the chat bar shrinks a screen. Not checked: the live app while signed in.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0133-20261129/rollback.sh (0.13.2 app image; the database stays).

## v0.13.3 / 1.18.3 (2026-11-29)

- Multiview: with four bots on Large screens, a new button beside 2 3 4 puts them in four columns. Each screen sits at the top of its column at its own shape, the chat fills the rest, and dragging the Chat bar sets how much screen shows. The button switches back to 2 by 2. Remembered per Space.

## Deployed to cccbox: 0.13.2 (2026-11-29, by hand)

- Image rakazo-voice:v0132-20261129 built from main 93816255d; api, web, worker and supervisor recreated. The updater image was rebuilt too (rakazo-updater:v0132-20261129), its first replacement since 0.5.1, for the shorter log fix. No schema or compose change, so not rehearsed.
- Host VPN manager: all three files replaced in /boot/config/ and the manager restarted. 8 of 8 tunnels up before and after, every tunnel address is now a single host address, and a dummy upload and removal worked.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0132-20261129/ first (with .env, the compose files and the old VPN manager files).
- Verified live: services healthy, API reports 1.18.2, no api, worker, web, supervisor or updater error lines, web carries 0.13.2, updater answers.
- Not checked: the live app while signed in, a computer replacement keeping its kill switch, or a real phone.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0132-20261129/rollback.sh (0.13.1 app and updater images and VPN manager; the database stays).

## v0.13.2 / 1.18.2 (2026-11-29)

- VPN: replacing a bot's computer (image update, reset, recover) no longer drops its kill switch. An uploaded file's address can no longer pull other traffic into its tunnel, files that set FwMark are refused, and a tunnel that failed to come up at boot is retried.
- Updates: only the server's first account (or an admin) can update BondBot. A long build or compose log no longer breaks the progress view, and an update found after a manual check now shows without a reload.
- Voice notes: deleting one mid-upload removes it from the server too (twenty leftovers blocked new notes for a week), a failed note no longer keeps large copies on disk, a discarded recording can no longer come back and send, and play works again after an error. Notes play as soon as they download.
- Multiview: smoother typing and divider dragging, a lighter control glow, and the chat behind Multiview is no longer marked read unseen. Status marks use the theme colours, so they read in light mode.
- Long chats stream and scroll more smoothly (typing effect steps half as often; a costly chat colour rule removed). The sign-in backdrop draws less, and hidden tabs stop polling server stats.
- Mobile says BondBot instead of Rakazo.

## Deployed to cccbox: 0.13.1 (2026-11-29, by hand)

- Image rakazo-voice:v0131-20261129 built from main 186c0b251. api, web, worker and supervisor recreated. No schema, compose or VPN manager change, so not rehearsed.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0131-20261129/ first (with .env and the compose files).
- Verified live: services healthy, API reports 1.18.1, no api, worker, web or supervisor error lines, web carries 0.13.1 and the gallery, 8 of 8 VPN tunnels up.
- Checked before deploying in a local copy of the app: the gallery at desktop and phone widths. Not checked: the live app while signed in, or a real phone.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0131-20261129/rollback.sh (0.13.0 app image; the database stays).

## v0.13.0 / 1.18.0 (2026-11-29)

- Any bot can wear any of 20 avatar styles: Original, BondBot and eighteen pixel sets (aliens, evil robots, ghosts including Glitch and Daemon, and constructs) that blink, think and work like the logo. Avatar Studio shows them as a grid; the account's default bot style is now a dropdown (a native menu on mobile).
- Multiview tiles have the model and effort picker beside Send, and the sidebar highlights every bot shown in a tile.
- Chat colours are now Off, Steel, Cobalt, Glacier, Carbon and Mint. The purple and orange palettes are gone, and anyone who had one gets Steel.
- Resizing the window is smoother: Multiview's four-tile layout no longer restyles the whole app at one width.
- Also the first release to carry the earlier main CI fixes to the server: voice note, ffmpeg and reasoning settings pass through Compose, no model switch note in an empty chat, a send that fails for lack of a model can open Models, and the host VPN manager is now three files.

## Deployed to cccbox: 0.13.0 (2026-11-29, by hand)

- Image rakazo-voice:v0130-20261129 built from main 188e3569a, the first full deploy from main since 0.10.0: it replaces the cherry-picked live tree and its stale GIT_SHA label, and carries the fix/main-ci merge. The repo compose file was copied over (it adds only two unset pass-through variables) and the host VPN manager is now the three files. The updater image was not rebuilt (only its tests changed). No schema change.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0130-20261129/ first (with .env, the compose files and the old VPN manager).
- Rehearsed on a copy of the database with no internet: restore, migrate (nothing pending) and API health.
- Verified live: services healthy, API reports 1.18.0, no api, worker, web or supervisor error lines, web carries 0.13.0 and the new avatar designs. VPN: 8 of 8 tunnels up and 5 bridges before and after, and a dummy upload and removal worked.
- Not checked: the app while signed in, or a real phone. The desktop app was not rebuilt.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0130-20261129/rollback.sh (0.12.0 app image, compose file and VPN manager; the database stays).

## v0.12.0 / 1.17.0 (2026-11-29)

- Appearance has Dark gray: soft gray surfaces (chat #111111, sidebar #0E0E0E, bubbles and cards #1F1F1F) instead of near-black, with the plain dark text and accents. Also on mobile and in the command palette.
- Settings > Text size: Large raises small and body text by 1px (chat 15 to 16px); headings stay.
- Two calmer chat palettes after Quiet: Sleek (silver, mint green, lavender only for numbers and italics) and Mint (silver and green, no purple).
- Settings previews the font and chat colours on a short sample chat, and hovering a palette swatch shows it before choosing.
- Removed: the faint model-maker colour around the chat and its setting, the sidebar fold button (drag or click the sidebar edge, or Ctrl+B, still fold it), and the Activity bell with its run list.

## Deployed to cccbox: 0.12.0 (2026-11-29, by hand)

- Image rakazo-voice:v0120-20261129 built from what 0.11.0 ran plus only the commits since (shell cleanup, Settings preview, Sleek and Mint, version bump); GIT_SHA label left at c158b7c57. The glow removal was redone by hand on the live tree's older copies (it draws the glow from Shell.tsx there). Still no fix/main-ci merge (f23646e6d): no VPN manager or compose change, compose file on cccbox not changed. No schema change, so not rehearsed.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0120-20261129/ first (with .env and the compose files).
- Verified live: services healthy, API reports 1.17.0, no API, web or supervisor error lines; one expected worker "run.queue_delayed" for a run caught by the restart, which resumed. Web carries 0.12.0, Dark gray, Text size and the new palettes.
- Not checked while signed in: the new looks on live chats.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0120-20261129/rollback.sh (0.11.0 app image; the database stays).

## v0.11.0 / 1.16.0 (2026-11-29)

- Settings > Chat colors picks a palette: Off, Quiet (the earlier muted colours; anyone who had Colorful chat on gets it), Midnight, Belge or Monokai. The vivid palettes colour thinking, each kind of tool step, headings, bold and italic words, inline code, links and numbers, and are darkened in the light theme. They never change the chat's background.
- Replies type out in a quick burst (about half a second for a long one) while they stream, and once when a finished reply arrives while the chat is open. Older messages never animate. Settings > Typing effect turns it off, and reduced motion shows text at once.
- The reasoning block has its own copy button.

## Deployed to cccbox: 0.11.0 (2026-11-29, by hand)

- Image rakazo-voice:v0110-20261129 built from what 0.10.3 ran plus only the chat colour, typing and reasoning copy change and version bump (GIT_SHA label left at c158b7c57 as before). It still does not include the fix/main-ci merge (f23646e6d), including its VPN manager and compose changes. The compose file on cccbox was not changed. No schema change, so not rehearsed.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0110-20261129/ first (with .env and the compose files).
- Verified live: services healthy, API reports 1.16.0, no API, worker, web or supervisor error lines, web carries 0.11.0, the palettes and the new theme.js.
- Not checked while signed in: the palettes, typing and copy button on live chats.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0110-20261129/rollback.sh (0.10.3 app image; the database stays).

## v0.10.3 / 1.15.3 (2026-11-29)

- Phones and other narrow windows: the model button in the message box shows only the model's icon and arrow, so the text field keeps its room.

## Deployed to cccbox: 0.10.3 (2026-11-29, by hand)

- Image rakazo-voice:v0103-20261129 built from what 0.10.2 ran plus only the model button change and version bump. It still does not include the fix/main-ci merge (f23646e6d), including its VPN manager and compose changes. The compose file on cccbox was not changed. No schema change.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0103-20261129/ first (with .env and the compose files). Not rehearsed.
- Verified live: services healthy, API reports 1.15.3, no API, worker, web or supervisor error lines, web carries 0.10.3 and the narrow message box style.
- Not checked: a real phone.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0103-20261129/rollback.sh (0.10.2 app image; the database stays).

## v0.10.2 / 1.15.2 (2026-11-29)

- Sidebar stats: narrower CPU and RAM bars, and a new line under them with the server's address and ping. The dot and ping are green under 150ms, amber from 150ms, red from 400ms or when the server does not answer.

## Deployed to cccbox: 0.10.2 (2026-11-29, by hand)

- Image rakazo-voice:v0102-20261129 built from what 0.10.1 ran (c158b7c57 plus the auto-pay fix) plus only the sidebar stats change and version bump. It still does not include the fix/main-ci merge (f23646e6d), including its VPN manager and compose changes. The compose file on cccbox was not changed. No schema change.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0102-20261129/ first (with .env and the compose files). Not rehearsed.
- Verified live: services healthy, API reports 1.15.2, no API, worker, web or supervisor error lines, web serves the new host-stats.js.
- Not checked: the sidebar while signed in.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0102-20261129/rollback.sh (0.10.1 app image; the database stays).

## v0.10.1 / 1.15.1 (2026-11-29)

- Auto-pay: a pay click now asks first, even within the spending limit, when a rule requires approval for the tool, when you did not start the run (webhook, email, another bot, a ticket, someone else in a shared chat), or when someone else's message joined it. A space set to Never ask still pays without asking.

## Deployed to cccbox: 0.10.1 (2026-11-29 about 06:00, by hand)

- Image rakazo-voice:v0101-20261129 built from c158b7c57 (the 0.10.0 image's source) plus only the auto-pay fix and version bump. It still does not include the fix/main-ci merge (f23646e6d), including its VPN manager and compose changes. No schema change.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0101-20261129/ first (with .env and the compose files). Not rehearsed.
- Verified live: services healthy, API reports 1.15.1, no API, worker, web or supervisor error lines, the new approval check is in the image, web carries 0.10.1.
- Not checked: a real payment, or the app while signed in.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0101-20261129/rollback.sh (0.10.0 app image; the database stays).

## v0.10.0 / 1.15.0 (2026-11-28)

- Quieter chat colours: your messages in a bot's chat sit on a dark bubble faintly tinted with the bot's colour instead of the full bright colour (web and mobile). Colorful chat uses muted tints.
- Settings > General: the Terminal font switch is replaced by a Font picker (System, Inter, Geist, Serif, Rounded, Mono). Fonts ship with the app and load only once chosen. Anyone who had Terminal font on gets Mono.

## Deployed to cccbox: 0.10.0 (2026-11-28 about 22:00 ICT, by hand)

- Image rakazo-voice:v0100-20261128 built from c158b7c57 (0.10.0 on top of 1e247132c). It does not include the fix/main-ci merge (f23646e6d) that reached main during the deploy: that work, including its VPN manager and compose changes, is not on cccbox yet. No schema change, no migrations pending.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0100-20261128/ first (with .env and the compose files).
- Checked before deploying in a local copy of the app: the Font picker, the muted bubbles and Colorful chat.
- Verified live: services healthy, API reports 1.15.0, no API, worker or web error lines, web serves 0.10.0 with the Font picker, font files served as font/woff2 and allowed by the content security policy.
- Not checked while signed in: the new look on live data.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0100-20261128/rollback.sh (0.9.0 app image and compose file; the database stays).

## v0.13.4 / 1.18.4 (2026-11-29)

- Stop all: a button below the last bot stops every bot that is working, across Spaces. It shows only while something is busy. Routines stay on.
- Creating a bot: the full style gallery, with colours, is available in the dialog. A style picked there belongs to that bot only.
- Multiview: "Even out" puts the shown tiles back to equal sizes.
- Notifications: the popup shows a short one-line preview (up to 120 characters) instead of the whole reply.
- Wide screens: the chat column and its bubbles now grow with the window instead of stopping at 960 px. Normal-sized windows look the same.
- Fixed: pasting more than 4,000 characters into an empty message box left it an empty strip.

## Deployed to cccbox: 0.13.4 (2026-11-29, by hand)

- Image rakazo-voice:v0134-20261129 built from main e0fd83b70; api, web, worker and supervisor recreated. No schema, compose, updater or VPN manager change, so not rehearsed.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0134-20261129/ first (with .env and the compose files).
- Verified live: services healthy, API reports 1.18.4, no api, worker, web or supervisor error lines, web carries 0.13.4, the wider chat and Stop all, 9 of 9 VPN tunnels up.
- Checked before deploying: unit tests (only the two known local-only failures), the affected browser tests (five page-helper tests failed on this computer in code this release does not touch), and a big paste on a wide screen in a local copy of the app.
- Not checked: the live app while signed in, or the Linux app itself.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0134-20261129/rollback.sh (0.13.3 app image; the database stays).

## v0.13.5 / 1.18.5 (2026-11-29)

- Chat: your messages now sit on the left with the bot's, told apart by their color (web and mobile).
- Chat: a long message you sent folds to its first eight lines, with Show more (web).

## Deployed to cccbox: 0.13.5 (2026-11-29, by hand)

- Image rakazo-voice:v0135-20261129 built from main 32ab05a6f; api, web, worker and supervisor recreated. No schema, compose, updater or VPN manager change, so not rehearsed.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0135-20261129/ first (with .env and the compose files).
- Verified live: services healthy, API reports 1.18.5, no api, worker, web or supervisor error lines, web carries 0.13.5 and the folding, 9 of 9 VPN tunnels up.
- Checked before deploying: full typecheck, web and mobile unit tests, chat browser tests, and folding with find in a local copy of the app. Not checked: the live app while signed in, or a real phone.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0135-20261129/rollback.sh (0.13.4 app image; the database stays).

## v0.14.0 / 1.19.0 (2026-11-29)  Rakazo base update

- Merged upstream Rakazo main (43 commits, up to a4bd5113e). BondBot names, PIN sign-in, Stop all and the chat layout are kept.
- New from upstream, among others: a page can be installed as its own app from the browser or the desktop app, a page can ask its bot and show the answer, cards for connecting apps continue the chat once connected, gallery photos can be enlarged and stepped through, a bot's Team Computer desktop closes after 30 idle minutes, clearer messages for content filters and image limits, Stop now reaches a quiet turn through a database signal instead of a once-a-second check, and lower API and worker memory use. Five migrations, all additive (one index drop is deferred to the next deploy).
- Stop all: chats are now stopped one database transaction at a time, so stopping many busy chats at once no longer holds every database connection and slows the rest of the app. Open screens get one refresh signal instead of one per chat.

## Deployed to cccbox: 0.14.0 (2026-11-29, by hand)

- Image rakazo-voice:v0140-20261129 built on cccbox itself from main fe9c458f2 (pushed first to the release-0.14.0 branch), because uploads from the build computer to cccbox ran at about 25 KB/s. api, web, worker and supervisor recreated. No compose, updater or VPN manager change.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0140-20261129/ first (with .env and the compose files).
- Rehearsed on a copy of that dump in a throwaway Postgres with no internet: the four new migrations applied (the deferred index drop waits for the next deploy), and the new API booted on it with health 1.19.0 and no error lines.
- Verified live: services healthy, API reports 1.19.0, the four migrations recorded, no api, worker, web or supervisor error lines, web serves 0.14.0, 9 of 9 VPN tunnels up.
- Checked before deploying: full typecheck, repo checks, unit tests (only the known local-only compose smoke failure), the Stop all Postgres suite, and 40 browser tests for sign-in, Stop all, Multiview, chat, composer and billing. Not checked: the live app while signed in.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0140-20261129/rollback.sh (0.13.5 app image; the additive migrations stay).

## v0.15.0 / 1.20.0 (2026-11-30)  Screen backdrop and Multiview fixes

- Screen backdrop: the bars around a scaled computer screen (Multiview tiles, full screen, docked screen) show a slow network of pixel dots in the bot's own color instead of flat gray. It livens up and pulses while the bot is working and winds down to a drift when it stops. Settings > Appearance > Screen backdrop turns it off. The screen page now reports its frame rate to the app and turns see-through only when the app asks, so the mobile app is unchanged.
- Multiview: dividers snap level with the tile beside them and replace the Even out button; double-click or Enter resets one. Full screen opened from a tile stops that bot, replies seen in a tile are marked read without a notification, and tiles share one live stream (threads.subscribeMany) so four tiles no longer use up the browser's connections.

## Deployed to cccbox: 0.15.0 (2026-11-30, by hand)

- Image rakazo-voice:v0150-20261130 built on cccbox from main b601ca677 (pushed first to the release-0.15.0 branch). api, web, worker and supervisor recreated. No compose, updater or VPN manager change.
- Database dumped to /mnt/user/appdata/rakazo/backup-pre-v0150-20261130/ first (with .env and the compose files).
- Rehearsed on a copy of that dump in a throwaway Postgres with no internet: the one pending migration (the index drop deferred from 0.14.0) applied, and the new API booted on it with health 1.20.0 and no error lines.
- Verified live: services healthy, API reports 1.20.0, the deferred index drop recorded, no api, worker, web or supervisor error lines, web serves 0.15.0 and the screen page with the see-through change.
- Checked before deploying: full typecheck, repo checks, and the whole unit suite in four capped shards (only the known local-only compose smoke and translation catalog failures). The backdrop itself was checked in a browser against a stand-in screen. Not checked: the live app while signed in.
- Rollback: bash /mnt/user/appdata/rakazo/backup-pre-v0150-20261130/rollback.sh (0.14.0 app image; the dropped index stays dropped).

## v0.15.1 (2026-12-03)  Desktop control, cursor visibility, side panel & compact model label

- Side panel computer preview: hovering over a running computer preview shows `Click to take control` and clicking it opens the screen and immediately takes control.
- Control transfer & flicker fix: fixed held-frame stacking order (`frame.held` `z-[2]` above loading `z-[1]`) across the full-screen overlay, side-panel preview, docked split view, and Multiview tiles to eliminate blank flicker during control switches; added `Taking control…` loading state and clear `You're in control` header/badge/emerald-border feedback.
- Cursor visibility: injected a high-contrast 32px arrow+emerald-dot cursor and click ripple into controlled noVNC sessions (`apps/web/server/novnc-html.ts`), plus `XCURSOR_SIZE=32` / `left_ptr` in `infra/sandboxes/computer/start.sh`.
- Side panel & split screen: reduced the bot avatar in `BotSettings` (`76px -> 56px`), ensured `min-h-0 flex-1` scrolling in the side panel, and added mouse-wheel pan/zoom scrolling in `DockedScreen`.
- Compact composer model pill: recognize hyphen-prefixed maker marks (e.g. `deepseek-*`), strip 4-digit `MMDD` build suffixes in `shortModelLabel`, and tighten the composer model button width.
