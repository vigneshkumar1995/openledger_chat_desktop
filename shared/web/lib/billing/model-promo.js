/**
 * Model promo: a DISPLAY-ONLY "50% OFF" for a few models (user, 2026-12-22).
 * ------------------------------------------------------------------
 * ⚠️ NOTHING ABOUT WHAT IS CHARGED CHANGES. The price these models are
 * billed at is the live catalogue price, and that is the price shown as
 * the promo price. The struck-through "original" is that live price
 * times MODEL_PROMO.multiplier, computed for display only. Credit
 * deduction, the "not enough credits" checks (lib/billing/required-
 * credits.js), request totals (components/chat/media-cost-card.jsx), Auto
 * model's price ranking and the gateway price data are all untouched.
 *
 * Switched by NEXT_PUBLIC_MODEL_PROMO_ENABLED: exactly "true" turns it on;
 * unset, "false" or anything else leaves every price display as it was.
 * NEXT_PUBLIC_ because the picker runs in the browser, so it is fixed at
 * build time (Dockerfile ARG; set it in the deploy pipeline and rebuild).
 *
 * To change the promo: edit MODEL_PROMO below (which models, the
 * multiplier, the badge's percent). No prices are stored here.
 *
 * Shown in: the model picker row (components/chat/model-selector.jsx) and
 * the model info hover card (components/chat/model-info-card.jsx), the
 * only two places that show a model's price per image or per second; and
 * the picker's "Offers" tab (lib/ai/model-tabs.js), which lists exactly
 * the models modelPromo() answers for.
 */

/** True when the promo is switched on for this build. */
export function modelPromoEnabled(flag = process.env.NEXT_PUBLIC_MODEL_PROMO_ENABLED) {
  return String(flag ?? "").trim().toLowerCase() === "true";
}

/**
 * The promo: catalogue model ids (exact, as the gateway lists them), the
 * factor the shown "original" price is the live price times, and the
 * percent on the badge.
 */
export const MODEL_PROMO = Object.freeze({
  multiplier: 2,
  percent: 50,
  modelIds: Object.freeze([
    "muse-video-2",
    "kling-v4.0-flash",
    "nano-banana-3",
    "nano-banana-pro",
    "lustify-v10-krea2",
    "lustify-v8",
  ]),
});

/**
 * The promo for one catalogue model, or null when its price shows as
 * usual (switch off, or a model not in MODEL_PROMO.modelIds).
 *
 * @param {{id?: string}|null} model
 * @param {{enabled?: boolean, promo?: typeof MODEL_PROMO}} [opts] overrides for tests
 * @returns {{percent: number, multiplier: number} | null}
 */
export function modelPromo(model, { enabled = modelPromoEnabled(), promo = MODEL_PROMO } = {}) {
  if (!enabled || !model || typeof model.id !== "string") return null;
  if (!promo.modelIds.includes(model.id)) return null;
  return { percent: promo.percent, multiplier: promo.multiplier };
}

/** The struck-through "original": the live credits times the multiplier, or null. */
export function promoOriginalCredits(credits, promo) {
  if (!promo || typeof credits !== "number" || !Number.isFinite(credits) || credits <= 0) return null;
  return credits * promo.multiplier;
}
