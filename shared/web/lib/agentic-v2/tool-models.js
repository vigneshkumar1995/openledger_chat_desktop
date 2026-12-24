/**
 * Models a model page may pin (T1 C7). Client + server safe.
 * ------------------------------------------------------------------
 * Only models that ACTUALLY WORK when pinned: the agent service honours a
 * pinned model only when it is already in the run's lane lists
 * (agentic-chat/lanes.py), and tool-page runs are always the standard lane.
 * Ids are the gateway's `model_name` (ProxyLLM config, checked 2026-12-04):
 *
 *   nano-banana-pro   image  standard tti_routes "best"   subscription_tier PRO
 *   seedance-2.5      video  standard t2v / i2v           subscription_tier PRO
 *
 * Deliberately absent (a page naming them fails the catalog test until it
 * is hidden): Claude Sonnet 5 and Grok 4.6 (offered by the gateway but not
 * in the standard lane's lists, so a pin would be ignored), GPT Image 1.5
 * (not offered at all: the gateway has gpt-image-2 and later) and
 * Seedance 2.0 (the lane uses 2.5).
 */

import { rankForPlan } from "@/lib/ai/model-access";

export const TOOL_MODELS = Object.freeze({
  "nano-banana-pro": Object.freeze({ id: "nano-banana-pro", name: "Nano Banana Pro", kind: "image", min_plan: "pro", lanes: Object.freeze(["standard"]) }),
  "seedance-2.5": Object.freeze({ id: "seedance-2.5", name: "Seedance 2.5", kind: "video", min_plan: "pro", lanes: Object.freeze(["standard"]) }),
});

export const toolModelById = (id) => (typeof id === "string" && Object.hasOwn(TOOL_MODELS, id) ? TOOL_MODELS[id] : null);

/**
 * The people-facing name for a model id ("nano-banana-pro" → "Nano Banana
 * Pro"), or null when the list has no name for it. Callers show nothing
 * then: a raw model id never reaches the page.
 */
export const modelDisplayName = (id) => toolModelById(typeof id === "string" ? id.trim().toLowerCase() : id)?.name || null;

/**
 * May this plan run this model in this lane?
 * @returns {{ok:true, model:object} | {ok:false, status:number, code:string, message:string, extra?:object}}
 */
export function checkModelPin(id, plan, lane = "standard") {
  const model = toolModelById(id);
  if (!model) return { ok: false, status: 400, code: "model_not_offered", message: "That model isn't available here." };
  if (!model.lanes.includes(lane)) return { ok: false, status: 403, code: "model_not_allowed", message: "That model can't be used in this chat." };
  if (rankForPlan(plan) < rankForPlan(model.min_plan)) {
    return { ok: false, status: 402, code: "plan_required", message: `${model.name} is available on the Pro plan and above.`, extra: { min_plan: model.min_plan } };
  }
  return { ok: true, model };
}
