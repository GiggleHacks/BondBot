export type ParsedFanoutTable = {
  headers: string[];
  rows: Array<{ raw: string; cols: string[]; byHeader: Record<string, string> }>;
  isCsv: boolean;
};

/** Parses a single CSV line handling double-quoted fields and escaped quotes. */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

/**
 * Parses pasted task lines or CSV with headers.
 * When `hasHeaderRow` is true and lines contain commas, the first non-empty line defines column names.
 */
export function parseFanoutInput(input: string, hasHeaderRow: boolean): ParsedFanoutTable {
  const lines = input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return { headers: [], rows: [], isCsv: false };

  const hasComma = lines.some((line) => line.includes(","));
  const isCsv = hasComma;
  let headers: string[] = [];
  let dataLines = lines;

  if (isCsv && hasHeaderRow && lines.length >= 2 && lines[0]!.includes(",")) {
    headers = parseCsvLine(lines[0]!).map((header, idx) => header || `col${idx + 1}`);
    dataLines = lines.slice(1);
  }

  const rows = dataLines.map((raw) => {
    const cols = isCsv ? parseCsvLine(raw) : [raw];
    const byHeader: Record<string, string> = Object.create(null) as Record<string, string>;
    for (let i = 0; i < cols.length; i += 1) {
      const value = cols[i] ?? "";
      byHeader[`col${i + 1}`] = value;
      const header = headers[i];
      if (header) {
        byHeader[header] = value;
        byHeader[header.toLowerCase()] = value;
      }
    }
    return { raw, cols, byHeader };
  });

  return { headers, rows, isCsv };
}

/** Renders a fan-out prompt template with {{row}}, {{col1}}, {{headerName}}, {{bot.name}}, {{index}}. */
export function renderFanoutPrompt(
  template: string,
  row: { raw: string; cols: string[]; byHeader: Record<string, string> },
  botName: string,
  index: number,
): string {
  const base = template.trim() || "{{row}}";
  return base.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, rawKey: string) => {
    const key = rawKey.trim();
    if (key === "row") return row.raw;
    if (key === "bot.name") return botName;
    if (key === "index") return String(index + 1);
    if (Object.hasOwn(row.byHeader, key)) return row.byHeader[key] ?? "";
    const lower = key.toLowerCase();
    if (Object.hasOwn(row.byHeader, lower)) return row.byHeader[lower] ?? "";
    return "";
  });
}

export type BroadcastMatrixRow = {
  botId: string;
  botName: string;
  spaceId: string;
  prompt: string;
  status: "queued" | "working" | "done" | "error";
  reply: string;
  error?: string;
  dispatchedSeq?: number;
  runId?: string;
};

export function broadcastRowsToMarkdown(rows: readonly BroadcastMatrixRow[]): string {
  const escapeCell = (value: string) => value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
  const header = "| Bot | Status | Prompt | Latest Reply |";
  const sep = "| --- | --- | --- | --- |";
  const body = rows.map(
    (row) =>
      `| ${escapeCell(row.botName)} | ${row.status} | ${escapeCell(row.prompt)} | ${escapeCell(row.error || row.reply || "-")} |`,
  );
  return [header, sep, ...body].join("\n");
}

export function broadcastRowsToCsv(rows: readonly BroadcastMatrixRow[]): string {
  const escapeCsv = (value: string) => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const lines = [
    ["Bot", "Status", "Prompt", "Latest Reply"].map(escapeCsv).join(","),
    ...rows.map((row) =>
      [row.botName, row.status, row.prompt, row.error || row.reply || ""].map(escapeCsv).join(","),
    ),
  ];
  return lines.join("\n");
}
