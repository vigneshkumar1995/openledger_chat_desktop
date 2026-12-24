/**
 * The video proposal card's pure logic: the short summary it shows, the
 * model's display name, edits clamped to what the model allows, the price and
 * the hidden fallback ceiling, the create request (start model, source
 * picture), the fallback a job took and the local "don't ask again" switch for
 * video proposals.
 */

import { formatCreditsFromUsd } from "./money";
import { knownCreditsRate } from "@/lib/billing/credits-rate";
import { mentionsVendor } from "@/lib/chat/redact-vendor";

const BRAND = { ltx: "LTX", hailuo: "Hailuo", seedance: "Seedance", sora: "Sora", kling: "Kling", veo: "Veo", wan: "Wan", pixverse: "PixVerse", minimax: "MiniMax" };

/** A vendor-named id, or a vendor-named display override, reads "Other" (as in driverName). */
export function videoModelName(id, names) {
  const raw = String(id || "");
  if (!raw) return "";
  const override = names && typeof names[raw] === "string" ? names[raw].trim() : "";
  if (override) return mentionsVendor(override) ? "Other" : override;
  const last = raw.split("/").pop();
  if (mentionsVendor(last)) return "Other";
  const words = last.split(/[-_]/).filter(Boolean);
  const unfiltered = words.includes("uncensored");
  const name = words
    .filter((w) => w !== "uncensored")
    .map((w) => BRAND[w.toLowerCase()] || (/^v\d/i.test(w) ? `V${w.slice(1)}` : w[0].toUpperCase() + w.slice(1)))
    .join(" ");
  return unfiltered ? `${name} (Unfiltered)` : name;
}

const SENTENCE_MAX = 160;

export function firstSentence(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const end = clean.search(/[.!?](\s|$)/);
  const head = end === -1 ? clean : clean.slice(0, end + 1);
  const cut = head.length > SENTENCE_MAX ? `${head.slice(0, SENTENCE_MAX).trimEnd()}…` : head;
  return cut.length < clean.length && !cut.endsWith("…") ? `${cut}…` : cut;
}

export function videoSummary({ seconds, aspect, prompt } = {}) {
  const facts = [Number.isFinite(seconds) && seconds > 0 ? `${seconds} seconds` : null, aspect || null].filter(Boolean).join(", ");
  const lead = firstSentence(prompt);
  return [facts ? `${facts}.` : "", lead].filter(Boolean).join(" ");
}

const list = (v) => (Array.isArray(v) ? v : []);

export function ladderOf(d = {}) {
  const ladder = list(d.ladder).filter((m) => typeof m === "string" && m);
  return ladder.length ? ladder : d.model ? [d.model] : [];
}

export function limitsFor(d = {}, model) {
  const l = d.limits?.[model] || {};
  return {
    durations: list(l.durations).filter((n) => Number.isInteger(n) && n > 0),
    aspects: list(l.aspects).filter((a) => typeof a === "string" && a),
    resolutions: list(l.resolutions).filter((r) => typeof r === "string" && r),
    pricePerSecond: l.price_per_second && typeof l.price_per_second === "object" ? l.price_per_second : {},
    audio: typeof l.audio === "boolean" ? l.audio : null,
  };
}

/** The allowed duration nearest to `n`; a tie goes to the longer one (the harness snaps the same way). */
export function nearestDuration(options, n) {
  return options.reduce((best, o) => {
    const d = Math.abs(o - n);
    const bestD = Math.abs(best - n);
    return d < bestD || (d === bestD && o > best) ? o : best;
  }, options[0]);
}

const MAX_PROMPT = 4000;

/** Edits → values the rung's model accepts; anything it can't take falls back to the proposal's own. */
export function clampVideoEdits(d = {}, edits = {}, model = ladderOf(d)[0]) {
  const lim = limitsFor(d, model);
  const prompt = typeof edits.prompt === "string" && edits.prompt.trim().length >= 3 ? edits.prompt.trim().slice(0, MAX_PROMPT) : d.prompt;
  const rawSeconds = Number(edits.seconds ?? d.seconds);
  const seconds = !Number.isFinite(rawSeconds) ? d.seconds : lim.durations.length ? nearestDuration(lim.durations, rawSeconds) : d.seconds;
  const pick = (allowed, wanted, own) => {
    if (!allowed.length) return own;
    if (allowed.includes(wanted)) return wanted;
    return allowed.includes(own) ? own : allowed[0];
  };
  return {
    prompt,
    seconds,
    aspect: pick(lim.aspects, edits.aspect ?? d.aspect, d.aspect),
    resolution: pick(lim.resolutions, edits.resolution ?? d.resolution, d.resolution),
  };
}

export function priceFor(d, model, { seconds, resolution }) {
  const rate = Number(limitsFor(d, model).pricePerSecond[resolution]);
  return Number.isFinite(rate) && Number.isFinite(seconds) ? Math.round(rate * seconds * 100) / 100 : null;
}

const edited = (d, v) => v.seconds !== d.seconds || v.resolution !== d.resolution;

/** {price, max}: the first rung's price and the most a fallback rung could cost (the hidden ceiling, never shown). */
export function videoPrices(d = {}, values = d, startRung = 0) {
  const ladder = ladderOf(d).slice(startRung);
  const own = !edited(d, values) && startRung === 0;
  const computed = ladder.map((m) => priceFor(d, m, clampVideoEdits(d, values, m))).filter((p) => p !== null);
  const price = own && typeof d.price_usd === "number" ? d.price_usd : (priceFor(d, ladder[0], values) ?? (typeof d.price_usd === "number" ? d.price_usd : null));
  const max = own && typeof d.max_price_usd === "number" ? d.max_price_usd : computed.length ? Math.max(...computed) : (d.max_price_usd ?? null);
  return { price, max: typeof max === "number" && price !== null && max > price + 0.005 ? max : null };
}

