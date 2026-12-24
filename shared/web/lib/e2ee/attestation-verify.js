/**
 * Checks on a NEAR AI Cloud model attestation — client-safe, no fetch.
 * ------------------------------------------------------------------
 * ⚠️ THE KEY USED TO BE TAKEN ON TRUST. /api/e2ee/attestation returned
 * model_attestations[0].signing_public_key and the browser encrypted to
 * whatever came back: no nonce, no look at the quote, no check that the
 * key was the one the hardware reported. Now, before a key is used:
 *
 *   1. a fresh 32-byte nonce is sent with the request;
 *   2. the Intel TDX quote is parsed and its report_data must be
 *      [the Ed25519 public key (32 bytes) | the nonce (32 bytes)]
 *      (NEAR's documented layout, docs.near.ai/cloud/verification);
 *   3. request_nonce and the GPU evidence's nonce must equal the nonce;
 *   4. a debug TD is refused (td_attributes bit 0);
 *   5. when the report carries app_compose, MRCONFIGID must be
 *      0x01 || SHA-256(app_compose) || 15 zero bytes;
 *   6. optional pins from config (expected MRCONFIGID / MRTD values, or
 *      SHA-256 fingerprints of allowed keys) must match.
 *
 * ⚠️ WHAT THIS DOES NOT DO (see the route): it does not verify the quote's
 * signature chain to Intel's root (that needs a DCAP verifier such as
 * @phala/dcap-qvl and collateral), and it does not itself ask NVIDIA's
 * NRAS about the GPU evidence. Without the signature chain, a party that
 * can rewrite the whole report can still forge a matching quote; the
 * pins above are what stops that today.
 */

import { sha256 } from "@noble/hashes/sha2.js";

const HEX_RE = /^[0-9a-f]*$/i;
const TDX_TEE_TYPE = 0x81;
const HEADER_BYTES = 48;
const TD10_BODY_BYTES = 584;

export class AttestationError extends Error {
  constructor(reason) {
    super(`attestation rejected: ${reason}`);
    this.name = "AttestationError";
    this.reason = reason;
  }
}

function hexToBytes(hex) {
  const h = String(hex || "").replace(/^0x/i, "");
  if (h.length % 2 !== 0 || !HEX_RE.test(h)) throw new AttestationError("bad_hex");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 32 random bytes as 64 lowercase hex chars. */
export function newAttestationNonce() {
  const b = new Uint8Array(32);
  globalThis.crypto.getRandomValues(b);
  return bytesToHex(b);
}

export const isNonceHex = (s) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);

/**
 * The TD report fields of an Intel TDX quote (v4 or v5, hex).
 * @returns {{version:number, tdAttributes:string, mrtd:string, mrConfigId:string, rtmr:string[], reportData:string}}
 */
export function parseTdxQuote(quoteHex) {
  const q = hexToBytes(quoteHex);
  if (q.length < HEADER_BYTES + TD10_BODY_BYTES) throw new AttestationError("quote_too_short");
  const dv = new DataView(q.buffer, q.byteOffset, q.byteLength);
  const version = dv.getUint16(0, true);
  const teeType = dv.getUint32(4, true);
  if (teeType !== TDX_TEE_TYPE) throw new AttestationError("not_tdx");
  let body;
  if (version === 4) body = HEADER_BYTES;
  else if (version === 5) body = HEADER_BYTES + 6; // body type (u16) + size (u32)
  else throw new AttestationError("quote_version");
  if (q.length < body + TD10_BODY_BYTES) throw new AttestationError("quote_too_short");
  const field = (off, len) => bytesToHex(q.subarray(body + off, body + off + len));
  return {
    version,
    tdAttributes: field(120, 8),
    mrtd: field(136, 48),
    mrConfigId: field(184, 48),
    rtmr: [field(328, 48), field(376, 48), field(424, 48), field(472, 48)],
    reportData: field(520, 64),
  };
}

