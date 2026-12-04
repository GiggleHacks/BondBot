import type { Actor } from "@rakazo/contracts";
import type { Prisma, PrismaClient } from "@rakazo/db";
import { runAsSystem, runAsTenant } from "@rakazo/db";

/** Voice notes exist to be transcribed: the audio is kept two weeks, the transcript for good. */
export const VOICE_NOTE_AUDIO_KEEP_MS = 14 * 24 * 60 * 60_000;

/** A voice note's stored audio older than `cutoff`, matched by the note's nonce or its name. */
export function expiredVoiceNoteAudioWhere(cutoff: Date): Prisma.ArtifactWhereInput {
  return {
    rootArtifactId: null,
    createdAt: { lt: cutoff },
    mimeType: { startsWith: "audio/" },
    OR: [
      { clientNonce: { startsWith: "voice-note:" } },
      { name: { startsWith: "Voice note ", mode: "insensitive" } },
    ],
  };
}

/**
 * Deletes the audio of voice notes past their keep time, oldest first, a batch per call. The
 * message keeps its transcript; its player then says the audio has expired. Returns how many
 * recordings went.
 */
export async function expireVoiceNoteAudio(
  deps: { prisma: PrismaClient },
  actorFor: (row: { userId: string; spaceId: string }) => Promise<Actor>,
  deleteFamily: (actor: Actor, familyId: string) => Promise<unknown>,
  onError: (error: unknown) => void,
  now = Date.now(),
): Promise<number> {
  const rows = await runAsSystem("voice note: find expired audio", () =>
    deps.prisma.artifact.findMany({
      where: expiredVoiceNoteAudioWhere(new Date(now - VOICE_NOTE_AUDIO_KEEP_MS)),
      select: { id: true, spaceId: true, userId: true },
      orderBy: { createdAt: "asc" },
      take: 100,
    }),
  );
  let removed = 0;
  for (const row of rows) {
    try {
      // A note that has not finished keeps its audio until it does.
      const unfinished = await runAsSystem("voice note: check a note is finished", () =>
        deps.prisma.voiceNote.count({ where: { artifactId: row.id, status: { not: "done" } } }),
      );
      if (unfinished) continue;
      const actor = await actorFor(row);
      await runAsTenant(actor, () => deleteFamily(actor, row.id));
      await runAsSystem("voice note: forget expired audio", () =>
        deps.prisma.voiceNote.updateMany({
          where: { artifactId: row.id },
          data: { artifactId: null },
        }),
      );
      removed += 1;
    } catch (error) {
      onError(error);
    }
  }
  return removed;
}
