/**
 * Model registry
 * ------------------------------------------------------------------
 * Client-safe (no secrets). Models come from the gateway at runtime
 * (see lib/ai/catalog.js); this module holds only what must be known
 * statically — the fallback chat model used when the gateway is
 * unreachable — plus the shaping helpers that turn a gateway entry into
 * the model objects the UI renders.
 *
 * Everything is served through the gateway, so `transport` is always
 * "gateway" and resolves via lib/ai/providers.js.
 */

/** Used when the gateway catalog cannot be reached. */
export const DEFAULT_MODEL_ID = "gpt-3.5-turbo";

/**
 * ⚠️ ACRONYMS ARE A LIST, NOT A RULE, so a model whose name is an
 * initialism does not read as a word. Without "glm" here the picker, the
 * work header and the failure notice all said "Glm 5.3" — three places
 * getting the same name wrong, because they all resolve it through here.
 * Add new entries as the gateway starts serving them; anything absent
 * simply keeps title case, which is the safe default for a real word.
 *
 * ⚠️ asr / tts / hd WERE ADDED WHEN THE AUDIO TAB PUT THEM ON SCREEN.
 * The four audio deployments were in the catalogue for a while but the
 * picker never listed them, so nobody saw "Parakeet Asr", "Elevenlabs
 * Tts Turbo" or "MiniMax Speech 02 Hd". Each of the three matches
 * exactly ONE model id as a whole segment (measured against the live
 * 914-deployment catalogue, 2026-11-07), so none of them can recase a
 * word in another model's name.
 */
const ACRONYMS = /^(gpt|ai|llm|glm|xai|sdxl|oss|vl|it|asr|tts|hd)$/i;

/**
 * A PARAMETER COUNT, which is written with a capital B everywhere except
 * in a model id: 26b, a4b, 235b, a22b. Matched as a shape rather than
 * listed, because the gateway mints a new size with every release and a
 * list would be stale before it shipped.
 */
const PARAM_SIZE = /^a?\d+(\.\d+)?b$/i;

/**
 * Vendors whose own capitalisation is not title case. Only brands the
 * catalogue actually serves — guessing at camel case for a name nobody
 * has published yet invents a spelling rather than respecting one.
 */
const BRANDS = {
  deepseek: "DeepSeek",
  minimax: "MiniMax",
  mimo: "MiMo",
  elevenlabs: "ElevenLabs",
};

/** Abbreviations the picker spells out. */
const EXPANSIONS = { std: "Standard" };

/**
 * Ids whose reading no rule produces.
 *
 * ⚠️ "o3" AND "o4 mini" ARE LOWERCASE ON PURPOSE — that is OpenAI's
 * own spelling, and the generic title-case pass can only ever render
 * them "O3" and "O4 Mini". "auto-model" is the gateway's routing pool
 * id; a reader choosing it is choosing "Auto", not a model called Auto
 * Model.
 */
/**
 * Ids whose label is NOT derived from the id at all.
 *
 * ⚠️ TWO IDS DELIBERATELY RENDER "Auto", AND THEY NEVER MEET. The
 * gateway's own pool (`auto-model`, PRO tier) is what a paying viewer
 * picks; the free-tier model is what a guest or Free account gets, and
 * each viewer only ever sees one of them — isModelHidden() drops the
 * free one for anyone on a paid plan, and withAuto() withholds the
 * pool's synthetic row when the plan does not cover it. "Let the app
 * choose" is the same promise to both, so it reads the same.
 *
 * ⚠️ THE ID IS UNCHANGED, WHICH IS THE POINT. Requests still carry
 * `qwen3-vl-32b-instruct-free`; only the word on screen differs. See
 * the DISPLAY ONLY note on prettyLabel below.
 */
const WHOLE_ID = {
  "auto-model": "Auto",
  "qwen3-vl-32b-instruct-free": "Auto",
  o3: "o3",
  "o4-mini": "o4 mini",
  "flux-3-klein": "FLUX.3 Klein",
  "flux-3-klein-edit": "FLUX.3 Klein Edit",
};

/**
 * "gpt-3.5-turbo" -> "GPT 3.5 Turbo", "gemma-4-26b-a4b-uncensored" ->
 * "Gemma 4 26B A4B (Unfiltered)"
 *
 * ⚠️ DISPLAY ONLY. Every rule below changes how an id READS and
 * nothing else: the two callers (shapeModel here, and the failure notice
 * in app/api/chat/route.js) both use the result as text, and nothing in
 * the app matches on it. An id stays the id.
 *
 * ⚠️ THE NUMERIC JOIN IS ANCHORED TO A SEGMENT END. "mistral-large-4-0"
 * is one version number the gateway spelled with a hyphen, so it has to
 * read "4.0" — but applied loosely the same rule turns "gemma-4-26b"
 * into "Gemma 4.26b". Requiring the second digit to END its segment is
 * what separates the two; measured against the live 208-model catalogue,
 * it fires on exactly three ids and leaves the other 120 alone.
 */
