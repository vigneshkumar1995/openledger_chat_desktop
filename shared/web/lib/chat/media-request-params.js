/**
 * How quick chat's image and video options become the parameters a
 * generation is sent with. One module for the route (app/api/chat/route.js)
 * and the price card, so the price is asked for exactly what is generated.
 */

const MAX_IMAGES = 4;
const DEFAULT_IMAGE_SIZE = "1024x1024";
const DEFAULT_VIDEO_SIZE = "1280x720";
const MAX_ESTIMATE_SECONDS = 60;

/** A WxH size string, or the fallback if the client sent something odd. */
export function safeSize(size, fallback) {
  return typeof size === "string" && /^\d{2,5}x\d{2,5}$/.test(size) ? size : fallback;
}

/**
 * Image quality, validated against an ALLOW-LIST before it is forwarded.
 *
 * ⚠️ TWO VOCABULARIES, AND A MODEL ACCEPTS ONLY ONE OF THEM. "standard"
 * and "hd" are DALL·E's; "low" / "medium" / "high" / "auto" are
 * gpt-image's. Both sets are accepted HERE because the catalogue serves
 * models from both families, but sending a value from the wrong family
 * is a hard provider error — so a caller picks per model, and anything
 * unrecognised becomes `undefined` (the provider's own default) rather
 * than being passed through to fail upstream.
 */
const VALID_QUALITIES = new Set(["standard", "hd", "low", "medium", "high", "auto"]);

export function safeQuality(quality) {
  return typeof quality === "string" && VALID_QUALITIES.has(quality) ? quality : undefined;
}

/** Images per request, clamped to 1-4 whatever the client sent. */
export function imageCount(value) {
  return Math.min(MAX_IMAGES, Math.max(1, Math.round(Number(value) || 1)));
}

/**
 * Validate a requested duration against the model's own allowed list.
 *
 * The previous implementation hard-coded ["4","8","12"] and silently fell
 * back to "4" — so asking a Runway model for 5s quietly produced 4s, and
 * on Runway (which does not accept 4) it failed outright. Allowed values
 * now come from the model entry (see lib/ai/video-models.js).
 *
 * @returns {{ ok: true, seconds: string } | { ok: false, value: string, choices: string[] }}
 */
export function resolveSeconds(requested, allowed) {
  const choices =
    Array.isArray(allowed) && allowed.length > 0 ? allowed.map(String) : null;

  // No metadata for this model — pass the client value through and let
  // the provider be the authority rather than guessing.
  if (!choices) {
    const value = String(requested ?? "").trim();
    return { ok: true, seconds: /^\d{1,3}$/.test(value) ? value : "4" };
  }

  if (requested === undefined || requested === null || requested === "") {
    return { ok: true, seconds: choices[0] };
  }

  const value = String(requested).trim();
  if (choices.includes(value)) return { ok: true, seconds: value };

  /* The sentence is built by the caller, in the reader's language. */
  return { ok: false, value, choices };
}

/**
 * The gateway's POST /v1/media/estimate body for what quick chat is about
 * to send, resolved the way app/api/chat/route.js resolves it, or null when
 * there is nothing to ask (not a media model, or options the route itself
 * would refuse). `mode` rides along for the BFF, which turns it into the
 * same tag header the image call carries.
 */
export function estimateRequestFor(model, options = {}, mode) {
  const id = typeof model?.id === "string" ? model.id : "";
  if (!id) return null;
  const withMode = typeof mode === "string" && mode ? { mode } : {};
  if (model.kind === "image") {
    const quality = safeQuality(options.quality);
    return {
      model: id,
      type: "image",
      n: imageCount(options.n),
      size: safeSize(options.size, DEFAULT_IMAGE_SIZE),
      ...(quality ? { quality } : {}),
      ...withMode,
    };
  }
  if (model.kind !== "video") return null;
  const duration = resolveSeconds(options.seconds, model.durations);
  const seconds = duration.ok ? Number(duration.seconds) : NaN;
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > MAX_ESTIMATE_SECONDS) return null;
  const size = safeSize(options.size, model.sizes?.[0] || DEFAULT_VIDEO_SIZE);
  return { model: id, type: "video", seconds, ...(typeof size === "string" && size ? { size } : {}) };
}

const NAMED_RATIOS = [
  [1, 1],
  [16, 9],
  [9, 16],
  [4, 3],
  [3, 4],
  [3, 2],
  [2, 3],
  [21, 9],
];

function parseSize(size) {
  const m = typeof size === "string" ? /^(\d{2,5})x(\d{2,5})$/.exec(size) : null;
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
}

function nearestRatio({ width, height }) {
  const actual = width / height;
  const hit = NAMED_RATIOS.find(([w, h]) => Math.abs(w / h - actual) / actual < 0.03);
  return hit ? `${hit[0]}:${hit[1]}` : null;
}

/**
 * What the price card lists for an estimate request: plain facts, no
 * wording (the card translates them). Null when there is no request.
 * @returns {{type: "image"|"video", count: number, seconds: number|null, aspect: string|null,
 *   resolution: string|null, quality: string|null} | null}
 */
export function mediaSpecs(request) {
  if (!request || (request.type !== "image" && request.type !== "video")) return null;
  const dims = parseSize(request.size);
  const video = request.type === "video";
  return {
    type: request.type,
    count: video ? 1 : imageCount(request.n),
    seconds: video && Number.isInteger(request.seconds) ? request.seconds : null,
    aspect: dims ? nearestRatio(dims) : null,
    resolution: !dims ? null : video ? `${Math.min(dims.width, dims.height)}p` : `${dims.width}×${dims.height}`,
    quality: video ? null : safeQuality(request.quality) ?? null,
  };
}
