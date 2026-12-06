import { describe, expect, it } from "vitest";
import {
  computerSudoHostConfig,
  computerSudoMatches,
  resolveComputerSudo,
  SUDO_CAPABILITIES,
} from "./computer-sudo.js";

describe("computer-sudo", () => {
  it("parses RAKAZO_COMPUTER_SUDO safely and defaults to false", () => {
    expect(resolveComputerSudo(undefined)).toBe(false);
    expect(resolveComputerSudo("")).toBe(false);
    expect(resolveComputerSudo("false")).toBe(false);
    expect(resolveComputerSudo("0")).toBe(false);
    expect(resolveComputerSudo("no")).toBe(false);
    expect(resolveComputerSudo("off")).toBe(false);
    expect(resolveComputerSudo("true")).toBe(true);
    expect(resolveComputerSudo("1")).toBe(true);
    expect(resolveComputerSudo("YES")).toBe(true);
  });

  it("checks the full capability set and no-new-privileges when matching containers", () => {
    const enabled = computerSudoHostConfig(true);
    const disabled = computerSudoHostConfig(false);
    expect(enabled.SecurityOpt).toEqual(["no-new-privileges:false"]);
    expect(computerSudoMatches(enabled, true)).toBe(true);
    expect(computerSudoMatches(disabled, false)).toBe(true);
    expect(computerSudoMatches(enabled, false)).toBe(false);
    expect(computerSudoMatches(disabled, true)).toBe(false);
    // Partial capabilities must not pass as matching when sudo is enabled.
    expect(
      computerSudoMatches({ CapAdd: ["SETUID"], SecurityOpt: ["no-new-privileges:false"] }, true),
    ).toBe(false);
    // Containers created without no-new-privileges:false must recreate when daemon enforces it.
    expect(computerSudoMatches({ CapAdd: [...SUDO_CAPABILITIES], SecurityOpt: [] }, true)).toBe(
      false,
    );
    // Extra capabilities must not pass as matching when sudo is disabled.
    expect(
      computerSudoMatches({ CapAdd: ["SETUID"], SecurityOpt: ["no-new-privileges:true"] }, false),
    ).toBe(false);
    // CAP_ prefixes from Docker inspect output still match.
    expect(
      computerSudoMatches(
        {
          CapAdd: SUDO_CAPABILITIES.map((c) => `CAP_${c}`),
          SecurityOpt: ["no-new-privileges:false"],
        },
        true,
      ),
    ).toBe(true);
  });
});
