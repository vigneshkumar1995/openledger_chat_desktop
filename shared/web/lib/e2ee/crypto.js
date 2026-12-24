/**
 * E2EE wire protocol — client-safe, no secrets, no fetch.
 * ------------------------------------------------------------------
 * Implements NEAR AI Cloud's "v2" encryption protocol exactly:
 * X25519 ECDH + HKDF-SHA256 + XChaCha20-Poly1305.
 * Wire format: [ephemeral_pubkey (32 bytes)][nonce (24 bytes)][ciphertext + tag]
 *
 * ⚠️ API NAMES VERIFIED AGAINST THE ACTUALLY-INSTALLED PACKAGE VERSIONS
 * (@noble/curves, @noble/hashes, @noble/ciphers, all ^2.4.0) — NOT copied
 * blind from NEAR's own docs sample, which was written against an older
 * major and uses names (`edwardsToMontgomeryPub`, bare `/ed25519`
 * import path) that don't exist in what's installed here. Re-verify
 * against each installed noble package's own "exports" map (in its
 * package.json under node_modules) before changing any import path
 * below if these packages are ever upgraded.
 *
 * This module is pure crypto: give it a model's Ed25519 public key (from
 * an attestation report — see attestation.js) and it can encrypt to it /
 * decrypt from it. It knows nothing about HTTP, models, or the model
 * picker — keeps it independently testable.
 */

import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";

const NONCE_BYTES = 24; // XChaCha20's extended nonce, not the 12-byte ChaCha20 one
const EPHEMERAL_PUB_BYTES = 32;
const HKDF_INFO = new TextEncoder().encode("ed25519_encryption"); // NEAR's own protocol constant — must match their server exactly

function hexToBytes(hex) {
  if (hex.length % 2 !== 0) throw new Error("Invalid hex string (odd length).");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function deriveSymmetricKey(sharedSecret) {
  return hkdf(sha256, sharedSecret, undefined, HKDF_INFO, 32);
}

/**
 * A fresh Ed25519 keypair for one E2EE conversation. Throwaway by
 * design (forward secrecy) — never persisted, dies with the tab/convo.
 * @returns {{ publicKeyHex: string, x25519SecretKey: Uint8Array }}
 */
export function generateClientKeypair() {
  const secretKey = ed25519.utils.randomSecretKey();
  const publicKey = ed25519.getPublicKey(secretKey);
  return {
    publicKeyHex: bytesToHex(publicKey),
    // Pre-converted to X25519 now, since decryption needs it in that
    // form every time and conversion is the same call either way.
    x25519SecretKey: ed25519.utils.toMontgomerySecret(secretKey),
  };
}

/**
 * Encrypt plaintext to a recipient's Ed25519 public key (model's, from
 * attestation, or the client's own for symmetry in tests).
 * @param {string} plaintext
 * @param {string} recipientEd25519PubHex
 * @returns {string} hex-encoded [ephemeral_pub][nonce][ciphertext+tag]
 */
export function encryptForRecipient(plaintext, recipientEd25519PubHex) {
  const recipientX25519Pub = ed25519.utils.toMontgomery(hexToBytes(recipientEd25519PubHex));

  const ephemeralSecret = x25519.utils.randomSecretKey();
  const ephemeralPublic = x25519.getPublicKey(ephemeralSecret);
  const sharedSecret = x25519.getSharedSecret(ephemeralSecret, recipientX25519Pub);
  const key = deriveSymmetricKey(sharedSecret);

  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const ciphertext = xchacha20poly1305(key, nonce).encrypt(
    new TextEncoder().encode(plaintext),
  );

  const wire = new Uint8Array(EPHEMERAL_PUB_BYTES + NONCE_BYTES + ciphertext.length);
  wire.set(ephemeralPublic, 0);
  wire.set(nonce, EPHEMERAL_PUB_BYTES);
  wire.set(ciphertext, EPHEMERAL_PUB_BYTES + NONCE_BYTES);
  return bytesToHex(wire);
}

/**
 * Decrypt a hex-encoded wire payload using this client's own X25519
 * secret key (from generateClientKeypair) — used for the model's
 * response, which was encrypted to the client's public key.
 * @param {string} encryptedHex
 * @param {Uint8Array} clientX25519SecretKey
 * @returns {string} plaintext
 */
export function decryptFromWire(encryptedHex, clientX25519SecretKey) {
  const data = hexToBytes(encryptedHex);
  if (data.length < EPHEMERAL_PUB_BYTES + NONCE_BYTES) {
    throw new Error("Encrypted payload too short to be valid.");
  }

  const ephemeralPub = data.slice(0, EPHEMERAL_PUB_BYTES);
  const nonce = data.slice(EPHEMERAL_PUB_BYTES, EPHEMERAL_PUB_BYTES + NONCE_BYTES);
  const ciphertext = data.slice(EPHEMERAL_PUB_BYTES + NONCE_BYTES);

  const sharedSecret = x25519.getSharedSecret(clientX25519SecretKey, ephemeralPub);
  const key = deriveSymmetricKey(sharedSecret);

  const plaintext = xchacha20poly1305(key, nonce).decrypt(ciphertext);
  return new TextDecoder().decode(plaintext);
}
