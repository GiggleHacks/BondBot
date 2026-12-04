// Local addition (BondBot, 2026-11-20): shows which model vendor a bot is using in the sidebar roster.
// Icons are the MIT-licensed @lobehub/icons-static-svg marks, served from /model-icons/.

import { MODEL_BRAND_COLORS } from "../lib/model-label";

type Brand = { label: string; file: string; mono: boolean; color?: string };

const BRANDS: Record<string, Brand> = {
  xai: { label: "xAI Grok", file: "xai.svg", mono: true },
  // biome-ignore lint/plugin: the vendor's own brand colour.
  anthropic: { label: "Anthropic Claude", file: "anthropic.svg", mono: true, color: "#D97757" },
  deepseek: { label: "DeepSeek", file: "deepseek-color.svg", mono: false },
  openai: { label: "OpenAI", file: "openai.svg", mono: true },
  google: { label: "Google Gemini", file: "gemini-color.svg", mono: false },
  meta: { label: "Meta Llama", file: "meta-color.svg", mono: false },
  mistral: { label: "Mistral", file: "mistral-color.svg", mono: false },
  qwen: { label: "Qwen", file: "qwen-color.svg", mono: false },
  moonshot: { label: "Moonshot Kimi", file: "moonshot.svg", mono: true },
  zhipu: { label: "Zhipu GLM", file: "zhipu-color.svg", mono: false },
};

/** The model maker's colour, or null when it has none. */
export function modelBrandColor(
  modelProvider: string | null | undefined,
  modelId: string | null | undefined,
): string | null {
  const key = modelBrandKey(modelProvider, modelId);
  return key ? (MODEL_BRAND_COLORS[key] ?? null) : null;
}

/** The vendor behind a model. The model id wins: an openai-compatible endpoint can serve any vendor. */
export function modelBrandKey(
  modelProvider: string | null | undefined,
  modelId: string | null | undefined,
): string | null {
  const id = (modelId ?? "").toLowerCase();
  const provider = (modelProvider ?? "").toLowerCase();
  if (/grok|x-ai/.test(id)) return "xai";
  if (/claude|anthropic/.test(id)) return "anthropic";
  if (/deepseek/.test(id)) return "deepseek";
  if (/gemini|gemma/.test(id)) return "google";
  if (/llama/.test(id)) return "meta";
  if (/mistral|mixtral|codestral/.test(id)) return "mistral";
  if (/qwen/.test(id)) return "qwen";
  if (/kimi|moonshot/.test(id)) return "moonshot";
  if (/glm|zhipu/.test(id)) return "zhipu";
  if (/(^|[/:-])(gpt|chatgpt|codex|o\d)|openai\//.test(id)) return "openai";
  if (provider === "xai") return "xai";
  if (provider === "anthropic") return "anthropic";
  if (provider === "openai") return "openai";
  if (provider === "google") return "google";
  return null;
}

/** The icon file and tint for a vendor key from modelBrandKey, if there is one. */
export function modelBrandInfo(key: string | null): Brand | null {
  return key ? (BRANDS[key] ?? null) : null;
}

export function ModelBrandIcon({
  modelProvider,
  modelId,
  className = "size-3.5",
}: {
  modelProvider: string | null | undefined;
  modelId: string | null | undefined;
  className?: string;
}) {
  const key = modelBrandKey(modelProvider, modelId);
  if (!key) return null;
  const brand = BRANDS[key];
  if (!brand) return null;
  const url = `/model-icons/${brand.file}`;
  const title = modelId ? `${brand.label}\n${modelId}` : brand.label;
  if (brand.mono) {
    return (
      <span
        role="img"
        aria-label={title}
        title={title}
        data-roster-model={key}
        className={`inline-block ${className} shrink-0 bg-current text-foreground/80`}
        style={{
          ...(brand.color ? { color: brand.color } : {}),
          WebkitMaskImage: `url(${url})`,
          maskImage: `url(${url})`,
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      />
    );
  }
  return (
    <img
      src={url}
      alt={title}
      title={title}
      data-roster-model={key}
      draggable={false}
      className={`inline-block ${className} shrink-0`}
    />
  );
}
