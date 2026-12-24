/**
 * The price check before a quick-chat image or video: ask, decide, remember.
 * ------------------------------------------------------------------
 * The estimate (POST /api/media/estimate) spends one request of the user's
 * rate limit, so an identical request is answered from memory for
 * CACHE_MS. When the check fails the card still shows, priced from the
 * model's catalogue entry (or as "price not available"), so a gateway
 * without the estimate endpoint never skips the confirmation.
 */

import { knownCreditsRate } from "@/lib/billing/credits-rate";
import { usdToCredits } from "@/lib/agentic-v2/money";

const CACHE_MS = 60_000;
const MAX_CACHED = 50;
const cache = new Map();

const credit = (value) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);

/**
 * @returns {Promise<{ok: true, known: boolean, credits: number|null, maxCredits: number|null}
 *   | {ok: false, status: number, code: string|null}>}
 *   `known` is true only when the price is known in credits.
 */
export async function fetchMediaEstimate(request, { fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  const key = JSON.stringify(request);
  const hit = cache.get(key);
  if (hit && now() - hit.at < CACHE_MS) return hit.value;
  let res;
  try {
    res = await fetchImpl("/api/media/estimate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: key,
    });
  } catch {
    return { ok: false, status: 0, code: null };
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) return { ok: false, status: res.status, code: typeof body?.code === "string" ? body.code : null };
  const value = readEstimate(body);
  if (cache.size >= MAX_CACHED) cache.clear();
  cache.set(key, { at: now(), value });
  return value;
}

/** Credits from the route, or from the browser's own rate when the server had none; never dollars. */
function readEstimate(body) {
  const rate = knownCreditsRate();
  const inCredits = (credits, usd) => credit(credits) ?? usdToCredits(credit(usd), rate);
  const maxCredits = body.known === true ? inCredits(body.max_credits, body.max_price_usd) : null;
  const credits = maxCredits === null ? null : inCredits(body.credits, body.price_usd) ?? maxCredits;
  return { ok: true, known: maxCredits !== null, credits, maxCredits };
}

const usd = (value) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);

/** The price from the model's catalogue entry, for when the gateway's estimate is unavailable. */
export function catalogEstimate(model, request, rate = knownCreditsRate()) {
  const unknown = { ok: true, known: false, credits: null, maxCredits: null };
  if (!model || !request) return unknown;
  const perUnit = request.type === "video" ? usd(model.costPerVideoSecond) : usd(model.costPerImage);
  const units = request.type === "video" ? Number(request.seconds) : Number(request.n) || 1;
  const credits = perUnit !== null && Number.isFinite(units) && units > 0 ? usdToCredits(perUnit * units, rate) : null;
  return credits === null ? unknown : { ok: true, known: true, credits, maxCredits: credits };
}

/**
 * What to do with a send once its estimate is in.
 *   proceed  generate now (check failed, or under the auto-approve limit)
 *   short    the balance cannot cover what the gateway would hold
 *   confirm  show the card
 * An unknown balance never refuses, like lib/billing/required-credits.js.
 * @returns {"proceed"|"short"|"confirm"}
 */
export function mediaSendDecision({ estimate, remaining = null, autoUnder = null }) {
  if (!estimate?.ok) return "proceed";
  if (!estimate.known) return "confirm";
  if (typeof remaining === "number" && Number.isFinite(remaining) && estimate.maxCredits > remaining) return "short";
  if (typeof autoUnder === "number" && estimate.maxCredits < autoUnder) return "proceed";
  return "confirm";
}

/** The "don't ask again under N credits" limit offered for a price: the next 1, 2 or 5 step above it. */
export function autoApproveLimitFor(maxCredits) {
  if (typeof maxCredits !== "number" || !Number.isFinite(maxCredits) || maxCredits < 0) return null;
  const steps = [1, 2, 5];
  for (let scale = 1; ; scale *= 10) {
    const step = steps.map((s) => s * scale).find((n) => n > maxCredits);
    if (step !== undefined) return step;
  }
}

const AUTO_KEY = "chat.media_auto_approve_under";

const browserStorage = () => {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
};

const scopedKey = (scope) => `${AUTO_KEY}:${scope}`;

/** This user's auto-approve limit in credits, or null when the card is always shown. */
export function autoApproveUnder(scope, storage = browserStorage()) {
  if (!scope) return null;
  try {
    const n = Number(storage?.getItem(scopedKey(scope)));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function setAutoApproveUnder(scope, limit, storage = browserStorage()) {
  if (!scope) return;
  try {
    if (typeof limit === "number" && Number.isFinite(limit) && limit > 0) storage?.setItem(scopedKey(scope), String(limit));
    else storage?.removeItem(scopedKey(scope));
  } catch {
    return;
  }
}

/** Test hook. */
export function _clearMediaEstimateCache() {
  cache.clear();
}
