import { describe, expect, it } from "vitest";
import {
  broadcastRowsToCsv,
  broadcastRowsToMarkdown,
  parseCsvLine,
  parseFanoutInput,
  renderFanoutPrompt,
} from "./fanout-parser";

describe("fanout-parser", () => {
  it("parses quoted CSV fields with commas and escaped quotes", () => {
    expect(parseCsvLine('https://example.com,"Acme, ""Inc.""",US')).toEqual([
      "https://example.com",
      'Acme, "Inc."',
      "US",
    ]);
  });

  it("parses CSV with headers and renders template variables", () => {
    const parsed = parseFanoutInput(
      "url,company\nhttps://a.test,Alpha Corp\nhttps://b.test,Beta Labs",
      true,
    );
    expect(parsed.isCsv).toBe(true);
    expect(parsed.headers).toEqual(["url", "company"]);
    expect(parsed.rows).toHaveLength(2);

    const rendered = renderFanoutPrompt(
      "Check {{url}} for {{company}} (col1={{col1}}, bot={{bot.name}}, #{{index}})",
      parsed.rows[0]!,
      "Scout-1",
      0,
    );
    expect(rendered).toBe(
      "Check https://a.test for Alpha Corp (col1=https://a.test, bot=Scout-1, #1)",
    );
  });

  it("parses plain line-per-bot input and formats Markdown + CSV exports", () => {
    const parsed = parseFanoutInput("https://one.test\nhttps://two.test", true);
    expect(parsed.isCsv).toBe(false);
    expect(parsed.rows).toHaveLength(2);
    expect(renderFanoutPrompt("Audit {{row}}", parsed.rows[1]!, "Bot-2", 1)).toBe(
      "Audit https://two.test",
    );

    const rows = [
      {
        botId: "b1",
        botName: "Bot-1",
        spaceId: "s1",
        prompt: "Audit https://one.test",
        status: "done" as const,
        reply: "Looks | good\nline2",
      },
    ];
    expect(broadcastRowsToMarkdown(rows)).toContain("Looks \\| good line2");
    expect(broadcastRowsToCsv(rows)).toContain('"Bot","Status","Prompt","Latest Reply"');
  });

  it("ignores prototype keys, requires comma on header row, and neutralizes CSV formulas", () => {
    const parsed = parseFanoutInput("Title without comma\nfoo,bar", true);
    expect(parsed.headers).toEqual([]);
    expect(parsed.rows).toHaveLength(2);
    expect(renderFanoutPrompt("{{toString}}|{{constructor}}", parsed.rows[0]!, "Bot", 0)).toBe("|");

    const csv = broadcastRowsToCsv([
      {
        botId: "b1",
        botName: "=SUM(1,2)",
        spaceId: "s1",
        prompt: "+cmd",
        status: "done",
        reply: "@evil",
      },
    ]);
    expect(csv).toContain(`"'=SUM(1,2)"`);
    expect(csv).toContain(`"'+cmd"`);
    expect(csv).toContain(`"'@evil"`);
  });
});
