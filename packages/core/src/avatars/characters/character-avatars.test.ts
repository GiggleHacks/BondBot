import { CHARACTER_BOT_AVATAR_SETS, resolveBotAvatarSet } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { botAvatarActivity } from "../logo-avatar-activity.js";
import { characterAvatarArt, characterAvatarSvg } from "./character-avatars.js";

describe("character avatars", () => {
  it("draws every character set with valid head/eye origins, gradients, and body paths", () => {
    for (const set of CHARACTER_BOT_AVATAR_SETS) {
      const art = characterAvatarArt(set, "#2A92FE", `test-${set}`);
      expect(art.body.length, set).toBeGreaterThan(0);
      expect(art.gradients.length, set).toBeGreaterThanOrEqual(2);
      expect(art.headOrigin, set).toMatch(/^\d+px \d+px$/);
      expect(art.eyeOrigin, set).toMatch(/^\d+px \d+px$/);
      expect(art.eyes.width, set).toBeGreaterThan(0);
      expect(art.eyes.height, set).toBeGreaterThan(0);
    }
  });

  it("produces compact transparent-corner static SVGs for every character set", () => {
    for (const set of CHARACTER_BOT_AVATAR_SETS) {
      const svg = characterAvatarSvg(set, "#A97EFE");
      expect(svg, set).toMatch(
        /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="96" height="96" viewBox="0 0 100 100">/,
      );
      expect(svg.length, set).toBeLessThan(8000);
    }
  });

  it("keeps character sets animated and maps retired sets cleanly", () => {
    expect(resolveBotAvatarSet("hoodie")).toBe("hoodie");
    expect(resolveBotAvatarSet("wraith")).toBe("hoodie");
    expect(resolveBotAvatarSet("nullface")).toBe("hoodie");
    expect(botAvatarActivity({ avatarSet: "hoodie", color: "#00C972" }, "writing")).toBe("writing");
    expect(botAvatarActivity({ avatarSet: "hoodie", color: "#00C972::shape_1" }, "writing")).toBe(
      "idle",
    );
  });

  it("never emits dangling url(#char-rim-still) references and escapes SVG attributes", () => {
    for (const set of CHARACTER_BOT_AVATAR_SETS) {
      const svg = characterAvatarSvg(set, "#A97EFE");
      expect(svg, set).not.toContain("url(#");
    }
    const escaped = characterAvatarSvg(
      "unknown-set" as never,
      "#A97EFE",
      '96" onload="alert(1)' as never,
    );
    expect(escaped).toContain('width="96&quot; onload=&quot;alert(1)"');
    expect(escaped).not.toContain('onload="alert(1)"');
  });
});
