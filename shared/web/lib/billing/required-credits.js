/**
 * What this send is about to cost, in credits.
 * ------------------------------------------------------------------
 * Asked for on 2026-11-21: refuse a generation the balance cannot cover
 * BEFORE the request goes out, rather than letting the backend answer
 * 400 and showing a red error strip.
 *
 * ⚠️ IT ANSWERS "I DO NOT KNOW" AND THAT IS THE MOST IMPORTANT THING IT
 * DOES. Measured against the live catalogue on 2026-11-21: 8 of 37 video
 * models and 14 of 59 image models publish no price at all — including
 * every "(Unfiltered)" video model, and Wan 3.0 (Unfiltered) is the one
 * in the report this was written for. A function that returned a number
 * anyway would be inventing it, and the cost of an invented number here
 * is refusing a generation somebody can afford.
 *
 * So `known` is part of the answer, and every caller treats
 * `known: false` as ALLOW. The unpriced models are covered instead by
 * the backend's own refusal, which now carries INSUFFICIENT_CREDITS and
 * renders the same card — see lib/chat/provider-error.js.
 *
 * ⚠️ USD IN, CREDITS OUT, AT STUDIO'S RATE. The catalogue prices in USD
 * and the balance (/users/usage `remaining`) is in credits at Studio's
 * `credits_per_usd` (published on that same response). Comparing the two
 * unconverted let a send through that cost many times the balance.
 *
 * The rate must be Studio's: /stripe/topup-options once supplied a purchase
 * rate (~800/USD) that refused a 73-credit account a $0.80 clip
 * (2026-11-21). Without a rate the answer is `known: false` (allow), and
 * the backend's own refusal still catches a real shortfall.
 */

/**
 * Tokens a text answer is ASSUMED to run to.
 *
 * ⚠️ DELIBERATELY SMALL, AND THE DIRECTION OF THE ERROR IS THE WHOLE
 * REASON. A text answer's real length is not knowable before the model
 * has written it, so this number is a guess whatever it is. Guess high
 * and the check refuses chats the reader could have paid for; guess low
 * and it misses some, which the backend then catches and reports with
 * the same card. One of those is a bug and the other is a smaller net.
 *
 * At a typical 9e-6 per output token this is about $0.0023 — so in
 * practice the text branch only bites when the balance is already at or
 * near zero, which is exactly as much as can be claimed honestly.
 */
const ASSUMED_OUTPUT_TOKENS = 256;

/**
 * Characters per token. The usual rough ratio for English; good enough
 * for a check whose answer is dominated by whether the balance is near
 * zero, and never used to show a number to anyone.
 */
const CHARS_PER_TOKEN = 4;

