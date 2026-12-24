/**
 * Client-safe model list display helpers: the brand icon path from
 * `/public/Models` assets.
 *
 * Visibility pills are NOT derived here any more — the gateway publishes
 * a `visibility` field per model and the picker renders those values
 * directly (see ModelTags in components/chat/model-selector.jsx). The
 * name-matching rules this file used to carry guessed at privacy from a
 * model's name, which the API now answers properly.
 *
 * Sample Ethos pack: Chatgpt, Gemini, Google, Grok, Midjourney, Mistral,
 * Perplexcity (+ Chatgpt-1 = Claude mark). Extra brand assets: deepseek,
 * nvidia, z-ai, Qwen.
 */

const ICON = {
  claude: "/Models/Claude_AI_symbol.svg",
  chatgpt: "/Models/Chatgpt.svg",
  gemini: "/Models/Gemini.svg",
  google: "/Models/Google.svg",
  grok: "/Models/Grok.svg",
  midjourney: "/Models/Midjourney.svg",
  mistral: "/Models/Mistral.svg",
  perplexity: "/Models/Perplexcity.svg",
  deepseek: "/Models/deepseek-color.svg",
  nvidia: "/Models/nvidia-color.svg",
  zai: "/Models/z-ai.png",
  qwen: "/Models/Qwen_logo.svg",
  kimi: "/Models/kimi-color.svg",
  metaai: "/Models/Meta_AI.svg",
  /**
   * Vendor marks from @lobehub/icons-static-svg (MIT), an icon set for AI
   * model brands. All monochrome and drawn with `currentColor`, which in
   * an <img> resolves to black — so they are NOT in COLOR_ICONS below and
   * pick up `dark:invert` for the dark theme.
   *
   * ⚠️ Sakana AI (fugu-ultra) is deliberately absent: the set carries no
   * mark for it under any name, and wiring a path that can only 404 costs
   * a request per render to end up at the same fallback. It uses the
   * generic kind icon until someone supplies a file — add it here and to
   * ICON_RULES together.
   */
  blackForest: "/Models/black-forest-labs.svg",
  bytedance: "/Models/bytedance.svg",
  minimax: "/Models/minimax.svg",
  kuaishou: "/Models/kuaishou.svg",
  amazon: "/Models/amazon.svg",
  inclusionai: "/Models/inclusionai.svg",
  tencent: "/Models/tencent.svg",
  stepfun: "/Models/stepfun.svg",
  xiaomi: "/Models/xiaomi.svg",
  runway: "/Models/runway.svg",
};

/** Paths that already have brand color — do not apply dark:invert. */
const COLOR_ICONS = new Set([
  ICON.claude,
  ICON.deepseek,
  ICON.nvidia,
  ICON.zai,
  ICON.qwen,
  ICON.kimi,
]);

/**
 * Keyword -> brand key, matched against PUBLIC names only. First match
 * wins.
 *
 * ⚠️ NEVER THE GATEWAY'S ROUTING STRING. `litellm_params.model` names the
 * vendor that serves a model, which users must not see, and the gateway
 * is withdrawing it from non-admin keys anyway. A model whose public name
 * names no brand (veo, nano-banana) gets a rule here instead.
 */
