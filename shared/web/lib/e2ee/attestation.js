/**
 * Client-side attestation fetch — calls OUR OWN route, never NEAR
 * directly (that would need the secret key in the browser). See
 * app/api/e2ee/attestation/route.js.
 */

"use client";

import { AttestationError, newAttestationNonce, verifyModelAttestation } from "./attestation-verify";
import { tx } from "@/lib/i18n/translate";

const pinList = (raw) =>
  String(raw || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * The browser's own pins — the server's E2EE_* names with NEXT_PUBLIC_ in
 * front (see app/api/e2ee/attestation/route.js for what each pins).
 *
 * ⚠️ WITHOUT THESE THE BROWSER ONLY CHECKS BINDING, NOT IDENTITY. The
 * nonce and key are checked against the quote, but the quote's signature
 * to Intel's root is not verified here (no DCAP verifier in the bundle),
 * so the pins are what tie the evidence to a known image. A production
 * build with none set refuses to call any model verified (hasIdentityPin).
 *
 * ⚠️ LITERAL process.env.NEXT_PUBLIC_* READS. Next inlines only literal
 * references at build time; a computed name (process.env[name]) is
 * undefined in the browser and would silently disable every pin.
 */
export function clientAttestationPolicy() {
  return {
    requireGpuEvidence: process.env.NEXT_PUBLIC_E2EE_REQUIRE_GPU_EVIDENCE === "1",
    expectedMrConfigIds: pinList(process.env.NEXT_PUBLIC_E2EE_EXPECTED_MRCONFIGIDS),
    expectedMrtds: pinList(process.env.NEXT_PUBLIC_E2EE_EXPECTED_MRTDS),
    pinnedKeySha256: pinList(process.env.NEXT_PUBLIC_E2EE_PINNED_KEY_SHA256),
  };
}

/** Does the policy tie the evidence to a known image or key (MRTD, MRCONFIGID or key pin)? */
export function hasIdentityPin(policy) {
  return Boolean(policy.expectedMrtds.length || policy.expectedMrConfigIds.length || policy.pinnedKeySha256.length);
}

/**
 * Binding alone proves a key sits in SOME TDX quote, not which software
 * produced it, so production never treats an unpinned model as verified.
 * Development and test builds keep working without pins.
 */
export function pinsMissing(policy, nodeEnv = process.env.NODE_ENV) {
  return nodeEnv === "production" && !hasIdentityPin(policy);
}

const unverified = () => new Error(tx("chat:e2ee.hardwareUnverified", "Could not verify the E2EE model's hardware, so nothing was sent."));

/**
 * ⚠️ THE KEY IS USED ONLY IF THE BROWSER'S OWN CHECK PASSES. A fresh nonce
 * goes with the request, and the evidence that comes back must bind this
 * key and this nonce in the TDX quote (lib/e2ee/attestation-verify.js);
 * otherwise this throws and nothing is encrypted. The server runs the
 * same checks plus the configured pins; the browser adds its own pins
 * when NEXT_PUBLIC_E2EE_* are set (clientAttestationPolicy).
 * @param {string} gatewayModelId - proxyllm model_name, e.g. "glm-5.3-flash-e2ee"
 * @returns {Promise<string>} the model's Ed25519 public key, hex-encoded.
 */
export async function fetchModelPublicKey(gatewayModelId, signal) {
  const policy = clientAttestationPolicy();
  if (pinsMissing(policy)) {
    console.error("[e2ee] No NEXT_PUBLIC_E2EE_EXPECTED_MRTDS / _MRCONFIGIDS / _PINNED_KEY_SHA256 in this build; E2EE models stay unverified.");
    throw unverified();
  }
  const nonce = newAttestationNonce();
  const res = await fetch(
    `/api/e2ee/attestation?model=${encodeURIComponent(gatewayModelId)}&nonce=${nonce}`,
    { signal, cache: "no-store" },
  );
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.modelPublicKeyHex) {
    throw new Error(body?.error || tx("chat:e2ee.unverified", "Could not verify the E2EE model."));
  }
  let checked;
  try {
    checked = verifyModelAttestation(body.attestation, nonce, policy);
  } catch (err) {
    if (err instanceof AttestationError) throw unverified();
    throw err;
  }
  if (checked.publicKeyHex !== String(body.modelPublicKeyHex).toLowerCase()) throw unverified();
  return checked.publicKeyHex;
}