/** A positive, finite number — or null. Zero is NOT a usable price. */
function price(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** A positive integer from an option the composer keeps as a string. */
function count(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * The USD this send is expected to cost, or null when the catalogue
 * does not price it.
 *
 * Split out from the credits conversion so the "do we know?" question
 * is answered in one place and in one unit (USD).
 */
function expectedUsd({ model, options = {}, promptText = "" }) {
  const kind = model?.kind;

  if (kind === "video") {
    const perSecond = price(model.costPerVideoSecond);
    if (perSecond === null) return null;
    /* The composer keeps durations as strings ("30"); 5 is the floor
       used by lib/ai/generation-options.js when a model publishes no
       list of its own. */
    return perSecond * count(options.seconds, 5);
  }

  if (kind === "image") {
    const perImage = price(model.costPerImage);
    if (perImage === null) return null;
    return perImage * count(options.n, 1);
  }

  /**
   * Text. Both halves are estimates and the comment on
   * ASSUMED_OUTPUT_TOKENS says why that is allowed to be true.
   *
   * ⚠️ THE INPUT HALF COUNTS THE COMPOSER, NOT THE THREAD. The request
   * actually carries the conversation so far, which is larger — so this
   * UNDER-counts on a long chat and the check lets more through than it
   * strictly should. That is the same safe direction as everything else
   * here: a miss is caught by the backend, a false refusal is not
   * caught by anything.
   */
  const inPer = price(model?.inputCostPerToken);
  const outPer = price(model?.outputCostPerToken);
  if (inPer === null && outPer === null) return null;

  const inTokens = Math.ceil(String(promptText || "").length / CHARS_PER_TOKEN);
  return (inPer || 0) * inTokens + (outPer || 0) * ASSUMED_OUTPUT_TOKENS;
}

/**
 * @param {object} args
 * @param {object} args.model          catalogue entry for the selection
 * @param {object} [args.options]      composer options ({seconds, n})
 * @param {string} [args.promptText]   what is about to be sent (text)
 * @param {number|null} [args.creditsPerUsd] Studio's rate (usage `credits_per_usd`)
 * @returns {{credits: number|null, known: boolean}}
 *   `known: false` means DO NOT BLOCK — see the header.
 */
export function requiredCreditsFor({ model, options, promptText, creditsPerUsd } = {}) {
  const usd = model ? expectedUsd({ model, options, promptText }) : null;
  const rateKnown = typeof creditsPerUsd === "number" && Number.isFinite(creditsPerUsd) && creditsPerUsd > 0;
  if (usd === null || !rateKnown) return { credits: null, known: false };
  return { credits: usd * creditsPerUsd, known: true };
}

/**
 * Can this balance cover this send?
 *
 * ⚠️ THREE ANSWERS, NOT TWO, and the callers need all three. "Short" is
 * the only one that blocks; "unknown" and "covered" both proceed, for
 * different reasons that are worth keeping distinguishable in a log or
 * a test.
 *
 * ⚠️ AN UNREADABLE BALANCE IS UNKNOWN, NEVER ZERO. lib/billing/usage.js
 * says in its own header that the live /users/usage payload has never
 * been observed, so `remaining` can legitimately be null or absent.
 * Number(null) is 0, and a zero balance here means "refuse everything" —
 * the same trap that capped every guest after one message when a missing
 * quota header read as 0.
 *
 * ⚠️ A TEXT ESTIMATE IS ROUGH, SO IT BLOCKS ONLY AN EMPTY BALANCE. Images
 * and videos are priced exactly and are short whenever the balance cannot
 * cover them. A priced text send is short at a balance of 0 (balances never
 * go below 0); with some balance left but less than the guess, it is
 * `unknown` and Studio's own refusal decides.
 *
 * @returns {{verdict: "short"|"covered"|"unknown", required: number|null,
 *            available: number|null}}
 */
export function creditCheck({ model, options, promptText, remaining, creditsPerUsd } = {}) {
  const { credits, known } = requiredCreditsFor({ model, options, promptText, creditsPerUsd });
  const available = Number(remaining);
  const haveBalance = remaining !== null && remaining !== undefined && Number.isFinite(available);

  if (!known || !haveBalance) {
    return { verdict: "unknown", required: known ? credits : null, available: haveBalance ? available : null };
  }
  if (available >= credits) return { verdict: "covered", required: credits, available };
  const media = model?.kind === "video" || model?.kind === "image";
  return { verdict: media || available <= 0 ? "short" : "unknown", required: credits, available };
}

/** Exposed for the tests that pin the estimate's shape. */
export const requiredCreditsTestApi = { ASSUMED_OUTPUT_TOKENS, CHARS_PER_TOKEN };

/**
 * Can a GUEST's free credits cover this send? (2026-12-15)
 *
 * ⚠️ STRICTER THAN creditCheck, ON PURPOSE AND FOR GUESTS ONLY. The user
 * asked that a guest with some credits left but fewer than the request is
 * estimated to need is stopped before anything is generated, so here a
 * text estimate DOES block (creditCheck lets it through to Studio). The
 * signed-in rule above is untouched.
 *
 * Four answers:
 *  - "empty"    nothing left (the existing "used all your credits" card)
 *  - "short"    some left, less than the estimate (the "not enough" card)
 *  - "covered"  enough
 *  - "unknown"  no balance, no rate or no price — send, and let the
 *               server's own check (the same function) decide
 *
 * @returns {{verdict: "empty"|"short"|"covered"|"unknown", required: number|null,
 *            available: number|null}}
 */
export function guestCreditCheck({ model, options, promptText, remaining, creditsPerUsd } = {}) {
  const available = Number(remaining);
  const haveBalance = remaining !== null && remaining !== undefined && Number.isFinite(available);
  if (!haveBalance) return { verdict: "unknown", required: null, available: null };
  if (available <= 0) return { verdict: "empty", required: null, available };
  const { credits, known } = requiredCreditsFor({ model, options, promptText, creditsPerUsd });
  if (!known) return { verdict: "unknown", required: null, available };
  return { verdict: available >= credits ? "covered" : "short", required: credits, available };
}
