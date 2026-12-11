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
