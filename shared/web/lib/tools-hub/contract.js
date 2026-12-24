/**
 * AI Tools hub contract: catalog entry schema, engine configs, run-stream
 * events and the gateway model groups the tools route to.
 * Shared by the catalog JSON (lib/tools-hub/catalog/*.json), the server
 * (app/api/tools/**, lib/tools-hub/server/**) and the browser
 * (components/tools-hub/**, lib/tools-hub/client/**).
 * Client + server safe: no secrets, no Node APIs.
 */

import { z } from "zod";

export const TOOLS_HUB_PATH = "/ai-tools";
export const toolPath = (slug) => `${TOOLS_HUB_PATH}/${slug}`;
/** The Uncensored AI landing page (app/uncensored-ai). It was /ai-tools/uncensored-ai
    until 2026-12-14; next.config.mjs redirects the old address here. */
export const UNCENSORED_HUB_PATH = "/uncensored-ai";

export const FAMILIES = Object.freeze([
  { id: "writing", name: "Write", blurb: "Drafts, rewrites, stories and emails", tone: "#5848B8", tint: "#EBE8F8", rgb: "88,72,184", icon: "PenLine", searchExamples: ["essay", "email"] },
  { id: "image", name: "Create images", blurb: "Pictures, logos, art and designs", tone: "#A5430F", tint: "#FCEBDF", rgb: "165,67,15", icon: "Sparkles", searchExamples: ["logo", "anime"] },
  { id: "photo", name: "Edit photos", blurb: "Remove, fix, upscale and restyle", tone: "#B4235A", tint: "#FBE7EF", rgb: "180,35,90", icon: "Wand2", searchExamples: ["upscale", "background"] },
  { id: "video", name: "Video", blurb: "Clips from text or a photo", tone: "#9A3412", tint: "#FBEADF", rgb: "154,52,18", icon: "Clapperboard", searchExamples: ["animate", "clip"] },
  { id: "audio", name: "Audio", blurb: "Voices, podcasts, music and notes", tone: "#0F766E", tint: "#E0F2EF", rgb: "15,118,110", icon: "AudioLines", searchExamples: ["podcast", "voice"] },
  { id: "study", name: "Study", blurb: "Answers, solvers and PDFs", tone: "#2C6A45", tint: "#E4F0E7", rgb: "44,106,69", icon: "GraduationCap", searchExamples: ["homework", "PDF"] },
  { id: "business", name: "Business", blurb: "Slides, plans, charts and code", tone: "#245F88", tint: "#E3EEF6", rgb: "36,95,136", icon: "BriefcaseBusiness", searchExamples: ["slides", "pitch deck"] },
  { id: "life", name: "Everyday life", blurb: "Plans, trips and routines", tone: "#7C5B12", tint: "#F6EFDC", rgb: "124,91,18", icon: "Sun", searchExamples: ["workout", "travel"] },
  { id: "fun", name: "Fun and characters", blurb: "Names, roleplay and fortunes", tone: "#6D28D9", tint: "#EFE7FD", rgb: "109,40,217", icon: "PartyPopper", searchExamples: ["fortune", "name"] },
  { id: "uncensored", name: "Uncensored AI", blurb: "Creative tools with fewer refusals", tone: "#7C3AED", tint: "#F1EAFE", rgb: "124,58,237", icon: "VenetianMask", searchExamples: ["story", "chat"] },
]);
export const FAMILY_IDS = Object.freeze(FAMILIES.map((f) => f.id));

export const ENGINES = Object.freeze([
  "text", "solve", "web", "image-gen", "image-edit", "image-op", "video",
  "tts", "podcast", "music", "audio-in", "doc", "render", "agent", "handoff", "link",
]);

