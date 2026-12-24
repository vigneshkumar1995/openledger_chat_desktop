/**
 * The video card's Edit form (R1 M4): what may change before Generate,
 * and what it costs. Pure, client + server safe.
 *
 * The agent's proposal carries `limits` per model (agentic-chat
 * video_jobs.py), e.g.
 *   limits: { "wan-3.0": { durations: [2..30], aspects: [], resolutions: ["480p","720p","1080p"],
 *                          price_per_second: {"480p": 0.2, …}, audio: false } }
 * An empty list means the model decides (that setting is not offered).
 * Every edit is snapped into these bounds, so Generate can only send
 * values the proposal allowed; the server checks them again.
 */

import { friendlyModelName } from "./media-format";
import { clampVideoEdits, limitsFor } from "./video-proposal";
import { tx } from "@/lib/i18n/translate";

export const MAX_VIDEO_PROMPT = 4000;
export const MIN_VIDEO_PROMPT = 3;

const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/;

const list = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A model the studio pages must never offer (the uncensored lane's). */
export const isRestrictedModel = (lim) => Boolean(lim && (lim.uncensored === true || lim.lane === "uncensored"));

/** The proposal's limits object, or {} when none were sent. */
export function videoLimits(d = {}) {
  const l = d?.limits;
  return l && typeof l === "object" && !Array.isArray(l) ? l : {};
}

/**
 * Every model with limits, in lane priority: the proposal's `model_order`,
 * then (older proposals) its ladder, then any other. Studio stores proposals
 * as jsonb, which loses key order, so `limits` keys only ever come last.
 */
export function videoModelOrder(d = {}) {
  const ids = new Set([...list(d.model_order), ...list(d.ladder), d.model, ...Object.keys(videoLimits(d))]);
  return [...ids].filter((id) => typeof id === "string" && MODEL_ID_RE.test(id) && modelLimits(d, id));
}

/**
 * The models with limits, in lane priority (videoModelOrder).
 * `{standardOnly}` drops uncensored-lane models.
 * @returns {{id:string, name:string}[]}
 */
export function videoModelOptions(d = {}, { standardOnly = false } = {}) {
  return videoModelOrder(d)
    .filter((id) => !(standardOnly && isRestrictedModel(modelLimits(d, id))))
    .map((id) => ({ id, name: friendlyModelName(id) || tx("agents:lib.videoEdit.videoModel", "Video model") }));
}

const resolutionRank = (r) => Number.parseInt(r, 10) || 0;

/** The lengths and qualities any of the models can make, smallest first. */
export function videoEditChoices(d = {}) {
  const lims = videoModelOptions(d).map((m) => limitsFor(d, m.id));
  return {
    durations: [...new Set(lims.flatMap((l) => l.durations))].sort((a, b) => a - b),
    resolutions: [...new Set(lims.flatMap((l) => l.resolutions))].sort((a, b) => resolutionRank(a) - resolutionRank(b)),
  };
}

const hasImage = (d) => typeof d?.source_id === "string" && d.source_id.trim() !== "";
const allows = (allowed, value) => !allowed.length || value == null || allowed.includes(value);

/**
 * Can `model` make exactly these settings? An empty list means the model
 * decides; the shape is not checked for image-to-video (the picture sets it),
 * the same rules as the harness's video_spec.eligible.
 */
export function videoModelFits(d, model, { seconds, aspect, resolution } = {}) {
  if (!modelLimits(d, model)) return false;
  const lim = limitsFor(d, model);
  return allows(lim.durations, seconds) && allows(lim.resolutions, resolution) && (hasImage(d) || allows(lim.aspects, aspect));
}

/** The first model in lane priority that makes exactly these settings, or null. Never an uncensored-lane model outside that lane. */
export function autoVideoModel(d = {}, values = {}) {
  const any = d.lane === "uncensored";
  return videoModelOrder(d).find((id) => (any || !isRestrictedModel(modelLimits(d, id))) && videoModelFits(d, id, values)) ?? null;
}

const LIST_OF = { seconds: "durations", resolution: "resolutions", aspect: "aspects" };
const rank = (key, v) => (key === "seconds" ? Number(v) : key === "resolution" ? resolutionRank(v) : NaN);

/**
 * Why a value the user asked for was not kept: {kind: "limit", max, model,
 * key, wanted, value}, `max` when it asked past the model's top. Null when
 * kept, unset, or the model decides that setting.
 */
function limitNote(d, model, key, wanted, value) {
  if (wanted == null || wanted === value || !limitsFor(d, model)[LIST_OF[key]].length) return null;
  return { kind: "limit", max: rank(key, wanted) > rank(key, value), model, key, wanted, value };
}

/**
 * One length, shape or quality changed in the Edit dialog. The model is never
 * the user's pick: the first model in lane priority that makes the new
 * settings exactly takes over ({kind: "switched"} note); when none does, the
 * values snap into the current model ({kind: "limit"} note).
 * @returns {{model: string, values: object, note: object|null}}
 */
export function changeVideoSetting(d, { values, model, key }) {
  const target = autoVideoModel(d, values) || model;
  const fitted = { ...clampVideoEdits(d, values, target), prompt: values.prompt };
  const limit = limitNote(d, target, key, values[key], fitted[key]);
  const note = limit || (target !== model ? { kind: "switched", model: target, key, value: fitted[key] } : null);
  return { model: target, values: fitted, note };
}

/** The limits of one model, or null. */
export function modelLimits(d, model) {
  const lim = videoLimits(d)[model];
  return lim && typeof lim === "object" ? lim : null;
}

/** The nearest allowed number (ties go to the larger one, the same rule as the harness and clampVideoEdits). */
function nearest(values, want) {
  const nums = values.map(Number).filter(Number.isFinite);
  if (!nums.length) return want;
  const w = Number(want);
  if (!Number.isFinite(w)) return nums[0];
  return nums.reduce((best, v) => {
    const d = Math.abs(v - w);
    const bestD = Math.abs(best - w);
    return d < bestD || (d === bestD && v > best) ? v : best;
  }, nums[0]);
}

/** `want` when allowed, else the first of `fallbacks` that is, else the first allowed value. */
function pick(values, want, ...fallbacks) {
  const allowed = list(values).filter((v) => typeof v === "string");
  if (!allowed.length) return want;
  for (const v of [want, ...fallbacks]) if (allowed.includes(v)) return v;
  return allowed[0];
}

/** The values the form starts with: the proposal's own. */
export function initialVideoEdit(d = {}) {
  return {
    prompt: typeof d.prompt === "string" ? d.prompt : "",
    seconds: num(d.seconds),
    aspect: typeof d.aspect === "string" ? d.aspect : null,
    resolution: typeof d.resolution === "string" ? d.resolution : null,
    model: typeof d.model === "string" ? d.model : null,
  };
}

/**
 * An edit snapped into the proposal's bounds: an unknown model falls back to
 * the proposal's; seconds snap to the nearest allowed length; shape and
 * quality keep their value when the model allows it, else the proposal's,
 * else the model's first. The prompt is cut at MAX_VIDEO_PROMPT.
 */
export function fitVideoEdit(d = {}, edit = {}) {
  const base = initialVideoEdit(d);
  const options = videoModelOptions(d);
  const wanted = typeof edit.model === "string" ? edit.model : base.model;
  const model = options.some((o) => o.id === wanted) ? wanted : options.some((o) => o.id === base.model) ? base.model : options[0]?.id ?? base.model;
  const lim = modelLimits(d, model) || {};
  const durations = list(lim.durations).filter((n) => Number.isFinite(Number(n)));
  const wantSeconds = edit.seconds ?? base.seconds;
  const seconds = durations.length ? nearest(durations, wantSeconds) : num(Number(wantSeconds)) ?? base.seconds;
  const prompt = String(edit.prompt ?? base.prompt).slice(0, MAX_VIDEO_PROMPT);
  return {
    prompt,
    seconds,
    aspect: pick(lim.aspects, edit.aspect ?? base.aspect, base.aspect),
    resolution: pick(lim.resolutions, edit.resolution ?? base.resolution, base.resolution),
    model,
  };
}

const cents = (n) => Math.round(n * 100) / 100;

/**
 * The price of an edit in USD, or null when it can't be known here. From
 * the model's `price_per_second` (per quality, or one number); else, for
 * the proposal's own model and quality, its price scaled by length.
 */
export function videoEditPrice(d = {}, edit = {}) {
  const e = fitVideoEdit(d, edit);
  const secs = num(e.seconds);
  if (!secs) return null;
  const pps = modelLimits(d, e.model)?.price_per_second;
  const rate = typeof pps === "number" ? pps : pps && typeof pps === "object" ? num(pps[e.resolution]) : null;
  if (rate != null) return cents(rate * secs);
  const price = num(d.price_usd);
  const baseSecs = num(d.seconds);
  if (price != null && baseSecs && e.model === d.model && e.resolution === d.resolution) return cents((price / baseSecs) * secs);
  return null;
}

/** A plain sentence when the edit can't be sent, else null. */
export function videoEditError(edit = {}) {
  const p = String(edit.prompt ?? "").trim();
  if (p.length < MIN_VIDEO_PROMPT) return tx("agents:lib.videoEdit.promptTooShort", "Describe the video in a few words.");
  return null;
}

/** The proposal with the edit applied (what Generate sends and the card shows). */
export function applyVideoEdit(d = {}, edit) {
  if (!edit) return d;
  const e = fitVideoEdit(d, edit);
  const price = videoEditPrice(d, e);
  return { ...d, ...e, prompt: e.prompt.trim(), price_usd: price ?? d.price_usd, max_price_usd: price ?? d.max_price_usd, edited: true };
}

/** True when the edit differs from the proposal. */
export function videoEditChanged(d = {}, edit) {
  if (!edit) return false;
  const a = initialVideoEdit(d);
  const b = fitVideoEdit(d, edit);
  return a.prompt.trim() !== b.prompt.trim() || a.seconds !== b.seconds || a.aspect !== b.aspect || a.resolution !== b.resolution || a.model !== b.model;
}
