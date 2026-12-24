/**
 * Guest session helpers — CLIENT + shared.
 * ------------------------------------------------------------------
 * Guests do not share GATEWAY_API_KEY. Studio mints a per-IP LiteLLM
 * key with a short model allowlist and a daily message quota.
 */

"use client";

import nodeServerAxios from "@/lib/auth/node-server-axios";
import { setGuestModelAllowlist } from "@/lib/ai/model-access";

/** Same string as SESSION_KEY_MARKER. Not a gateway credential. */
const SESSION_READY = "session-managed";

/**
 * A guest session the page can keep. The gateway key is never stored,
 * even if an older Studio response still includes one.
 * @param {object|null|undefined} data
 * @returns {{ ready: true, guest: true, models: string[] }|null}
 */
export function guestSessionView(data) {
  if (!data || data.guest !== true) return null;
  const rest = Object.fromEntries(Object.entries(data).filter(([key]) => key !== "apiKey"));
  return { ...rest, ready: true, guest: true, models: Array.isArray(rest.models) ? rest.models : [] };
}

/**
 * The resolved guest session for this page load, and the request that is
 * still resolving it.
 *
 * ⚠️ DE-DUPED BECAUSE THERE ARE NOW TWO CALLERS, NOT ONE.
 * UserInfoFetcher asks on mount; awaitGuestApiKey() below asks again at
 * send time when the first answer has not landed yet. Without this the
 * second caller would mint a second time — harmless (studio is
 * idempotent per IP and hands back the same key) but a wasted round trip
 * on the exact path we are trying to make faster.
 */
let inFlight = null;
let resolved = null;

/**
 * Mint or reuse the guest LiteLLM key for this browser's IP.
 *
 * Safe to call from anywhere: concurrent callers share one request, and
 * a session already resolved in this page load is returned as-is.
 *
 * @returns {Promise<{ ready: true, guest: true, models: string[] }|null>}
 */
export function fetchGuestSession() {
  if (resolved) return Promise.resolve(resolved);
  if (inFlight) return inFlight;
  inFlight = mintGuestSession().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/**
 * Wait until the guest session has minted, then return a readiness marker.
 *
 * ⚠️ WHY A SEND PATH WAITS AT ALL. The guest key is minted by an effect
 * on mount; arriving at /chat?q= from the landing hero auto-sends in
 * that SAME mount, so the first message used to go out with no
 * credential and come back 401 "Guest session not ready" — every time,
 * not intermittently (a network round trip cannot beat a mount effect).
 *
 * ⚠️ BOUNDED. A backend that never answers must not hang the composer
 * forever: on timeout this resolves to "" and the send goes out exactly
 * as it did before, which the route answers honestly.
 *
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<string>} a readiness marker, or "" if the session did not mint
 */
export async function awaitGuestApiKey({ timeoutMs = 6000 } = {}) {
  if (resolved?.ready) return SESSION_READY;
  let timer = null;
  try {
    const session = await Promise.race([
      fetchGuestSession(),
      new Promise((r) => {
        timer = setTimeout(() => r(null), timeoutMs);
      }),
    ]);
    return session?.ready ? SESSION_READY : "";
  } catch {
    return "";
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function mintGuestSession() {
  try {
    const { data } = await nodeServerAxios.post(
      "/proxyllm/guest-session",
      {},
      { skipAuth: true },
    );
    if (Array.isArray(data?.models)) {
      setGuestModelAllowlist(data.models);
    }
    /**
     * ⚠️ remainingMessages / messagesPerDay ARE DELIBERATELY NOT READ
     * (2026-12-15). The guest allowance is credits, rendered by the server
     * (lib/guest/credits-for-request.js); showing this daily count
     * even for a moment put "5 of 5" on screen before "100 of 100".
     */
    const session = guestSessionView(data);
    if (!session) return null;
    // A failed mint must be retried by the next caller, not cached.
    resolved = session;
    return session;
  } catch (err) {
    // Quota exhausted still returns models so the picker can stay locked.
    const body = err?.response?.data;
    if (body?.models) setGuestModelAllowlist(body.models);
    console.error("[guest] Failed to fetch guest session:", err?.message || err);
    return null;
  }
}