/**
 * `agent` tools run an Agentic Chat run inline on the tool page:
 *   POST /api/agentic/v2/runs with {query, mode: "synced", preset: config.preset, tool: slug, attachments?, file_ids?}
 *   (the route ignores the client's preset/mode for tool runs and uses the catalog preset, synced)
 *   -> 202 {run_id, events_url, thread_id}; the page streams the events and shows
 *   steps, answer and file assets, plus "Continue in chat" -> /agentic-chat/<thread id>.
 * The runs route applies the tools rule (signed in with credits; a Pro preset or model pin
 * needs Pro) whenever `tool` is present.
 */

/** Ladder keys. The server maps each to an ordered list of gateway model groups (lib/tools-hub/server/ladders.js). */
export const LADDERS = Object.freeze([
  "text.fast", "text.strong", "text.uncensored", "solve", "web", "web.deep",
  "image.standard", "image.generator", "image.text", "image.uncensored", "image.edit",
  "op.remove_background", "op.upscale", "op.restore", "op.erase", "op.outpaint", "op.try_on",
  "video.t2v", "video.i2v", "video.upscale",
  "tts", "podcast", "music", "stt", "doc",
]);

/** Gateway model groups added for the tools (proxyllm config). Ladders may also use existing groups. */
export const TOOL_GATEWAY_GROUPS = Object.freeze({
  imageStandard: "tool-image-standard",
  imageEdit: "tool-image-edit",
  removeBackground: "background-remover",
  upscale: "image-upscaler",
  restore: "image-restore",
  erase: "image-eraser",
  outpaint: "image-outpaint",
  tryOn: "virtual-try-on",
  videoUpscale: "video-upscaler",
  podcastTts: "podcast-tts",
  sttTimestamps: "stt-timestamps",
});

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);
const fieldId = z.string().regex(/^[a-z][a-z0-9_]*$/).max(40);
const nonEmpty = (max) => z.string().trim().min(1).max(max);
/** `image`: the option's picture when its field shows as tiles (a public path, e.g. /tools-hub/sections/<slug>/scenes/tree.webp). */
const option = z.object({ value: nonEmpty(60), label: nonEmpty(60), prompt: z.string().max(600).optional(), image: z.string().regex(/^\/tools-hub\/[a-z0-9/_.-]+\.webp$/).optional() });

const fieldBase = { id: fieldId, label: nonEmpty(80), required: z.boolean().default(false), help: z.string().max(200).optional() };

export const InputFieldSchema = z.discriminatedUnion("type", [
  z.object({ ...fieldBase, type: z.literal("text"), placeholder: z.string().max(160).optional(), max_length: z.number().int().min(1).max(500).default(200), default: z.string().max(500).optional() }),
  z.object({ ...fieldBase, type: z.literal("textarea"), placeholder: z.string().max(240).optional(), max_length: z.number().int().min(1).max(50000).default(8000), default: z.string().max(2000).optional() }),
  /* display "tiles": a grid of picture cards (every option needs an image) instead of a dropdown; the value and prompt work the same. */
  z.object({ ...fieldBase, type: z.literal("select"), options: z.array(option).min(2).max(40), default: z.string().max(60).optional(), display: z.enum(["dropdown", "tiles"]).optional() }),
  z.object({ ...fieldBase, type: z.literal("segmented"), options: z.array(option).min(2).max(8), default: z.string().max(60).optional() }),
  z.object({ ...fieldBase, type: z.literal("toggle"), default: z.boolean().default(false) }),
  z.object({ ...fieldBase, type: z.literal("number"), min: z.number(), max: z.number(), step: z.number().positive().default(1), default: z.number().optional() }),
  z.object({ ...fieldBase, type: z.literal("url"), placeholder: z.string().max(160).optional() }),
  z.object({ ...fieldBase, type: z.literal("image"), max_mb: z.number().positive().max(25).default(10), count: z.number().int().min(1).max(3).default(1), preview: z.enum(["inline"]).optional() }),
  z.object({ ...fieldBase, type: z.literal("mask"), of: fieldId }),
  z.object({ ...fieldBase, type: z.literal("audio"), max_mb: z.number().positive().max(25).default(25) }),
  z.object({ ...fieldBase, type: z.literal("video"), max_mb: z.number().positive().max(200).default(100) }),
  z.object({ ...fieldBase, type: z.literal("file"), accept: z.array(z.enum(["pdf", "docx", "txt", "md"])).min(1), max_mb: z.number().positive().max(25).default(20) }),
]);

