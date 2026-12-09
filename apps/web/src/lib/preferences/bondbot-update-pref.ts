import type { BondbotUpstreamUpdate } from "@rakazo/contracts";
import { compareBondbotSemver, RAKAZO_SIGNIFICANT_AHEAD_COMMITS } from "@rakazo/core";
import { createStoredPreference } from "./stored-preference";

export const BONDBOT_SKIPPED_VERSION_KEY = "rakazo.bondbotSkippedVersion";
export const RAKAZO_UPSTREAM_DISMISSED_KEY = "rakazo.rakazoUpstreamDismissed";

export interface DismissedUpstreamMilestone {
  baseCommit: string;
  aheadBy: number;
  latestVersion: string | null;
}

function normalizeVersion(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim().replace(/^v/i, "");
  return trimmed || null;
}

export const bondbotSkippedVersionPreference = createStoredPreference<string | null>({
  key: BONDBOT_SKIPPED_VERSION_KEY,
  parse: normalizeVersion,
  serialize: normalizeVersion,
});

function parseDismissedUpstream(raw: string | null): DismissedUpstreamMilestone | null {
  if (!raw) return null;
  const parts = raw.split("|");
  const baseCommit = parts[0]?.trim();
  const aheadBy = Number(parts[1]);
  if (!baseCommit || !Number.isFinite(aheadBy) || aheadBy < 0) return null;
  return {
    baseCommit,
    aheadBy: Math.floor(aheadBy),
    latestVersion: normalizeVersion(parts[2]),
  };
}

function serializeDismissedUpstream(value: DismissedUpstreamMilestone | null): string | null {
  if (!value) return null;
  return `${value.baseCommit}|${Math.max(0, Math.floor(value.aheadBy))}|${value.latestVersion ?? ""}`;
}

export const rakazoUpstreamDismissedPreference =
  createStoredPreference<DismissedUpstreamMilestone | null>({
    key: RAKAZO_UPSTREAM_DISMISSED_KEY,
    parse: parseDismissedUpstream,
    serialize: serializeDismissedUpstream,
  });

/**
 * Returns true when the admin already dismissed this upstream Rakazo milestone and neither a
 * newer tagged release nor another significant batch of commits has landed since.
 */
export function isUpstreamNoticeDismissed(
  upstream: BondbotUpstreamUpdate | null | undefined,
  dismissed: DismissedUpstreamMilestone | null,
): boolean {
  if (!upstream || !dismissed) return false;
  if (dismissed.baseCommit !== upstream.baseCommit) return false;
  if (upstream.aheadBy >= dismissed.aheadBy + RAKAZO_SIGNIFICANT_AHEAD_COMMITS) return false;
  const latest = normalizeVersion(upstream.latestVersion);
  const dismissedVer = normalizeVersion(dismissed.latestVersion);
  if (latest && (!dismissedVer || compareBondbotSemver(latest, dismissedVer) > 0)) {
    return false;
  }
  return true;
}
