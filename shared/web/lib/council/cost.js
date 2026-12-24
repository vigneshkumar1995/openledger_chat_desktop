/**
 * What a council turn (image or text) will cost, BEFORE it runs.
 * ------------------------------------------------------------------
 * ⚠️ WHY THIS EXISTS — THE GATEWAY CANNOT STOP AN OVERSPEND IN TIME.
 *
 * LiteLLM admits a call when `spend < max_budget`; it does not check
 * whether the call it is about to make will cross the line. Measured on
 * a real key with a $0.10 ceiling: at $0.083 spent, a $0.046 image was
 * admitted and the key finished at $0.129 — 29% over. Only the NEXT
 * call was refused.
 *
 * Council makes that worse, because members fire in PARALLEL: all N
 * check `spend < max_budget` at the same instant, all see room, and all
 * are admitted. So the worst case overshoot is an entire council turn —
 * up to ~$0.78 for four premium models.
 *
 * The gateway cannot see the turn, only the call. This module is the
 * only place that knows all N up front, so it is the only place the
 * check can happen.
 */

"use client";

import { isCreditsRate } from "@/lib/billing/credits-rate";

/**
 * Per-image price for a model, or null when the catalogue does not
 * publish one.
 *
 * `costPerImage` is `model_info.output_cost_per_image` as normalised by
 * lib/ai/gateway.js. Around half the image models publish it (the AIML
 * flux family does, at $0.004–$0.195); the OpenAI/Gemini image models
 * are billed per token instead and publish nothing here.
 */
