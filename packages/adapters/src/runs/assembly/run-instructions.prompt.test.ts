import { describe, expect, it } from "vitest";
import {
  connectedPluginsInstruction,
  persistenceInstruction,
  taughtSkillsInstruction,
  toolBatchingInstruction,
} from "./run-instructions.prompt.js";

describe("connectedPluginsInstruction", () => {
  it("names each connected plugin and points at its own tools", () => {
    expect(
      connectedPluginsInstruction([
        { displayName: "Mail", connectorId: "apps", provider: "mail" },
        { displayName: "Code", connectorId: "apps", provider: "code" },
      ]),
    ).toBe(
      "Connected plugins: Mail (apps:mail), Code (apps:code). Find and run their actions with each plugin's own tools; a connector search only covers the sources it lists. Prefer those plugin tools over the computer browser or web search when reading app data (repos, releases, mail, calendar, and similar).",
    );
  });

  it("says so when nothing is connected", () => {
    expect(connectedPluginsInstruction([])).toBe("No plugins are connected yet.");
  });
});

describe("taughtSkillsInstruction", () => {
  it("lists each taught skill with when to use it", () => {
    expect(
      taughtSkillsInstruction([
        { name: "File expenses", whenToUse: "When a receipt arrives" },
        { name: "Book travel", whenToUse: "Book a trip" },
      ]),
    ).toBe(
      "Saved taught skills:\n- File expenses: When a receipt arrives\n- Book travel: Book a trip\nWhen the user asks to run a taught skill by name, follow that skill's playbook exactly. The full playbook is included in the user task when they invoke it.",
    );
  });

  it("adds nothing when no skill was taught", () => {
    expect(taughtSkillsInstruction([])).toBeUndefined();
  });
});

describe("persistenceInstruction", () => {
  it("names ask_user and the alternatives only when the run offers them", () => {
    const all = persistenceInstruction();
    expect(all).toContain("(ask with ask_user)");
    expect(all).toContain("a web search, the shell, the browser, and another source or tool");
    const none = persistenceInstruction(
      new Set(["ask_user", "web_search", "shell", "browser_navigate"]),
    );
    expect(none).not.toContain("ask_user");
    expect(none).toContain("such as another source or tool,");
  });
});

describe("toolBatchingInstruction", () => {
  it("names only the batching tools offered, and is left out without any", () => {
    expect(toolBatchingInstruction(new Set(["browser_act", "computer_act"]))).toContain(
      "several commands, or a loop, in one shell command.",
    );
    expect(
      toolBatchingInstruction(new Set(["browser_act", "computer_act", "shell"])),
    ).toBeUndefined();
  });
});