export function prettyLabel(id) {
  const whole = WHOLE_ID[id.toLowerCase()];
  if (whole) return whole;

  return id
    .replace(/(\d)-(\d)(?=$|[-_/])/g, "$1.$2")
    .split(/[-_/]/)
    .map((p) => {
      const key = p.toLowerCase();
      // Parenthesised, not just recased: these are qualifiers on the
      // model rather than part of its name, and the style guide asks
      // for "(Unfiltered)" over "Uncensored".
      if (key === "uncensored") return "(Unfiltered)";
      if (key === "e2ee") return "(E2EE)";
      // A release stamp ("deepseek-r1-0528"), which reads as a stray
      // number beside a version unless it is bracketed off.
      if (/^\d{4}$/.test(p)) return `(${p})`;
      if (BRANDS[key]) return BRANDS[key];
      if (EXPANSIONS[key]) return EXPANSIONS[key];
      if (PARAM_SIZE.test(p)) return p.toUpperCase();
      if (ACRONYMS.test(p)) return p.toUpperCase();
      return p.charAt(0).toUpperCase() + p.slice(1);
    })
    .join(" ");
}

/**
 * Kinds the gateway serves over the OpenAI audio endpoints.
 *
 * ⚠️ A CHAT COMPOSER CANNOT SEND TO THESE, and that is the whole
 * reason the set exists. /api/chat dispatches on image, then video,
 * then falls through to /chat/completions — so a TTS deployment
 * selected in the composer would be sent a chat request and fail with
 * whatever the gateway says about it.
 *
 * Today they are kept out of reach by accident rather than by design:
 * the gateway publishes `modes: null` for all four and isModeBlocked()
 * treats an unlabelled model as blocked, so they render greyed with
 * "Not in Boost". The day that label is added they become selectable.
 * This set is what the composer and the route test instead of relying
 * on that.
 */
export const AUDIO_KINDS = Object.freeze(["audio_speech", "audio_transcription"]);

/** Is this a model only the audio endpoints can serve? */
export function isAudioKind(kind) {
  return AUDIO_KINDS.includes(kind);
}

/** LiteLLM mode → our kind field. */
export function modeToKind(mode) {
  switch (mode) {
    /**
     * ⚠️ `image_edit` IS AN IMAGE MODEL, and leaving it out hid eleven of
     * them completely. The gateway publishes a separate deployment per
     * editing alias (`gemini-2.5-flash-image-edit`, `gpt-image-2-edit`,
     * `gpt-5-image-edit`, …) with `mode: "image_edit"` and
     * `capabilities: ["image-to-image"]`. Unlisted here, those fell to
     * `default: return mode` and carried `kind: "image_edit"` — a kind
     * nothing in the app knows:
     *
     *   • isImageModel() was false, so /api/chat NEVER reached
     *     handleImageGeneration and sent an image-edit deployment a
     *     /chat/completions request instead.
     *   • toGatewayModel() gates capabilities/sizes/requiresImage/
     *     available on kind, so the entry carried none of them.
     *   • optionsForModel() had no entry, so defaultOptions() was {}.
     *
     * In other words every `-edit` alias the gateway serves was
     * unreachable through this app. Measured on the live catalogue
     * 2026-11-03: 11 distinct `-edit` model names, 3 deployments each
     * for most.
     */
    case "image_generation":
    case "image_edit":
    case "image":
      return "image";
    case "video_generation":
    case "video":
      return "video";
    case "embedding":
    case "embeddings":
      return "embedding";
    /**
     * ⚠️ LISTED FOR THE READER, NOT FOR THE BEHAVIOUR — AND THIS IS
     * NOT THE image_edit CASE, THOUGH IT LOOKS LIKE IT. That one was a
     * MAPPING failure: `image_edit` had to become `image`, and falling
     * to `default: return mode` gave a kind no caller tested for. Here
     * the default already returns the right string, so naming these
     * changes nothing today — measured, by removing them again.
     *
     * They are written out so the two kinds are visibly KNOWN rather
     * than incidental, and so a later tidy-up of the default branch
     * cannot quietly take them away. The protection that does the work
     * is isAudioKind() and its two call sites.
     *
     * The gateway publishes four audio deployments today
     * (`elevenlabs-tts-turbo`, `minimax-speech-02-hd` as
     * `audio_speech`; `whisper-large-v3`, `parakeet-asr` as
     * `audio_transcription`, measured on the live catalogue
     * 2026-11-07).
     *
     * They are NOT collapsed into one "audio" kind. Speech and
     * transcription are different endpoints (/v1/audio/speech vs
     * /v1/audio/transcriptions), take different parameters and run in
     * opposite directions; one kind for both would have to be
     * un-merged by every caller that cares.
     *
     * ⚠️ NAMING THEM DOES NOT MAKE THEM USABLE. Nothing in this app
     * calls those endpoints yet — /api/speak and /api/transcribe are
     * Deepgram, a different vendor on a different wire format. What
     * this buys is that the kinds are now a THING the code can test
     * for, which is what isAudioKind() below is for.
     */
    case "audio_speech":
      return "audio_speech";
    case "audio_transcription":
      return "audio_transcription";
    case "chat":
    case undefined:
    case null:
    case "":
      return "chat";
    default:
      return mode;
  }
}

