import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { bestEffort } from "@rakazo/logging";

/** Files a processing pass makes from a note's parts. */
const WORKING_FILES = ["source", "speech-source", "note.m4a", "speech.wav", "piece.ogg"];

/**
 * Each pass rebuilds these from the parts, so none outlive it. A note that failed keeps only
 * its parts while it waits for a retry, not several decoded copies of the whole recording.
 */
export async function removeNoteWorkingCopies(dir: string): Promise<void> {
  await Promise.all(
    WORKING_FILES.map((name) =>
      bestEffort("remove a voice note working file", rm(path.join(dir, name), { force: true })),
    ),
  );
}

/** The photos picked to go with a note, saved beside its parts. */
export async function readCompanionIds(dir: string): Promise<string[]> {
  try {
    const parsed = JSON.parse(await readFile(path.join(dir, "companions.json"), "utf8")) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string").slice(0, 8)
      : [];
  } catch {
    return [];
  }
}