const ladder = z.enum(LADDERS);
const template = z.string().min(1).max(6000);
const aspect = z.enum(["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"]);

export const EngineConfigSchema = z.discriminatedUnion("engine", [
  z.object({ engine: z.literal("text"), ladder: z.enum(["text.fast", "text.strong", "text.uncensored"]), system: template, prompt: template, output: z.enum(["markdown", "variants", "list", "cards"]).default("markdown"), variants: z.number().int().min(2).max(6).optional(), max_tokens: z.number().int().min(64).max(16000).default(2000) }),
  z.object({ engine: z.literal("solve"), ladder: z.literal("solve"), system: template, prompt: template }),
  z.object({ engine: z.literal("web"), ladder: z.enum(["web", "web.deep"]), system: template, prompt: template }),
  z.object({ engine: z.literal("image-gen"), ladder: z.enum(["image.standard", "image.generator", "image.text", "image.uncensored"]), prompt: template, aspects: z.array(aspect).min(1).default(["1:1"]), max_images: z.number().int().min(1).max(4).default(1), transparent: z.boolean().default(false), overlay: z.enum(["none", "meme"]).default("none") }),
  z.object({ engine: z.literal("image-edit"), ladder: z.literal("image.edit"), instruction: template, consent: z.boolean().default(false), post: z.enum(["none", "passport"]).default("none"), aspect: aspect.optional() }),
  z.object({ engine: z.literal("image-op"), ladder: z.enum(["op.remove_background", "op.upscale", "op.restore", "op.erase", "op.outpaint", "op.try_on"]), instruction: z.string().max(2000).optional() }),
  z.object({ engine: z.literal("video"), ladder: z.enum(["video.t2v", "video.i2v", "video.upscale"]), prompt: z.string().max(6000).optional(), durations: z.array(z.number().int().min(1).max(60)).min(1).default([5]), aspects: z.array(aspect).min(1).default(["16:9"]) }),
  z.object({ engine: z.literal("tts"), ladder: z.literal("tts"), max_chars: z.number().int().min(100).max(20000).default(5000) }),
  z.object({ engine: z.literal("podcast"), ladder: z.literal("podcast"), script_ladder: z.literal("text.strong"), system: template, prompt: template, speakers: z.number().int().min(1).max(2).default(2) }),
  z.object({ engine: z.literal("music"), ladder: z.literal("music"), prompt: template }),
  z.object({ engine: z.literal("audio-in"), stt_ladder: z.literal("stt"), ladder: z.enum(["text.fast", "text.strong"]), system: z.string().max(6000).optional(), output: z.enum(["transcript", "notes", "summary", "srt"]) }),
  z.object({ engine: z.literal("doc"), ladder: z.literal("doc"), system: template, prompt: template, output: z.enum(["markdown", "translation"]).default("markdown") }),
  z.object({ engine: z.literal("render"), kind: z.enum(["mermaid", "chart", "html", "code", "wordcount"]), ladder: z.enum(["text.fast", "text.strong"]).optional(), system: z.string().max(6000).optional(), prompt: z.string().max(6000).optional() }),
  z.object({ engine: z.literal("agent"), preset: slug }),
  z.object({ engine: z.literal("handoff"), preset: slug }),
  z.object({ engine: z.literal("link"), href: z.string().regex(/^\/[^\s]*$/), prefill: z.string().max(600).optional() }),
]);

