-- Performance indexes for queued/active run scanning, event lookup, attempt fencing,
-- usage aggregation, and ntfy-watcher message polling.
-- All statements use IF NOT EXISTS so re-application on existing databases is idempotent.

CREATE INDEX IF NOT EXISTS "runs_queued_trigger_createdAt_id_idx"
  ON "runs" ("trigger", "createdAt", "id")
  WHERE "status" = 'queued';

CREATE INDEX IF NOT EXISTS "runs_queued_botId_createdAt_id_idx"
  ON "runs" ("botId", "createdAt", "id")
  WHERE "status" = 'queued';

CREATE INDEX IF NOT EXISTS "runs_active_leaseExpiresAt_id_idx"
  ON "runs" ("leaseExpiresAt", "id")
  WHERE "status" IN ('leased', 'running');

CREATE INDEX IF NOT EXISTS "events_threadId_type_idx"
  ON "events" ("threadId", "type");

CREATE INDEX IF NOT EXISTS "attempts_runId_fence_idx"
  ON "attempts" ("runId", "fence");

CREATE INDEX IF NOT EXISTS "usage_records_runId_idx"
  ON "usage_records" ("runId");

CREATE INDEX IF NOT EXISTS "usage_records_botId_createdAt_idx"
  ON "usage_records" ("botId", "createdAt");

CREATE INDEX IF NOT EXISTS "messages_createdAt_idx"
  ON "messages" ("createdAt");
