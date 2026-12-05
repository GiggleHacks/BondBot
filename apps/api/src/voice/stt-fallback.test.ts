import type { Actor } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import type { VoiceDeps } from "../calls/voice.js";
import { effectiveVoiceStatus } from "../calls/voice.js";
import { sttFallbackFromEnv } from "./stt-fallback.js";

const actor = {
  userId: "user-1",
  spaceId: "space-1",
  organizationId: "org-1",
  role: "owner",
} as unknown as Actor;

function emptyVoiceDeps(env?: VoiceDeps["env"]): VoiceDeps {
  return {
    prisma: {
      spaceSettingOverride: { findUnique: vi.fn(async () => null) },
      userVoiceCredential: { findFirst: vi.fn(async () => null) },
      userVoicePreference: { findFirst: vi.fn(async () => null) },
      spaceVoicePreference: { findFirst: vi.fn(async () => null) },
      spaceMember: { findUnique: vi.fn(async () => null) },
    } as unknown as VoiceDeps["prisma"],
    secrets: {} as VoiceDeps["secrets"],
    env,
  };
}

describe("sttFallbackFromEnv", () => {
  it("returns undefined when VOICE_NOTES_STT_URL is unset or blank", () => {
    expect(sttFallbackFromEnv({})).toBeUndefined();
    expect(sttFallbackFromEnv({ VOICE_NOTES_STT_URL: "   " })).toBeUndefined();
  });

  it("reads baseUrl and defaults model to whisper-1", () => {
    expect(sttFallbackFromEnv({ VOICE_NOTES_STT_URL: " http://stt:8000/v1 " })).toEqual({
      baseUrl: "http://stt:8000/v1",
      model: "whisper-1",
    });
    expect(
      sttFallbackFromEnv({
        VOICE_NOTES_STT_URL: "http://stt:8000/v1",
        VOICE_NOTES_STT_MODEL: "faster-whisper-small",
      }),
    ).toEqual({
      baseUrl: "http://stt:8000/v1",
      model: "faster-whisper-small",
    });
  });
});

describe("effectiveVoiceStatus with sttFallback", () => {
  it("advertises transcribe=true when deployment sttFallback is configured without voice credentials", async () => {
    const status = await effectiveVoiceStatus(
      emptyVoiceDeps({ sttFallback: { baseUrl: "http://stt:8000/v1", model: "whisper-1" } }),
      actor,
    );
    expect(status.configured).toBe(false);
    expect(status.ready).toBe(false);
    expect(status.transcribe).toBe(true);
  });

  it("advertises transcribe=false when neither voice credentials nor sttFallback are configured", async () => {
    const status = await effectiveVoiceStatus(emptyVoiceDeps(), actor);
    expect(status.transcribe).toBe(false);
  });
});
