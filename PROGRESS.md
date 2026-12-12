## 2026-12-10 — Run progress timeline

- Implemented design 03 in the existing web/Electron tool disclosure. Explicit public milestones appear before their associated tool calls live and in saved replies. They do not become chat messages; provider reasoning is not a source for milestones. The tool activity setting still controls the disclosure. Native mobile is unchanged.
- Kept existing action-row markup, tool categories, failure indicators, palette selectors and theme tokens intact. Tests compare the themed tool row markup with and without a milestone, and cover live event ordering, replay, and final reply text.
- Verification: 510 focused tests passed. Biome (changed source files), `git diff --check`, and contracts/core/adapters typechecks passed. The web typecheck reported Markdown dependency type mismatches in unchanged `markdown-math.ts`. Browser E2E and prompt evals were not run. No deployment.

## 2026-12-10 — Branch deployment preparation

- Rechecked the deployment diff: 443 tests across the disclosure, executor, message events, and snapshot replay suites passed; Biome passed for all 13 changed source files, and `git diff --check` was clean.
- No schema, migration, Compose, or theme changes. Deploy by building the shared app image from this branch and verifying the running API, web, worker, and supervisor use it.

## 2026-12-11 — Timeline 03 local merge

- Included the finish-check fix so repeated retry verdicts publish only one final reply. Kept the macOS RAM patch separate for batch testing.
- Biome, staged diff checks, and 453 focused tests passed on the tested checkout. The full suite and browser E2E were not run; nothing was deployed.

## 2026-12-11 — BondBot minor version bump

- Bumped web and desktop to 0.29.0 and the API to 1.31.0. Added release notes for the run timeline, duplicate-reply fix, and macOS RAM meter.
- Biome and a version consistency check passed. No builds, tags, or deploys ran.

## 2026-12-11 — Sparse timestamps integration

- Reconciled progress milestones with tool call timestamps, preserving grouped calls, pending call timing, and finish times in both live updates and replay. The integration regression fails on the main-side reducer and passes with the combined behavior.
- Installed frozen-lockfile dependencies and generated Prisma types. All 514 focused tests passed across 11 suites, along with changed-file Biome, `git diff --check`, and the contracts, core, adapters, and mobile typechecks.
- Full lint still flags unchanged workspace YAML formatting. Repository ratchets also fail on main; web typecheck remains blocked by the unchanged Markdown dependency type mismatch. Browser and native screenshots were not run.

## 2026-12-11 — Sparse timestamp review and release bump

- Added one reply clock for mixed-content web replies. Hidden tool steps no longer suppress delayed reply clocks on web or mobile.
- Call events include any finish already recorded when emitted; both live and replay preserve it even if completion arrived before the call event.
- Reproduced all five regression assertions before fixing them; 408 focused tests, changed-file Biome, diff checks, and core and mobile typechecks passed. Full lint and repository checks still report baseline issues. Direct adapter and web typechecks report errors in unchanged Stripe and Markdown code. Browser and native E2E were not rerun; the separate single-call duplicate clock is unchanged.
- Bumped web and desktop to 0.30.0 and API to 1.32.0; added release notes. No deployment.

## 2026-12-11 — Card action rail clock on narrow screens

- Below the `md` breakpoint the transcript pads 1rem, so a card frame leaves 144px beside it, and a rail with the clock and three actions needs 146px. That rail made the chat scroll 2px sideways at 720px. Card rails with three or more actions now hide the clock below `md`; the exact time stays in More. Bubbles and two-action rails keep their clock.
- Reproduced on `main` at `d54478ee`. Chromium `transcript-width.spec.ts` passes against a local gallery build. At 720px, the secret and product card rails show three actions with no clock. The MCP approval rail keeps its clock. At 1024 and 1440px every rail shows its clock, with no overflow. 36 focused unit tests, changed-file Biome, and `git diff --check` passed. The web typecheck reports the same Markdown dependency errors as clean `main`. Nothing was pushed or deployed.

## 2026-12-11 — Single tool call duplicate clock

- An expanded single tool call no longer repeats the header clock on its row when both show the same time. Distinct row clocks, multicall clocks, the three-minute threshold, collapse/expand, and reply clocks are unchanged.
- Reproduced on `main` at `d54478ee`. Seeded Chromium before/after screenshots covered live, reload, pause/resume, collapsed, and expanded states. 72 focused tests across six suites, changed-file Biome, and `git diff --check` passed. The web typecheck reports the same two Markdown dependency errors in unchanged `markdown-math.ts` as clean `main`. Browser E2E suite and native were not run; nothing was pushed or deployed.
