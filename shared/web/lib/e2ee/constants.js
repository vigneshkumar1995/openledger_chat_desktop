/**
 * E2EE constants — client-safe, no secrets.
 * ------------------------------------------------------------------
 * Single source of truth for every E2EE deployment: proxyllm's
 * model_name (what the picker/route see) mapped to NEAR AI Cloud's own
 * model id (needed only for the attestation report call — proxyllm
 * itself is agnostic to this, it just proxies whatever model string it's
 * given). Keep in sync with proxy_server_config.yaml's *-e2ee entries.
 *
 * ⚠️ THIS FILE IS THE ONLY PLACE THAT DECIDES "IS THIS MODEL E2EE."
 * Before 2026-09-18 this only listed one model (glm-5.3-flash-e2ee) —
 * adding 4 more to the yaml without updating this map meant
 * isE2eeModel() returned false for all of them: the client never
 * encrypted anything and the server fell through to the normal
 * system-prompt+memory+tools path, sending real plaintext to NEAR
 * unencrypted while the UI still labelled the model "E2ee". Adding a
 * new E2EE model to the yaml is NOT complete until it's added here too.
 */

/** proxyllm model_name -> NEAR AI Cloud's own model id (attestation only). */
export const E2EE_MODELS = {
  "glm-5.3-flash-e2ee": "z-ai/glm-5.3-flash",
  "deepseek-v4-flash-e2ee": "deepseek-ai/DeepSeek-V4.1-Flash-1017",
  "qwen3.8-27b-e2ee": "Qwen/Qwen3.8-27B",
  "qwen3.6-35b-e2ee": "Qwen/Qwen3.6-35B-A3B-FP8",
  "qwen3.6-35b": "Qwen/Qwen3.6-35B-A3B-FP8",
  "qwen3-vl-30b-e2ee": "Qwen/Qwen3-VL-30B-A3B-Instruct",
};

/** True when `id` is one of the E2EE models (their key is checked in lib/e2ee/attestation-verify.js). */
export function isE2eeModel(id) {
  return Object.prototype.hasOwnProperty.call(E2EE_MODELS, id);
}

/** proxyllm model_name -> NEAR's own model id, or undefined if not E2EE. */
export function nearModelIdFor(gatewayModelId) {
  return E2EE_MODELS[gatewayModelId];
}
