export const AUTO_MODEL_ID = "auto";
export const GATEWAY_AUTO_POOL_ID = "auto-model";
export const AUTO_PARSES_TOOL_CALLS = true;

export function modelSupportsToolCalls(modelId) {
  if (modelId === GATEWAY_AUTO_POOL_ID) return AUTO_PARSES_TOOL_CALLS;
  return true;
}

export const AUTO_MODEL_ENTRY = {
  id: AUTO_MODEL_ID,
  label: "Auto",
  provider: "OpenLedger",
  description: "Automatically selects the best model for each message",
  kind: "chat",
  transport: "gateway",
  providerModel: AUTO_MODEL_ID,
  auto: true,
  vision: true,
  tools: AUTO_PARSES_TOOL_CALLS,
  maxInputTokens: null,
  costPerVideoSecond: null,
  visibility: ["Private"],
  subscriptionTier: null,
  available: true,
  ready: true,
};

/**
 * Auto's four self-hosted Private image models (generate + edit, censored
 * + uncensored). Here, not in auto-model.js, so browser code can read them
 * without pulling in Auto's server-side classifier.
 *
 * ⚠️ "CENSORED" IS THE ROUTING SIDE, NOT A GUARANTEE. None of the four has
 * a safety filter — qwen-image-2-1 returned a nude image under Auto
 * (2026-12-08, again 2026-12-17) — so none may be shared to the Community
 * Feed (see lib/chat/media-share-gate.js).
 *
 * FLUX.3 Klein replaced Qwen Image 2.1 (2026-12-22). The Qwen pair is no
 * longer picked but still names old messages and saved selections, so it
 * keeps every filterless and mobile rule the new pair has.
 */
export const CENSORED_IMAGE_ID = "flux-3-klein";
export const UNCENSORED_IMAGE_ID = "lustify-v10-krea2";
export const CENSORED_IMAGE_EDIT_ID = "flux-3-klein-edit";
export const UNCENSORED_IMAGE_EDIT_ID = "qwen-image-edit-uncensored";
export const RETIRED_CENSORED_IMAGE_IDS = Object.freeze(["qwen-image-2-1", "qwen-image-2-1-edit"]);
export const PRIVATE_IMAGE_IDS = Object.freeze([
  CENSORED_IMAGE_ID,
  UNCENSORED_IMAGE_ID,
  CENSORED_IMAGE_EDIT_ID,
  UNCENSORED_IMAGE_EDIT_ID,
  ...RETIRED_CENSORED_IMAGE_IDS,
]);

export function isAutoModel(id) {
  return id === AUTO_MODEL_ID;
}
