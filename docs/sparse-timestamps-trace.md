# Sparse timestamps: timing trace

Spec: sparse chat timestamps (approved 2026-12-07). Traced against `main` 4db5283d5.

## What existed

| Need                          | Before                                                                                                                                                      | Where                                                                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Reply publish time            | Yes: `ThreadMessage.createdAt` (DB `now()` in the finalize transaction; the live `thread.message.created` event carries the same transaction's `createdAt`) | `packages/contracts/src/threads/thread-message.ts:60`; written in `finalizeRunOnce`, `packages/db/src/threads/events.ts:~868-967` |
| Group duration                | Yes, but turn-level: `durationMs` on the last `steps` block = run `startedAt` → `completedAt`                                                               | `completedRunBlocks`, `packages/db/src/threads/events.ts:847-863`                                                                 |
| Group start/finish wall clock | No                                                                                                                                                          | —                                                                                                                                 |
| Per-call start/finish         | No. Steps merge same-label calls into `{label, count, outcomes}`; per-call timing existed only server-side as a transient `durationMs` in the audit event   | `message-blocks.ts` steps schema (~327-347); `run-turn-tools.ts:140-162`; `run-model-turn.ts:~385-408`                            |
| Live per-call events          | `agent.tool.called` {name, executionId} and `agent.tool.completed` {executionId, durationMs, outcome}; clients ignored `completed`                          | `run-turn-tools.ts` onToolCalled; `tool-completion-audit.ts`; `thread-snapshot-events.ts:316-331`; `messages/events.ts:122`       |

`ToolHistory` (private args/results) is untouched and still split off by `splitToolHistory`.

## What was added (all optional; legacy records simply lack them)

- Contract: `StepCallTimes {id?, startedAt?, finishedAt?}`; steps entry `callTimes?: StepCallTimes[]` (one per call, aligned with `count`); progress block `pendingToolCalls?` aligned with `pendingToolNames`. `id` is the execution id, present only on live (streamed) rows so `agent.tool.completed` can be matched; persisted blocks never carry it.
- Server: `ReplyState.toolCalls[].startedAt` (stamped when the call is shown; for a call that finished before its event was handled, its measured `finish - durationMs`), `ReplyState.toolFinishedAt` (set when a call ends with an outcome; paused calls do not end). Both survive checkpoint snapshots. A stop ends unfinished calls at the stop time (only calls with a recorded start). `withToolStepOutcomes` writes `callTimes` onto the steps.
- Events: `agent.tool.called` payload gains `startedAt`; `agent.tool.completed` gains `finishedAt` — the same strings saved on the reply, so live and reload match.
- Live reducers (`reduceLiveMessageBlocks`, both projection paths) apply them.
- Group lifecycle is derived, not stored: `toolActivityTimes(steps)` = first call's start, latest end once every call has one. No separate field to drift.

## Not changed

`completedRunBlocks`/`durationMs` (header duration stays run-level). No backfill, no migration (blocks are JSON).
