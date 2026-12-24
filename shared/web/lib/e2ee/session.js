/**
 * One E2EE session per model per tab — client-side.
 * ------------------------------------------------------------------
 * Throwaway by design (forward secrecy): each model's keypair and its
 * public key live only in this module's memory, generated fresh on
 * first use, gone on reload. Nothing here is ever persisted — not
 * IndexedDB, not localStorage, not even sessionStorage. That is the
 * literal meaning of "off when the user leaves": there is nothing to
 * clear, because nothing was kept.
 *
 * ⚠️ KEYED BY MODEL, NOT A SINGLE GLOBAL SESSION. There are multiple
 * E2EE deployments (lib/e2ee/constants.js) — reusing one session across
 * all of them would mean encrypting to the wrong model's public key,
 * which fails closed (the model can't decrypt) rather than open, but
 * every call site here still needs the model id explicitly rather than
 * assuming "the" E2EE model the way the original single-model version
 * did.
 */

"use client";

import { fetchModelPublicKey } from "./attestation";
import { generateClientKeypair, encryptForRecipient, decryptFromWire } from "./crypto";
import { lastUserText } from "@/lib/memory/session";

/** gatewayModelId -> Promise<{modelPublicKeyHex, client}> */
const sessions = new Map();

/**
 * @param {string} gatewayModelId
 * @returns {Promise<{modelPublicKeyHex: string, client: {publicKeyHex: string, x25519SecretKey: Uint8Array}}>}
 */
function getSession(gatewayModelId) {
  let sessionPromise = sessions.get(gatewayModelId);
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const modelPublicKeyHex = await fetchModelPublicKey(gatewayModelId);
      const client = generateClientKeypair();
      return { modelPublicKeyHex, client };
    })().catch((err) => {
      // A failed attestation must not poison future attempts — clear the
      // cached promise so the next send retries instead of rethrowing
      // the same stale rejection forever.
      sessions.delete(gatewayModelId);
      throw err;
    });
    sessions.set(gatewayModelId, sessionPromise);
  }
  return sessionPromise;
}

/** Call once, e.g. when an E2EE model is first selected, to surface a
 *  slow/failed attestation before the user has typed anything. */
export function prewarmE2eeSession(gatewayModelId) {
  getSession(gatewayModelId).catch(() => {});
}

/**
 * @param {string} gatewayModelId
 * @param {string} plaintext
 * @returns {Promise<{encryptedContent: string, clientPublicKeyHex: string, modelPublicKeyHex: string}>}
 */
export async function encryptOutgoingMessage(gatewayModelId, plaintext) {
  const { modelPublicKeyHex, client } = await getSession(gatewayModelId);
  return {
    encryptedContent: encryptForRecipient(plaintext, modelPublicKeyHex),
    clientPublicKeyHex: client.publicKeyHex,
    modelPublicKeyHex,
  };
}

/**
 * Extracts the last user message's text (same helper memoriesForSend
 * uses — one place that knows how to read UIMessage.parts) and encrypts
 * it. What `prepareSendMessagesRequest` actually calls — it should never
 * need to know about `parts`/`content` shapes itself.
 * @param {string} gatewayModelId
 * @param {Array} messages - request.messages (UIMessage[])
 * @returns {Promise<{encryptedContent: string, clientPublicKeyHex: string, modelPublicKeyHex: string}>}
 */
export async function encryptLastUserMessage(gatewayModelId, messages) {
  return encryptOutgoingMessage(gatewayModelId, lastUserText(messages));
}

/**
 * @param {string} gatewayModelId
 * @param {string} encryptedHex
 * @returns {Promise<string>} plaintext
 */
export async function decryptIncomingMessage(gatewayModelId, encryptedHex) {
  const { client } = await getSession(gatewayModelId);
  return decryptFromWire(encryptedHex, client.x25519SecretKey);
}

/** Drop one model's session early (e.g. leaving that model) rather than
 *  waiting for a reload. Optional — reload already clears everything. */
export function endE2eeSession(gatewayModelId) {
  sessions.delete(gatewayModelId);
}
