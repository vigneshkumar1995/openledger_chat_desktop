/**
 * What a timeline step may show (F26), pure.
 * ------------------------------------------------------------------
 * Each step expands to what it found: a search lists every result
 * (title, domain), a page read shows the page's title and URL, a
 * calculation shows the expression and its result. Never shown: raw
 * reasoning (<think> blocks), model prices, quota/credit state, or
 * internal tool names (`web_search` → "Searching the web").
 */

import { guardText } from "./display-guard";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";

const SEARCH_TOOLS = new Set(["web_search", "search_web", "news_search", "search_news", "deep_research", "image_search", "search_files"]);
const READ_TOOLS = new Set(["read_url", "fetch_url", "read_page", "open_url", "video_transcript", "read_file"]);
const CALC_TOOLS = new Set(["calculate", "calculator"]);

/** Friendly names for tools whose event carried no label (never the raw id). */
const TOOL_LABELS = {
  web_search: msg("agents:lib.stepDetails.tool.webSearch", "Searching the web"),
  news_search: msg("agents:lib.stepDetails.tool.newsSearch", "Searching the news"),
  search_news: msg("agents:lib.stepDetails.tool.searchNews", "Searching the news"),
  deep_research: msg("agents:lib.stepDetails.tool.deepResearch", "Researching in depth"),
  read_url: msg("agents:lib.stepDetails.tool.readUrl", "Reading a page"),
  fetch_url: msg("agents:lib.stepDetails.tool.fetchUrl", "Reading a page"),
  read_page: msg("agents:lib.stepDetails.tool.readPage", "Reading a page"),
  calculate: msg("agents:lib.stepDetails.tool.calculate", "Calculating"),
  generate_image: msg("agents:lib.stepDetails.tool.generateImage", "Creating an image"),
  edit_image: msg("agents:lib.stepDetails.tool.editImage", "Editing an image"),
  look_at_image: msg("agents:lib.stepDetails.tool.lookAtImage", "Looking at an image"),
  propose_video: msg("agents:lib.stepDetails.tool.proposeVideo", "Planning a video"),
  search_files: msg("agents:lib.stepDetails.tool.searchFiles", "Searching your files"),
  read_file: msg("agents:lib.stepDetails.tool.readFile", "Reading a file"),
  video_transcript: msg("agents:lib.stepDetails.tool.videoTranscript", "Reading the video's captions"),
  market_data: msg("agents:lib.stepDetails.tool.marketData", "Checking market data"),
  remember: msg("agents:lib.stepDetails.tool.remember", "Saving to memory"),
  // Phase 4 (plan §3.3)
  create_document: msg("agents:lib.stepDetails.tool.createDocument", "Writing a document"),
  create_slides: msg("agents:lib.stepDetails.tool.createSlides", "Making slides"),
  create_spreadsheet: msg("agents:lib.stepDetails.tool.createSpreadsheet", "Making the spreadsheet"),
  get_document: msg("agents:lib.stepDetails.tool.getDocument", "Opening the document"),
  photo_edit: msg("agents:lib.stepDetails.tool.photoEdit", "Editing the photo"),
  make_quiz: msg("agents:lib.stepDetails.tool.makeQuiz", "Writing a quiz"),
  make_itinerary: msg("agents:lib.stepDetails.tool.makeItinerary", "Planning the trip"),
  make_post: msg("agents:lib.stepDetails.tool.makePost", "Writing the posts"),
  // Connectors phase 2 (the server sends plain labels; these are the fallback)
  hyperliquid_prices: msg("agents:lib.stepDetails.tool.hyperliquidPrices", "Checking Hyperliquid prices"),
  hyperliquid_account: msg("agents:lib.stepDetails.tool.hyperliquidAccount", "Checking your Hyperliquid account"),
  hyperliquid_fills: msg("agents:lib.stepDetails.tool.hyperliquidFills", "Checking your recent trades"),
  chain_balances: msg("agents:lib.stepDetails.tool.chainBalances", "Checking your wallet balances"),
  chain_transactions: msg("agents:lib.stepDetails.tool.chainTransactions", "Checking your wallet history"),
};

const looksInternal = (s) => /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(String(s || "").trim());

export function stepLabel(item) {
  const raw = String(item?.label || "").trim();
  const appTool = typeof item?.tool === "string" && item.tool.startsWith("mcp__");
  const known = TOOL_LABELS[item?.tool];
  const fallback = known
    ? tx(known.key, known.defaultValue)
    : appTool
      ? tx("agents:lib.stepDetails.appTool", "Using a connected app")
      : tx("agents:lib.stepDetails.working", "Working on it");
  const base = raw && !looksInternal(raw) && raw !== item?.tool && !/^mcp__/.test(raw) ? raw : fallback;
  // The preview is the user's own query/URL ("ETH price"): kept, unless it's an internal id.
  const p = String(item?.preview || "").trim();
  const preview = p && !looksInternal(p) ? p : null;
  return guardText(preview ? tx("agents:lib.stepDetails.withPreview", "{{label}}: {{preview}}", { label: base, preview }) : base);
}

/**
 * Model ids the agent service routes to (agentic-chat/lanes.py, checked
 * 2026-12-04). A safety net only: the image tools' step summary was the model
 * id ("flux-2-pro"); people never see model ids. Ids not listed are still
 * caught by MODEL_FAMILY_RE when they carry a version number.
 */