export const ToolEntrySchema = z.object({
  slug,
  name: nonEmpty(60),
  title: nonEmpty(70),
  h1: nonEmpty(90),
  /** The page's own <h1>, when it should differ from the tool's name. */
  heading: nonEmpty(90).optional(),
  description: nonEmpty(170),
  summary: nonEmpty(120),
  sub: nonEmpty(160),
  /** The workspace's run button, when the engine's default ("Edit photo", "Generate") does not fit the tool. */
  run_label: nonEmpty(40).optional(),
  /** "wide": the form spans the page in two columns (picture-tile fields on the right) with the result below it, instead of form | result side by side. */
  layout: z.enum(["wide"]).optional(),
  family: z.enum(FAMILY_IDS),
  icon: nonEmpty(40),
  status: z.enum(["live", "hidden", "hold"]),
  keywords: z.array(nonEmpty(80)).min(1).max(12),
  aliases: z.array(slug).max(12).default([]),
  free: z.boolean().default(false),
  inputs: z.array(InputFieldSchema).max(12).default([]),
  config: EngineConfigSchema,
  loader: z.array(nonEmpty(60)).length(3),
  examples: z.array(nonEmpty(200)).max(6).default([]),
  how_to: z.array(nonEmpty(200)).min(3).max(6),
  use_cases: z.array(nonEmpty(200)).min(2).max(8),
  faq: z.array(z.object({ q: nonEmpty(160), a: nonEmpty(700) })).min(3).max(8),
  seo_text: z.array(nonEmpty(1200)).min(1).max(4),
  related: z.array(slug).min(2).max(6),
});

/** Fields safe to send to the browser: no prompts, templates or ladders. */
export const PUBLIC_CONFIG_KEYS = Object.freeze(["engine", "aspects", "aspect", "max_images", "transparent", "overlay", "consent", "post", "durations", "max_chars", "speakers", "output", "variants", "kind", "href", "prefill", "preset"]);

/**
 * POST /api/tools/{slug}/run
 *   JSON body {inputs: {[fieldId]: string|number|boolean}} or multipart with an
 *   `inputs` JSON part plus one file part per image/mask/audio/video/file field
 *   (part name = field id; image fields with count > 1 repeat the part).
 * Errors before the stream starts are JSON {error: {code, message, extra?}}:
 *   401 sign_in_required, 402 upgrade_required | no_credits, 404 unknown_tool,
 *   422 invalid_input, 429 rate_limited, 503 unavailable.
 * Success is NDJSON (application/x-ndjson), one RunEvent per line. The server sends
 * `ping` every 15 s while the stream is otherwise silent; clients ignore it.
 * Multipart requests must carry `x-tools-run: 1` (a plain HTML form cannot set it).
 * GET /api/tools/jobs/{id} returns a JobStatus for `job` events.
 */
export const RunEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("meta"), model: z.string(), attempt: z.number().int().min(1) }),
  z.object({ type: z.literal("delta"), text: z.string(), variant: z.number().int().min(0).optional() }),
  z.object({ type: z.literal("sources"), items: z.array(z.object({ title: z.string(), url: z.string().url() })) }),
  z.object({ type: z.literal("image"), url: z.string(), mime: z.string(), asset_id: z.string().optional(), width: z.number().int().optional(), height: z.number().int().optional() }),
  z.object({ type: z.literal("audio"), url: z.string(), mime: z.string(), asset_id: z.string().optional(), duration_s: z.number().optional() }),
  z.object({ type: z.literal("file"), url: z.string(), mime: z.string(), name: z.string() }),
  z.object({ type: z.literal("job"), job_id: z.string(), kind: z.enum(["video", "audio"]) }),
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("done") }),
  z.object({ type: z.literal("error"), code: z.enum(["refused", "upstream_failed", "invalid_input", "no_credits", "upgrade_required", "timeout"]), message: z.string() }),
]);

export const JobStatusSchema = z.object({
  status: z.enum(["queued", "running", "done", "failed"]),
  progress: z.number().min(0).max(100).optional(),
  result: z.object({ kind: z.enum(["video", "audio"]), url: z.string(), mime: z.string(), asset_id: z.string().optional() }).optional(),
  error: z.object({ code: z.string(), message: z.string() }).optional(),
});