const BRAND_RULES = [
  { re: /claude|anthropic/i, brand: "claude" },
  { re: /\bllama\b|\bmeta\s*ai\b|\bmuse\b/i, brand: "metaai" },
  { re: /qwen|tongyi/i, brand: "qwen" },
  { re: /deepseek/i, brand: "deepseek" },
  { re: /nemotron|nvidia|parakeet/i, brand: "nvidia" },
  { re: /\bglm\b|chatglm|z-?ai|zhipu/i, brand: "zai" },
  { re: /kimi|moonshot/i, brand: "kimi" },
  { re: /gpt|chatgpt|openai|\bo1\b|\bo3\b|\bo4\b|\bsora\b|whisper|text-embedding/i, brand: "chatgpt" },
  { re: /gemini/i, brand: "gemini" },
  { re: /google|gemma|\bveo\b|nano-?banana|\blyria\b|\bimagen\b/i, brand: "google" },
  { re: /grok|xai/i, brand: "grok" },
  { re: /midjourney|\bmj\b/i, brand: "midjourney" },
  { re: /mistral|mixtral|codestral/i, brand: "mistral" },
  { re: /perplexity|sonar/i, brand: "perplexity" },
  { re: /black[-\s]?forest|\bflux\b/i, brand: "blackForest" },
  { re: /bytedance|seedance|seedream|\bseed-\d/i, brand: "bytedance" },
  { re: /minimax|hailuo/i, brand: "minimax" },
  { re: /kwaivgi|kwaipilot|\bkling\b|kat-coder/i, brand: "kuaishou" },
  { re: /\bamazon\b|\bnova-(premier|pro)\b/i, brand: "amazon" },
  { re: /inclusionai|\bling-\d/i, brand: "inclusionai" },
  { re: /\btencent\b|\bhy\d\b/i, brand: "tencent" },
  { re: /stepfun|\bstep-\d/i, brand: "stepfun" },
  { re: /xiaomi|\bmimo\b/i, brand: "xiaomi" },
  { re: /runwayml|\brunway\b|\baleph\b/i, brand: "runway" },
  /**
   * Alibaba's video and image brands (Wan, HappyHorse, HappyWan, Z-Image) have no
   * mark of their own here, so they borrow Qwen's — same company, and a
   * deliberate choice rather than an oversight. Last, so a genuine Qwen
   * model still matches its own rule above.
   */
  { re: /\balibaba\b|\bwan-\d|happyhorse|happywan|\bz-image\b/i, brand: "qwen" },
];

/** The brand key a piece of public text names, or null. */
export function brandOf(text) {
  if (typeof text !== "string" || !text) return null;
  return BRAND_RULES.find((rule) => rule.re.test(text))?.brand ?? null;
}

/**
 * The brand key for a gateway model, computed on the server from its
 * public name and an optional `model_info.brand`, so the browser never
 * needs the routing string to pick an icon.
 */
export function modelBrand({ id, brandHint } = {}) {
  return brandOf(brandHint) ?? brandOf(id);
}

const iconFor = (brand) =>
  typeof brand === "string" && Object.hasOwn(ICON, brand) ? ICON[brand] : null;

/**
 * Resolve a brand icon path for a catalog model, or null for letter/kind fallback.
 * @param {{ brand?: string|null, id?: string, label?: string, providerModel?: string, name?: string }} model
 * @returns {string | null}
 */
export function resolveModelIconSrc(model) {
  const named = [model?.id, model?.label, model?.providerModel, model?.name]
    .filter(Boolean)
    .join(" ");
  return iconFor(model?.brand) ?? iconFor(brandOf(named));
}

/**
 * The provider a model belongs to, for the picker's provider row: the SAME
 * brand key its icon is drawn from (the catalogue's `brand`, else the
 * brand its public name names), so a row and the pill that filters it can
 * never disagree. Null when no brand is known.
 */
export function modelProviderKey(model) {
  if (typeof model?.brand === "string" && Object.hasOwn(BRAND_NAMES, model.brand)) return model.brand;
  const named = [model?.id, model?.label, model?.providerModel, model?.name].filter(Boolean).join(" ");
  return brandOf(named);
}

/**
 * What the provider row calls each brand key. Brand names, so they are not
 * translated. ⚠️ `qwen` also covers Alibaba's Wan / HappyHorse / Z-Image,
 * which borrow its mark (see BRAND_RULES) — the pill follows the icon.
 */
export const BRAND_NAMES = {
  chatgpt: "OpenAI",
  claude: "Claude",
  gemini: "Gemini",
  kimi: "Kimi",
  google: "Google",
  grok: "Grok",
  midjourney: "Midjourney",
  mistral: "Mistral",
  perplexity: "Perplexity",
  deepseek: "DeepSeek",
  nvidia: "NVIDIA",
  zai: "Z.ai",
  qwen: "Qwen",
  metaai: "Meta",
  blackForest: "Black Forest Labs",
  bytedance: "ByteDance",
  minimax: "MiniMax",
  kuaishou: "Kuaishou",
  amazon: "Amazon",
  inclusionai: "inclusionAI",
  tencent: "Tencent",
  stepfun: "StepFun",
  xiaomi: "Xiaomi",
  runway: "Runway",
};

/** A brand key's icon path, or null. */
export const brandIconSrc = (brand) => iconFor(brand);

/** True when the icon is already colored (skip dark:invert). */
export function isColorModelIcon(src) {
  return typeof src === "string" && COLOR_ICONS.has(src);
}
