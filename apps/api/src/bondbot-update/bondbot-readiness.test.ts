import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Actor } from "@rakazo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { getBondbotReadiness } from "./bondbot-readiness.js";

describe("getBondbotReadiness", () => {
  let tempDir: string | null = null;
  afterEach(async () => {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it("reports actionable setup status for models, computers, vpn, voice, updater, and downloads", async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), "bondbot-readiness-"));
    const deps = {
      dataDir: tempDir,
      prisma: {
        userModelCredential: { count: vi.fn(async () => 0) },
      },
      env: {
        sandboxProvider: "none",
        deploymentModelConfigured: false,
        sttFallback: undefined,
        deploymentVoice: undefined,
      },
    } as unknown as RouterDeps;
    const actor = { userId: "user-1", spaceId: "space-1" } as Actor;

    const result = await getBondbotReadiness(deps, actor);
    const byId = Object.fromEntries(result.items.map((item) => [item.id, item]));

    expect(byId.models?.state).toBe("needs_setup");
    expect(byId.models?.actionHint).toContain("Settings > Models");
    expect(byId.computers?.state).toBe("needs_setup");
    expect(byId.vpn?.state).toBe("optional");
    expect(byId.voice?.state).toBe("needs_setup");
    expect(byId["desktop-downloads"]?.state).toBe("optional");
    expect(byId.integrations?.state).toBe("optional");
  });
});
