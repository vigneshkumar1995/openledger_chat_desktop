"use client";

/**
 * "Can this account pay for the send that is about to happen?"
 * ------------------------------------------------------------------
 * The arithmetic lives in required-credits.js; this is the part that
 * knows where the two numbers come from and how to read them from an
 * event handler.
 *
 * ⚠️ READ OUTSIDE REACT, BECAUSE THE SEND PATHS ARE NOT RENDERS. The
 * composer's onSubmit is installed by an effect, the dictation path
 * fires from a timer and a media dispatch runs from a click — none of
 * them can call a hook. Same shape as readGuestLimit() in
 * lib/chat/guest-limit-store.js, and for the same reason.
 *
 * ⚠️ IT FAILS OPEN EVERYWHERE. A guest has no balance and a signed-in
 * reader may not have had /users/usage answered yet; either means
 * `unknown`, which every caller treats as "send it". The cost of being
 * wrong the other way is refusing a generation somebody could afford —
 * which is exactly what a unit error here did on 2026-11-21, see
 * required-credits.js. Prices are converted to credits at the usage
 * payload's own credits_per_usd; no rate means `unknown`.
 */

import { creditCheck, guestCreditCheck } from "./required-credits";
import { readGuestLimit } from "@/lib/chat/guest-limit-store";
import { getGuestModelAllowlist } from "@/lib/ai/model-access";
import { knownCreditsRate } from "./credits-rate";
import { usageStore } from "./usage-store";

/**
 * @param {{model: object, options?: object, promptText?: string}} args
 * @returns {{verdict: "short"|"covered"|"unknown", required: number|null,
 *            available: number|null}}
 */
export function readCreditCheck({ model, options, promptText } = {}) {
  /* `usage` is null until the account's own fetch lands, and
     `remaining` may legitimately be absent — creditCheck reads both as
     "unknown" rather than as zero. */
  const usage = usageStore.get();
  return creditCheck({
    model,
    options,
    promptText,
    remaining: usage?.remaining ?? null,
    creditsPerUsd: usage?.creditsPerUsd ?? knownCreditsRate(),
  });
}

/**
 * The GUEST version (2026-12-15): their free credit balance (server-rendered,
 * lib/guest/credits-for-request.js) against this send, with the stricter
 * guest rule — some credits left but fewer than the estimate is "short".
 * See guestCreditCheck in required-credits.js.
 *
 * ⚠️ PRICED AS WHAT WILL RUN. A guest's Auto (and anything unpriced) is
 * served by the guest text model, so that is the price used; the server
 * prices the resolved model the same way and refuses with the same card
 * if this misses (lib/guest/server.js guestCreditsRefusal).
 *
 * @param {{model?: object|null, catalog?: object[], promptText?: string, options?: object}} args
 * @returns {{verdict: "empty"|"short"|"covered"|"unknown", required: number|null,
 *            available: number|null}}
 */
export function readGuestCreditCheck({ model, catalog, promptText, options } = {}) {
  const credits = readGuestLimit().credits;
  return guestCreditCheck({
    model: guestPricedModel(model, catalog),
    options,
    promptText,
    remaining: credits?.remaining ?? null,
    creditsPerUsd: credits?.perUsd ?? null,
  });
}

const hasPrice = (m) => Number(m?.inputCostPerToken) > 0 || Number(m?.outputCostPerToken) > 0;

function guestPricedModel(model, catalog) {
  const allowed = new Set(getGuestModelAllowlist());
  if (model && allowed.has(model.id) && hasPrice(model)) return model;
  return (Array.isArray(catalog) ? catalog : []).find((m) => allowed.has(m.id) && m.kind === "chat" && hasPrice(m)) || null;
}