/** A USD price in credits (money.js); dollars while the rate is unknown; null, never a throw, for a missing price. */
export const usd = (n, rate = knownCreditsRate()) => formatCreditsFromUsd(n, rate);

/**
 * The source picture of an image-to-video proposal: a stored asset id, or
 * the inline picture this tab holds. {} for text-to-video; null when the
 * picture is gone (never silently fall back to text-to-video).
 */
export function videoSource(sourceId, images = []) {
  if (typeof sourceId !== "string" || !sourceId) return {};
  const hit = images.find((i) => i.asset_id === sourceId || `tmp-${i.label}` === sourceId || i.label === sourceId);
  if (hit?.asset_id) return { source_asset_id: hit.asset_id };
  if (hit && typeof hit.src === "string" && hit.src.startsWith("data:image/")) return { source_data_url: hit.src };
  if (hit || sourceId.startsWith("tmp-") || /^img\d+$/.test(sourceId)) return null;
  return { source_asset_id: sourceId };
}

/** A proposal id in the shape POST /api/agentic/v2/video accepts (its PROPOSAL_ID_RE). */
const PROPOSAL_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

/**
 * The proposal a video card starts: its data's `proposal_id`, else the
 * card's own id, or null when it has neither.
 *
 * ⚠️ A VIDEO CARD'S ID IS ITS PROPOSAL ID. A card restored from saved
 * history (a reload, the tab coming back after its stream was missed,
 * the chat opened later) can carry the id only there, and reading
 * `data.proposal_id` alone sent no id at all: the BFF refused every
 * Generate with "This video card has expired", however recent the card
 * was. history.js reads the same pair for the same reason.
 */
export function proposalIdOf(card) {
  for (const id of [card?.data?.proposal_id, card?.id]) {
    if (typeof id === "string" && PROPOSAL_ID_RE.test(id)) return id;
  }
  return null;
}

/**
 * The POST /video create fields for this proposal, starting at `startModel`
 * (a model of its ladder, or one the Edit dialog switched to because the
 * proposal's `limits` name it) or the first. `maxPriceUsd`: the most a
 * fallback model may cost, sent as `max_price_usd` and never shown, so the
 * harness may move to a dearer model when the first fails but never above
 * this. Without it, the most any model costs for these choices from the
 * first model is sent instead, so a video request always carries a ceiling.
 */
export function videoRequest(d = {}, { edits = {}, startModel = null, source = {}, maxPriceUsd = null } = {}) {
  const ladder = ladderOf(d);
  const limited = typeof startModel === "string" && Boolean(d.limits?.[startModel]) && typeof d.limits[startModel] === "object";
  const start = ladder.includes(startModel) || limited ? startModel : null;
  const v = clampVideoEdits(d, edits, start || ladder[0]);
  const { price, max } = videoPrices(d, clampVideoEdits(d, edits, ladder[0]), 0);
  const cap = typeof maxPriceUsd === "number" && Number.isFinite(maxPriceUsd) ? maxPriceUsd : (max ?? price);
  return {
    proposal_id: d.proposal_id,
    prompt: v.prompt,
    seconds: v.seconds,
    aspect: v.aspect,
    resolution: v.resolution,
    lane: d.lane,
    ...(start ? { start_model: start } : {}),
    ...(typeof cap === "number" && Number.isFinite(cap) && cap >= 0 ? { max_price_usd: cap } : {}),
    ...source,
  };
}

/**
 * The model to try after `job` failed: the one after the job's own model in
 * the card's ladder, or null when the ladder is used up (or the job never
 * named a model). Never `job.rung`: that is a place in the harness's full
 * lane ladder, not in the card's eligible one.
 */
export function nextModel(d, job) {
  const ladder = ladderOf(d);
  const at = job?.model ? ladder.indexOf(job.model) : -1;
  return at >= 0 && at + 1 < ladder.length ? ladder[at + 1] : null;
}

/**
 * When a model other than the one the card asked for made (or is making) the
 * video: {wanted, model, priceUsd}, else null. `wanted` is the first model the
 * harness says failed, else `asked` (null for a card started elsewhere).
 * `priceUsd` is only the job's own price, never one worked out here.
 */
export function videoFallback(job, asked) {
  const model = typeof job?.model === "string" && job.model ? job.model : null;
  if (!model) return null;
  const failed = list(job.previous_failures).find((f) => typeof f?.model === "string" && f.model)?.model;
  const wanted = failed || asked;
  if (!wanted || wanted === model) return null;
  const price = job.price_usd;
  return { wanted, model, priceUsd: typeof price === "number" && Number.isFinite(price) && price >= 0 ? price : null };
}

export const VIDEO_LOAD_MAX_TRIES = 5;
export const VIDEO_LOAD_BUDGET_MS = 60_000;
const MIN_RETRY_MS = 1_000;
const MAX_RETRY_MS = 20_000;

/**
 * How long the player waits before asking for a video that failed to load
 * again: the relay's Retry-After (seconds or an HTTP date) when it sent one,
 * else 2 s, 4 s, 8 s… for the `tries` already made; always 1-20 s.
 */
export function videoRetryDelayMs(tries, retryAfter, now = Date.now()) {
  const text = typeof retryAfter === "string" ? retryAfter.trim() : "";
  const secs = /^\d+$/.test(text) ? Number(text) * 1000 : NaN;
  const date = Number.isNaN(secs) && text ? Date.parse(text) - now : NaN;
  const wanted = Number.isFinite(secs) ? secs : Number.isFinite(date) ? date : 2000 * 2 ** Math.max(0, tries);
  return Math.min(Math.max(wanted, MIN_RETRY_MS), MAX_RETRY_MS);
}
