import type { Hono } from "hono";
import type { AppEnv } from "../env.js";
import type { VoiceNoteDeps } from "../voice-notes.js";
import { createVoiceNotes, mountVoiceNoteRoutes } from "../voice-notes.js";
import { sttFallbackFromEnv } from "./stt-fallback.js";

/** Wires voice notes up with the deployment's speech server, when it runs one, and starts them. */
export function mountVoiceNotes(
  app: Hono,
  deps: Omit<VoiceNoteDeps, "env">,
  { dataDir, mcpAllowPrivateEndpoint, maxAttachmentsPerMessage, sttFallback }: AppEnv,
  authenticate: Parameters<typeof mountVoiceNoteRoutes>[3],
) {
  const voiceNoteDeps: VoiceNoteDeps = {
    ...deps,
    env: {
      dataDir,
      mcpAllowPrivateEndpoint,
      maxAttachmentsPerMessage,
      sttFallback: sttFallback ?? sttFallbackFromEnv(),
    },
  };
  const voiceNotes = createVoiceNotes(voiceNoteDeps);
  mountVoiceNoteRoutes(app, voiceNoteDeps, voiceNotes, authenticate);
  voiceNotes.start();
  return voiceNotes;
}
