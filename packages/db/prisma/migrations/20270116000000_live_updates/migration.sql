-- Local addition (BondBot): account-level toggle for OpenBot-style mid-turn work updates.
ALTER TABLE "user" ADD COLUMN "liveUpdates" BOOLEAN NOT NULL DEFAULT true;
