/**
 * Browser → server calls for the memory feature.
 * ------------------------------------------------------------------
 * Both endpoints are thin proxies to the gateway that keep nothing:
 *   /api/memory/embed    text[] -> vector[][]   (transient, like Venice)
 *   /api/memory/extract  window -> fact list
 *
 * The user's proxyllm key rides along in the body, same pattern as
 * /api/chat and /api/improve-prompt.
 */

"use client";

import { getStore } from "@/lib/redux/store";
import { tx } from "@/lib/i18n/translate";

/**
 * The signed-in user's own proxyllm key, or null.
 *
 * ⚠️ THIS IS THE AUTH TEST FOR THE WHOLE MEMORY FEATURE, and it takes
 * BOTH halves because neither one is sufficient on its own.
 *
 * ⚠️ A KEY DOES NOT MEAN AN ACCOUNT. The obvious test — "is there a
 * userApiKey?" — is wrong here, and quietly so. When there is NO
 * authToken, user-info-fetcher.jsx fetches a guest session and
 * dispatches `setUserApiKey({ apiKey, guest: true })`, so a logged-out
 * visitor holds a perfectly real per-IP key. Gating on the key alone
 * would have left this bug exactly where it was found. `authToken` is
 * what distinguishes an account from a guest, and the `guest` flag is
 * what stops a stale guest key being spent after one appears.
 *
 * ⚠️ AND AN ACCOUNT DOES NOT MEAN A KEY. A send in the window after
 * sign-in but before GET /proxyllm/keys/fetch resolves has a token and
 * no key of its own. Letting it through would call the endpoint with no
 * credential, which is the case the routes now answer 401 to, so it
 * waits instead. One send without memory is the cheaper failure.
 */
export function memoryCredential() {
  try {
    const auth = getStore().getState().auth;
    if (!auth?.authToken) return null;
    const entry = auth.userApiKey;
    if (!entry || entry.guest) return null;
    const key = entry.apiKey;
    return typeof key === "string" && key.trim() ? key.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Thrown instead of calling an endpoint that has no credential to send.
 * The automatic paths (retrieval, extraction) swallow it and carry on
 * without memory; the user-initiated ones (adding a memory by hand,
 * uploading a file) surface it, which is why it reads as a sentence.
 */
/* Produced at throw time so it reads in the reader's language. */
const noCredential = () => tx("chat:memory.errors.signIn", "Sign in to use memory.");

/**
 * Embed one or more strings. Returns Float32Array[] (already the fixed
 * VECTOR_DIM width). Throws on transport / gateway error.
 */
export async function embedTexts(inputs) {
  const list = Array.isArray(inputs) ? inputs : [inputs];
  if (list.length === 0) return [];
  /* ⚠️ REFUSED HERE, NOT ONLY IN session.js. The policy gate up there
     is what stops a chat send reaching this point, but this is the one
     function every memory path funnels through — retrieval, extraction,
     manual add, file upload and Agentic Chat's run summaries — so a
     caller added later inherits the rule instead of having to remember
     it. Signed out, the body would otherwise carry either the guest
     session's model-scoped key or nothing at all — and "nothing" makes
     the route fall back to the SERVER's gateway key. */
  const apiKey = memoryCredential();
  if (!apiKey) throw new Error(noCredential());
  const res = await fetch("/api/memory/embed", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input: list, apiKey }),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => res.statusText);
    throw new Error(`embed failed (${res.status}): ${msg.slice(0, 200)}`);
  }
  const json = await res.json();
  return (json.embeddings || []).map((arr) => Float32Array.from(arr));
}

/**
 * Run the extraction model over a conversation window.
 * @param {{ userMessages: string[], assistantMessages: string[],
 *           existing: {id: string, text: string}[] }} payload
 * @returns {Promise<{memories: Array<{action:"add"|"update"|"delete"|"skip", id?:string,
 *           text?:string, importance?:number}>, parseFailed?: boolean}>}
 *          `parseFailed: true` means the model's output never parsed into a
 *          valid array even after the server's one retry - distinct from a
 *          validly empty/"skip" result, so the caller can report the
 *          difference (see lib/memory/store.js's lastExtractionStatus).
 */
export async function extractMemories(payload) {
  const apiKey = memoryCredential();
  if (!apiKey) throw new Error(noCredential());
  const res = await fetch("/api/memory/extract", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, apiKey }),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => res.statusText);
    throw new Error(`extract failed (${res.status}): ${msg.slice(0, 200)}`);
  }
  const json = await res.json();
  return {
    memories: Array.isArray(json.memories) ? json.memories : [],
    parseFailed: Boolean(json.parseFailed),
  };
}

/**
 * Merge new conversation turns into that conversation's running summary.
 * @param {{ title: string, previousSummary: string|null,
 *           newMessages: {role:string, text:string}[] }} payload
 * @returns {Promise<{summary: string, echoFailed?: boolean}>} `summary: ""`
 *          with `echoFailed: true` means the model never produced a usable
 *          summary even after the server's one retry - distinct from a
 *          validly empty "nothing new" result.
 */
export async function summarizeConversation(payload) {
  const apiKey = memoryCredential();
  if (!apiKey) throw new Error(noCredential());
  const res = await fetch("/api/memory/summarize-conversation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, apiKey }),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => res.statusText);
    throw new Error(`summarize failed (${res.status}): ${msg.slice(0, 200)}`);
  }
  const json = await res.json();
  return {
    summary: typeof json.summary === "string" ? json.summary : "",
    echoFailed: Boolean(json.echoFailed),
  };
}