function parseMaybeJson(v) {
  if (typeof v !== "string") return v && typeof v === "object" ? v : null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

/** The raw app_compose string from info.tcb_info (an object or a JSON string). */
function appComposeOf(entry) {
  const info = parseMaybeJson(entry?.info);
  const tcb = parseMaybeJson(info?.tcb_info);
  return typeof tcb?.app_compose === "string" ? tcb.app_compose : null;
}

const lowerList = (list) => (Array.isArray(list) ? list : []).map((s) => String(s).trim().toLowerCase()).filter(Boolean);

/**
 * Check one model_attestations[] entry against the nonce that was sent.
 * Throws AttestationError; returns {publicKeyHex, quote, checks} when it passes.
 *
 * @param {object} entry   one model_attestations[] entry
 * @param {string} nonceHex the 64-hex nonce sent with the request
 * @param {{requireGpuEvidence?: boolean, expectedMrConfigIds?: string[], expectedMrtds?: string[], pinnedKeySha256?: string[]}} [policy]
 */
export function verifyModelAttestation(entry, nonceHex, policy = {}) {
  if (!entry || typeof entry !== "object") throw new AttestationError("no_entry");
  if (!isNonceHex(nonceHex)) throw new AttestationError("bad_nonce");
  if (entry.signing_algo && String(entry.signing_algo).toLowerCase() !== "ed25519") throw new AttestationError("signing_algo");
  const publicKeyHex = String(entry.signing_public_key || "").replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(publicKeyHex)) throw new AttestationError("bad_public_key");
  if (entry.request_nonce != null && String(entry.request_nonce).toLowerCase() !== nonceHex) throw new AttestationError("nonce_mismatch");
  if (!entry.intel_quote) throw new AttestationError("no_quote");

  const quote = parseTdxQuote(entry.intel_quote);
  if (quote.reportData.slice(0, 64) !== publicKeyHex) throw new AttestationError("key_not_in_quote");
  if (quote.reportData.slice(64, 128) !== nonceHex) throw new AttestationError("nonce_not_in_quote");
  if (parseInt(quote.tdAttributes.slice(0, 2), 16) & 1) throw new AttestationError("debug_td");

  const gpu = parseMaybeJson(entry.nvidia_payload);
  if (gpu) {
    if (String(gpu.nonce || "").toLowerCase() !== nonceHex) throw new AttestationError("gpu_nonce_mismatch");
  } else if (policy.requireGpuEvidence) {
    throw new AttestationError("no_gpu_evidence");
  }

  const compose = appComposeOf(entry);
  if (compose !== null) {
    const expected = `01${bytesToHex(sha256(new TextEncoder().encode(compose)))}${"00".repeat(15)}`;
    if (quote.mrConfigId !== expected) throw new AttestationError("compose_mismatch");
  }

  const mrConfigIds = lowerList(policy.expectedMrConfigIds);
  if (mrConfigIds.length && !mrConfigIds.includes(quote.mrConfigId)) throw new AttestationError("mrconfigid_not_pinned");
  const mrtds = lowerList(policy.expectedMrtds);
  if (mrtds.length && !mrtds.includes(quote.mrtd)) throw new AttestationError("mrtd_not_pinned");
  const keyPins = lowerList(policy.pinnedKeySha256);
  if (keyPins.length && !keyPins.includes(bytesToHex(sha256(hexToBytes(publicKeyHex))))) throw new AttestationError("key_not_pinned");

  return {
    publicKeyHex,
    quote,
    checks: {
      nonce: true,
      keyBoundInQuote: true,
      gpuNonce: Boolean(gpu),
      composeHash: compose !== null,
      pinned: Boolean(mrConfigIds.length || mrtds.length || keyPins.length),
      quoteSignature: false,
    },
  };
}

/**
 * The first entry of a report that passes, or throws the first entry's reason.
 * (NEAR has no model field in an entry; the request names the model.)
 */
export function pickVerifiedAttestation(report, nonceHex, policy) {
  const entries = Array.isArray(report?.model_attestations) ? report.model_attestations : [];
  if (!entries.length) throw new AttestationError("no_model_attestations");
  let first = null;
  for (const entry of entries) {
    try {
      return { entry, ...verifyModelAttestation(entry, nonceHex, policy) };
    } catch (err) {
      first ??= err;
    }
  }
  throw first;
}
