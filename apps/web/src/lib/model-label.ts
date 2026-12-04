// Local addition (BondBot, 2026-11-21): short, readable model names and the colour each maker gets.
const WORDS: Record<string, string> = {
  gpt: "GPT",
  deepseek: "DeepSeek",
  xai: "xAI",
  glm: "GLM",
  grok: "Grok",
  claude: "Claude",
  gemini: "Gemini",
  gemma: "Gemma",
  llama: "Llama",
  qwen: "Qwen",
  kimi: "Kimi",
  mistral: "Mistral",
  opus: "Opus",
  sonnet: "Sonnet",
  haiku: "Haiku",
  flash: "Flash",
  pro: "Pro",
  mini: "Mini",
  turbo: "Turbo",
  uncensored: "Unc.",
};

/** "claude-sonnet-5-5" -> "Claude Sonnet 5.5"; "deepseek-v4-1-flash-uncensored" -> "DeepSeek 4.1 Flash Unc.". */
export function shortModelLabel(modelId: string): string {
  let id = (modelId.split("/").pop() ?? modelId).trim();
  id = id.replace(/(^|-)\d{8}(?=$|-)/g, ""); // a date suffix such as -20250929
  id = id.replace(/(^|-)(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?=$|-)/g, ""); // a MMDD date suffix such as -1017
  id = id.replace(/(^|-)v(\d+)-(\d+)(?=$|-)/gi, "$1$2.$3"); // v4-1 -> 4.1
  id = id.replace(/(^|-)(\d+)-(\d+)(?=$|-)/g, "$1$2.$3"); // 5-5 -> 5.5
  const tokens = id.split(/[-_:\s]+/).filter(Boolean);
  if (tokens.length === 0) return modelId;
  // DeepSeek's "flash" is its everyday tier; the version and variant are what tell them apart.
  const kept =
    tokens[0]?.toLowerCase() === "deepseek"
      ? tokens.filter((token) => token.toLowerCase() !== "flash")
      : tokens;
  return kept
    .map((token) => WORDS[token.toLowerCase()] ?? token.charAt(0).toUpperCase() + token.slice(1))
    .join(" ");
}

/** Each model maker's colour, for the switch note and effect; Grok follows the text colour. */
export const MODEL_BRAND_COLORS: Record<string, string> = {
  xai: "currentColor",
  deepseek: "#4d6bfe",
  anthropic: "#D97757",
};