export function imageCostOf(model) {
  const n = Number(model?.costPerImage);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * ⚠️ AN UNPRICED MEMBER IS NOT FREE. Counting it as $0 let a lineup of
 * unpriced premium models pass any balance. These are deliberately HIGH
 * stand-ins, so a missing price makes the check stricter, never looser:
 *
 *   image  $0.20 — just above the dearest published per-image price
 *          ($0.195, AIML flux family).
 *   text   $15 / $60 per million input / output tokens — the top of
 *          the published chat range, applied to the full output cap.
 */
export const FALLBACK_IMAGE_COST = 0.2;
export const FALLBACK_INPUT_COST_PER_TOKEN = 15 / 1_000_000;
export const FALLBACK_OUTPUT_COST_PER_TOKEN = 60 / 1_000_000;

/** A member's answer is capped at this (CHAT_MAX_OUTPUT_TOKENS, app/api/chat/route.js). */
export const MEMBER_MAX_OUTPUT_TOKENS = 8192;
/** The judge's answer cap (JUDGE_MAX_TOKENS, app/api/council/judge/route.js). */
export const JUDGE_MAX_OUTPUT_TOKENS = 5000;
/** System prompt and framing a member is sent besides the conversation. */
const PROMPT_OVERHEAD_TOKENS = 1500;

/** Rough token count of some text (≈4 characters a token), never negative. */
export function estimateTokens(text) {
  return Math.ceil(String(text || "").length / 4);
}

function perToken(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Worst-case price of ONE text answer: the prompt plus the full output
 * cap. Text is billed per token and cannot be priced before it exists,
 * so the cap is the only honest upper bound.
 *
 * @returns {{ cost: number, priced: boolean }}
 */
export function textCostOf(model, { inputTokens = 0, outputTokens = MEMBER_MAX_OUTPUT_TOKENS } = {}) {
  const inRate = perToken(model?.inputCostPerToken);
  const outRate = perToken(model?.outputCostPerToken);
  const priced = inRate !== null && outRate !== null;
  const cost =
    Math.max(0, inputTokens) * (inRate ?? FALLBACK_INPUT_COST_PER_TOKEN) +
    Math.max(0, outputTokens) * (outRate ?? FALLBACK_OUTPUT_COST_PER_TOKEN);
  return { cost, priced };
}

/**
 * Estimated cost of one council turn — image OR text, judge included.
 *
 * `total` already includes the conservative stand-in for every member
 * without a published price (see FALLBACK_*); `unpriced` counts those so
 * the notice can say "at least" rather than "about".
 *
 * @param {object[]} members - catalogue entries, not ids
 * @param {{ kind?: "image"|"chat", inputTokens?: number, judge?: object|null }} [opts]
 * @returns {{ total: number, unpriced: number, exact: boolean, perModel: {id: string, label: string, cost: number|null}[] }}
 */
export function estimateCouncilCost(members, { kind = "image", inputTokens = 0, judge = null } = {}) {
  const perModel = [];
  let total = 0;
  let unpriced = 0;
  const list = members || [];
  const prompt = Math.max(0, Number(inputTokens) || 0) + PROMPT_OVERHEAD_TOKENS;

  for (const m of list) {
    let cost;
    let priced;
    if (kind === "image") {
      const c = imageCostOf(m);
      priced = c !== null;
      cost = priced ? c : FALLBACK_IMAGE_COST;
    } else {
      ({ cost, priced } = textCostOf(m, { inputTokens: prompt }));
    }
    if (!priced) unpriced += 1;
    total += cost;
    perModel.push({ id: m?.id, label: m?.label || m?.id, cost: priced ? cost : null });
  }

  /* The judge reads the question and every member's answer, then writes
     its own; it is billed to the same key in the same turn. */
  if (judge) {
    const judgeInput = prompt + list.length * MEMBER_MAX_OUTPUT_TOKENS;
    const { cost, priced } = textCostOf(judge, {
      inputTokens: judgeInput,
      outputTokens: JUDGE_MAX_OUTPUT_TOKENS,
    });
    if (!priced) unpriced += 1;
    total += cost;
    perModel.push({ id: judge?.id, label: judge?.label || judge?.id, cost: priced ? cost : null });
  }

  return { total, unpriced, exact: unpriced === 0, perModel };
}

/**
 * Can this turn run against the balance we know about?
 *
 * The estimate is USD and the balance is CREDITS, so the two meet only
 * through Studio's rate. Without a usable rate (or balance) the answer is
 * `unknown`, which the caller lets through: the gateway's own refusal then
 * decides, which beats blocking on a guessed rate.
 *
 * @param {{total: number, unpriced: number}} estimate
 * @param {number|null|undefined} remaining - credits, from lib/billing/usage.js
 * @param {number|null|undefined} creditsPerUsd - Studio's rate
 * @returns {{ verdict: "ok"|"insufficient"|"unknown", required: number|null, shortfall: number }}
 *   `required` and `shortfall` are in credits.
 */
export function checkCouncilAffordable(estimate, remaining, creditsPerUsd) {
  const left = Number(remaining);
  const haveBalance = remaining !== null && remaining !== undefined && Number.isFinite(left);
  if (!haveBalance || !isCreditsRate(creditsPerUsd)) {
    return { verdict: "unknown", required: null, shortfall: 0 };
  }
  const required = Number(estimate?.total || 0) * creditsPerUsd;
  if (required > left) return { verdict: "insufficient", required, shortfall: required - left };
  return { verdict: "ok", required, shortfall: 0 };
}

/**
 * The balance to check a turn against, asking the server ONCE when the
 * local snapshot cannot say.
 *
 *   { state: "known", remaining }   a ceiling and what is left of it
 *   { state: "none" }               the server answered: no ceiling
 *                                   (usage with no `remaining`, or no
 *                                   usage at all — a 404)
 *   { state: "failed" }             the server could not be asked
 *
 * `status` is the usage store's: "ready" means the snapshot IS the
 * server's answer, so a null there is "none", not "unknown".
 *
 * @param {{ usage: object|null, status: string }} snapshot
 * @param {() => Promise<object|null>} fetchUsage - lib/billing/usage.js getUsage
 */
export async function resolveRemaining({ usage, status } = {}, fetchUsage) {
  const read = (u) => {
    const n = u?.remaining;
    if (n !== null && n !== undefined && Number.isFinite(Number(n))) {
      return { state: "known", remaining: Number(n), usage: u };
    }
    return { state: "none", usage: u ?? null };
  };
  if (usage) return read(usage);
  if (status === "ready") return { state: "none", usage: null };
  try {
    return read(await fetchUsage());
  } catch {
    return { state: "failed" };
  }
}