/** Gateway catalog entry -> registry-shaped model (any mode). */
export function toGatewayModel(m) {
  const kind = modeToKind(m.mode);
  const model = {
    id: m.id,
    label: prettyLabel(m.id),
    // An opaque per-upstream label (same upstream, same label), else a
    // neutral one. Never a provider's name, which users must not see.
    provider: m.providerGroup || "OpenLedger Gateway",
    // Third-party hosted, for the memory policy; the only provider fact sent.
    external: m.external !== false,
    kind,
    transport: "gateway",
    providerModel: m.id,
    // Brand key for the icon, derived on the server from public names
    // only. See modelBrand in lib/ai/model-display.js.
    brand: m.brand ?? null,
    vision: Boolean(m.vision),
    tools: Boolean(m.tools),
    // Gateway-side web search (citations arrive without any client tool).
    webSearch: Boolean(m.webSearch),
    maxInputTokens: m.maxInputTokens ?? null,
    costPerVideoSecond: m.costPerVideoSecond ?? null,
    costPerImage: m.costPerImage ?? null,
    inputCostPerToken: m.inputCostPerToken ?? null,
    outputCostPerToken: m.outputCostPerToken ?? null,
    description: m.description ?? null,
    visibility: m.visibility ?? null,
    safetyFilter: m.safetyFilter === false ? false : null,
    subscriptionTier: m.subscriptionTier ?? null,
    // Request modes that may serve it; null when unpublished — see
    // forMode() in lib/ai/modes.js.
    modes: m.modes ?? null,
    ready: true,
  };

  // Generation metadata (capabilities / sizes / durations) comes from
  // lib/ai/video-models.js and lib/ai/image-models.js via the gateway
  // normaliser. Chat models carry none of it, so their shape is unchanged.
  if (kind === "video" || kind === "image") {
    model.capabilities = Array.isArray(m.capabilities) ? m.capabilities : [];
    model.requiresImage = Boolean(m.requiresImage);
    model.sizes = Array.isArray(m.sizes) ? m.sizes : [];
    /**
     * False when the gateway lists the model but cannot serve it — a
     * missing provider secret, or an endpoint that simply times out.
     * The picker greys it out and the route refuses it.
     *
     * ⚠️ BOTH GENERATION KINDS, NOT JUST VIDEO. This was video-only
     * until 2026-09-10, when the gateway shipped an image model that
     * 504s on every request; there was no way to take it out of
     * circulation without a release. Every consumer of this flag —
     * the picker, the model store, the chat route — was already written
     * kind-agnostically, so images needed nothing but this line.
     */
    model.available = m.available !== false;
    model.ready = model.available;
  }

  if (kind === "image") {
    model.imageTierPrices = m.imageTierPrices ?? null;
    model.costPerImageToken = m.costPerImageToken ?? null;
  }

  if (kind === "video") {
    model.costPerSecond = m.costPerSecond ?? null;
    model.videoSecondPrices = m.videoSecondPrices ?? null;
    model.durations = Array.isArray(m.durations) ? m.durations : [];
    // Needs a source video, which the composer cannot attach yet.
    model.requiresVideo = Boolean(m.requiresVideo);
  }

  return model;
}

/** Static chat fallback helper. */
export function toChatModel(m) {
  return toGatewayModel({ ...m, mode: "chat" });
}

/** Static fallback list — used before/without the live catalog. */
export const STATIC_MODELS = [
  toChatModel({
    id: DEFAULT_MODEL_ID,
    vision: false,
    tools: true,
    maxInputTokens: 16385,
  }),
];

/* --- media helpers --- */

/** The catalog entry for `id`, but only when it generates media. */
export function getMediaModel(id, catalog) {
  if (!catalog) return undefined;
  const entry = catalog.find((m) => m.id === id);
  if (entry?.kind === "image" || entry?.kind === "video") return entry;
  return undefined;
}

/** True when this id generates images (not chat text). */
export function isImageModel(id, catalog) {
  return getMediaModel(id, catalog)?.kind === "image";
}

/** True when this id generates videos (Sora). */
export function isVideoModel(id, catalog) {
  return getMediaModel(id, catalog)?.kind === "video";
}

/** True for any media-generation model (image or video). */
export function isMediaModel(id, catalog) {
  return Boolean(getMediaModel(id, catalog));
}

/* --- lookups against a catalog (defaults to the static list) --- */

/** Look up a model entry by id (used for labels in the UI). */
export function getModel(id, catalog = STATIC_MODELS) {
  return catalog.find((m) => m.id === id);
}

/** True when the id is in the catalog (server-side allowlist check). */
export function isKnownModel(id, catalog = STATIC_MODELS) {
  return typeof id === "string" && catalog.some((m) => m.id === id);
}
