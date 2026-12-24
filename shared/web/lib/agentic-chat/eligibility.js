/**
 * Who may use Agentic Chat — same stance as lib/council/eligibility.js:
 * client-side gating hides what the plan doesn't cover, the gateway's
 * own per-key budget enforcement is the real enforcement behind it.
 */

import { rankForPlan } from "@/lib/ai/model-access";
import { AGENTIC_CHAT_MIN_PLAN, AGENTIC_V2_MIN_PLAN } from "./constants";

/** Pro and above. */
export function canUseAgenticChat(planId) {
  return rankForPlan(planId) >= rankForPlan(AGENTIC_CHAT_MIN_PLAN);
}

/**
 * Where a signed-in visitor stands on the plan gate:
 * "checking" (not answered yet), "error" (the lookup failed: never shown
 * as "not on Pro", since a restart or a dropped connection says nothing
 * about the plan), "allowed" or "denied".
 */
export function agenticPlanGate(status, displayPlan) {
  if (status === "error") return "error";
  if (status !== "ready") return "checking";
  return canUseAgenticChat(displayPlan) ? "allowed" : "denied";
}

/** Agentic Chat v2 (and its side pages): every plan, signed in. */
export function canUseAgenticV2(planId) {
  return rankForPlan(planId) >= rankForPlan(AGENTIC_V2_MIN_PLAN);
}

/** agenticPlanGate for a v2 page with its own minimum (default: every plan). */
export function agenticV2PlanGate(status, displayPlan, minPlan = AGENTIC_V2_MIN_PLAN) {
  if (status === "error") return "error";
  if (status !== "ready") return "checking";
  return rankForPlan(displayPlan) >= rankForPlan(minPlan) ? "allowed" : "denied";
}
