/**
 * What a model costs, in credits, for the quick-chat picker and info card.
 * ------------------------------------------------------------------
 * Built only from prices the gateway publishes (lib/ai/gateway.js) and
 * Studio's credits_per_usd. Anything unpublished, or no rate yet, is null
 * and the caller shows nothing: users see credits, never dollars.
 */

import { usdToCredits } from "@/lib/agentic-v2/money";

/**
 * Output tokens a token-priced picture is billed at when nothing else is
 * known: the gateway's TYPICAL_IMAGE_OUTPUT_TOKENS (proxyllm
 * litellm/proxy/middleware/media_cost_estimate.py, read 2026-12-10), which
 * it never prices a picture below, so it is a fair "from".
 */
export const TYPICAL_IMAGE_OUTPUT_TOKENS = 1120;
export const TYPICAL_MESSAGE_INPUT_TOKENS = 2000;
export const TYPICAL_MESSAGE_OUTPUT_TOKENS = 500;
const PER_MILLION = 1_000_000;

const price = (value) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);

const pricedEntries = (map) =>
  Object.entries(map && typeof map === "object" ? map : {})
    .map(([label, value]) => [label, price(value)])
    .filter(([, value]) => value !== null);

function imageFromUsd(model) {
  const listed = [price(model.costPerImage), ...pricedEntries(model.imageTierPrices).map(([, usd]) => usd)].filter(
    (usd) => usd !== null,
  );
  if (listed.length) return { usd: Math.min(...listed), from: new Set(listed).size > 1 };
  const perToken = price(model.costPerImageToken);
  return perToken === null ? null : { usd: perToken * TYPICAL_IMAGE_OUTPUT_TOKENS, from: true };
}

/**
 * Per-second video prices, cheapest first: `[{resolution, usd}]`. A flat
 * `output_cost_per_video_per_second` wins over everything (the gateway
 * bills it whatever the size), then the per-resolution tiers, then the
 * flat `output_cost_per_second`.
 */
function videoRatesUsd(model) {
  const flat = price(model.costPerVideoSecond);
  if (flat !== null) return [{ resolution: null, usd: flat }];
  const tiers = pricedEntries(model.videoSecondPrices)
    .map(([resolution, usd]) => ({ resolution, usd }))
    .sort((a, b) => a.usd - b.usd);
  if (tiers.length) return tiers;
  const perSecond = price(model.costPerSecond);
  return perSecond === null ? [] : [{ resolution: null, usd: perSecond }];
}

/**
 * The one-line summary for a picker row, or null.
 * @returns {null
 *   | {kind: "image", credits: number, from: boolean}
 *   | {kind: "video", credits: number, resolution: string|null}
 *   | {kind: "perSecond", credits: number}
 *   | {kind: "perMessage", credits: number}}
 */
export function priceSummary(model, rate) {
  if (!model) return null;
  if (model.kind === "image") {
    const image = imageFromUsd(model);
    const credits = image ? usdToCredits(image.usd, rate) : null;
    return credits === null ? null : { kind: "image", credits, from: image.from };
  }
  if (model.kind === "video") {
    const [cheapest] = videoRatesUsd(model);
    const credits = cheapest ? usdToCredits(cheapest.usd, rate) : null;
    return credits === null ? null : { kind: "video", credits, resolution: cheapest.resolution };
  }
  const perSecond = usdToCredits(price(model.costPerVideoSecond), rate);
  if (perSecond !== null) return { kind: "perSecond", credits: perSecond };
  const tokens = tokenRates(model, rate);
  return tokens.input !== null && tokens.output !== null
    ? { kind: "perMessage", credits: perMessageCredits({ inputPer1M: tokens.input, outputPer1M: tokens.output }) }
    : null;
}

/** Credits for a typical message of TYPICAL_MESSAGE_INPUT_TOKENS in and TYPICAL_MESSAGE_OUTPUT_TOKENS out. */
export function perMessageCredits({ inputPer1M, outputPer1M }) {
  return (TYPICAL_MESSAGE_INPUT_TOKENS * inputPer1M + TYPICAL_MESSAGE_OUTPUT_TOKENS * outputPer1M) / PER_MILLION;
}

/** Credits per 1M input / output tokens, each null when unpublished. */
export function tokenRates(model, rate) {
  const perMillion = (usd) => usdToCredits(price(usd) === null ? null : usd * PER_MILLION, rate);
  return { input: perMillion(model?.inputCostPerToken), output: perMillion(model?.outputCostPerToken) };
}

/** Every per-second video price in credits, cheapest first: `[{resolution, credits}]`, [] when unknown. */
export function videoSecondRows(model, rate) {
  return videoRatesUsd(model || {})
    .map(({ resolution, usd }) => ({ resolution, credits: usdToCredits(usd, rate) }))
    .filter((row) => row.credits !== null);
}