export const KNOWN_MODEL_IDS = Object.freeze([
  "flux-2-pro", "flux-2-max", "flux-kontext-pro", "nano-banana-pro", "gpt-image-2", "gpt-image-2-edit",
  "gemini-3-pro-image-edit", "grok-imagine-image-2.0", "grok-imagine-image-2.0-edit", "grok-imagine-video",
  "flux-3-klein", "flux-3-klein-edit", "qwen-image-2-1", "qwen-image-2-1-edit", "qwen-image-3", "qwen-image-edit-uncensored", "recraft-v4",
  "seedance-2.5", "wan-3.0", "wan-3.0-uncensored", "wan-2.7-i2v-spicy", "uncensored-wan-2.7", "uncensored-av-gen",
  "lustify-v8", "lustify-v10-krea2", "z-image-pro-uncensored", "lyria-3-pro-preview", "elevenlabs-tts-turbo",
  "minimax-speech-02-hd", "whisper-large-v3", "parakeet-asr", "claude-haiku-4.5", "deepseek-v4.1-flash",
  "deepseek-v4.1-flash-uncensored", "qwen3.8-27b",
]);
const KNOWN_MODELS = new Set(KNOWN_MODEL_IDS);
// A model-id-shaped token: an optional provider path, then a known family and its dash/dot parts.
const MODEL_TOKEN_RE = /(?<![\w.-])(?:[a-z0-9-]+\/)*(?:flux|nano-banana|gpt-image|dall-e|qwen-image|qwen\d|gemini|grok-imagine|grok|seedream|seedance|imagen|recraft|ideogram|kling|veo|sora|runway|wan|hunyuan|hailuo|minimax|luma|pika|stable-diffusion|sdxl|sd\d|lustify|z-image|midjourney|lyria|elevenlabs|whisper|parakeet|claude|gpt|deepseek|llama|mistral|uncensored-wan|uncensored-av)(?:[-.][a-z0-9]+)*(?![\w-])/gi;
const isModelId = (token) => KNOWN_MODELS.has(token.toLowerCase()) || (/\d/.test(token) && /[-.\d]/.test(token.replace(/^[a-z]+/i, "")));

/** Text with model ids taken out ("Made with flux-2-pro" → "Made"); the words around them stay. */
export function withoutModelIds(text) {
  const t = String(text ?? "");
  if (!t) return t;
  let hit = false;
  const out = t.replace(MODEL_TOKEN_RE, (m) => {
    const bare = m.slice(m.lastIndexOf("/") + 1);
    if (!isModelId(bare)) return m;
    hit = true;
    return "";
  });
  if (!hit) return t;
  return out
    .replace(/\s*\b(?:with|using|via|by|on|from)\s*(?=$|[,.;:)·])/gi, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,.;:·-]+|[\s,;:·-]+$/g, "")
    .trim();
}

/** Strip prices, quota/credit state, model ids and internal ids from a short status line; null if nothing safe is left. */
export function safeDetail(text) {
  const t = withoutModelIds(String(text || "").trim());
  if (!t || !/[a-z0-9]/i.test(t)) return null;
  if (/\$\s?\d|\b\d+(\.\d+)?\s?(usd|credits?)\b|\b(quota|credits?|rate[- ]?limit|price|cost|spend|budget|allowance)\b/i.test(t)) return null;
  if (looksInternal(t)) return null;
  return guardText(t);
}

/** Narration minus any <think> blocks (raw reasoning is never shown). */
export function visibleNarration(text) {
  return guardText(String(text || "")
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, "")
    .replace(/<\/?(reasoning|thinking)>[\s\S]*?(<\/(reasoning|thinking)>|$)/gi, "")
    .trim());
}

function domainOf(url) {
  try {
    const u = new URL(url);
    // Only web links: a javascript: or data: URL with a "host" is never a source.
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * {kind:"results"|"page"|"calculation", toggle, …} for a tool step, or
 * null when it has nothing to expand.
 */
export function stepDetails(item) {
  if (!item || item.kind !== "tool") return null;
  const sources = (item.sources || []).filter((s) => s?.url && domainOf(s.url));
  if (CALC_TOOLS.has(item.tool)) {
    const expression = String(item.preview || "").trim();
    if (!expression) return null;
    const result = item.status === "done" ? String(item.summary || "").trim() : "";
    return { kind: "calculation", toggle: tx("agents:lib.stepDetails.showWorking", "Show working"), expression, result };
  }
  if (READ_TOOLS.has(item.tool) && item.tool !== "read_file") {
    const url = sources[0]?.url || (/^https?:\/\//.test(item.preview || "") ? item.preview : null);
    if (!url) return null;
    return { kind: "page", toggle: tx("agents:lib.stepDetails.showPage", "Show page"), url, title: sources[0]?.title || domainOf(url) };
  }
  if (sources.length && (SEARCH_TOOLS.has(item.tool) || sources.length > 1)) {
    const seen = new Set();
    const items = sources
      .filter((s) => (seen.has(s.url) ? false : seen.add(s.url)))
      .map((s) => ({ url: s.url, domain: domainOf(s.url), title: String(s.title || "").trim() || domainOf(s.url) }));
    return { kind: "results", toggle: tx("agents:lib.stepDetails.results", { count: items.length, defaultValue_one: "{{count}} result", defaultValue_other: "{{count}} results" }), items };
  }
  return null;
}
