/**
 * The signed-in user's referral link — fetched once, shared by every
 * surface that shows it.
 * ------------------------------------------------------------------
 * ⚠️ THE ONE PLACE A REFERRAL LINK IS BUILT. The account menu's "Copy
 * referral link" composed its own URL inline; the invite panel would
 * have been a second composition of the same thing, and two places that
 * each decide what a referral link looks like will eventually disagree
 * about it — at which point half the links in the wild carry the wrong
 * shape and nothing fails loudly. `referralLinkFor` below is the only
 * function allowed to answer that question.
 *
 * ⚠️ THE API RETURNS A CODE, NOT A LINK. GET /users/referral answers
 * `{ data: { referral_code } }`, so the URL has to be composed. If the
 * endpoint ever starts returning a ready-made link, `linkFromResponse`
 * prefers it and the composition is skipped — so adopting it later is a
 * change here and nowhere else.
 *
 * Same shape as lib/memory/settings-store.js: a window-pinned singleton,
 * a listener set, and useSyncExternalStore on top. See the note there
 * for why the state is pinned rather than held in module `let`s.
 */

"use client";

import { useSyncExternalStore } from "react";
import nodeServerAxios from "@/lib/auth/node-server-axios";

const STATE_KEY = "__openledgerReferralStore";

function createState() {
  return {
    /** "idle" | "loading" | "ready" | "error" */
    status: "idle",
    code: "",
    link: "",
    error: null,
    inFlight: null,
    listeners: new Set(),
    /**
     * ⚠️ A SEPARATE, REPLACED-ON-CHANGE OBJECT — NOT `state` ITSELF.
     * useSyncExternalStore compares snapshots with Object.is and skips
     * the re-render when they match, so handing it the mutable store
     * object means it NEVER re-renders no matter how often the listeners
     * fire. Measured: the fetch resolved, the listener ran, and the
     * panel sat on "Loading…" forever. publish() below rebuilds this on
     * every change — once per change, not once per render, which is the
     * other way to get this wrong (an infinite loop).
     */
    snapshot: { status: "idle", code: "", link: "", error: null },
  };
}

const state = (() => {
  if (typeof window === "undefined") return createState();
  if (!window[STATE_KEY]) window[STATE_KEY] = createState();
  return window[STATE_KEY];
})();

/** Rebuild the immutable snapshot, then notify. */
function publish() {
  state.snapshot = {
    status: state.status,
    code: state.code,
    link: state.link,
    error: state.error,
  };
  state.listeners.forEach((l) => l());
}

function subscribe(listener) {
  state.listeners.add(listener);
  return () => state.listeners.delete(listener);
}

/**
 * The canonical share URL for a referral code.
 *
 * `/?referral_code=` is the shape lib/auth/referral.js already reads
 * back off the URL at signup (captureReferralCodeFromUrl), so this and
 * that function are two halves of one contract — change one and the
 * other stops recognising the links already shared.
 */
export function referralLinkFor(code) {
  if (!code) return "";
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return `${origin}/?referral_code=${encodeURIComponent(code)}`;
}

/** Prefer a link the server supplied; otherwise compose one. */
function linkFromResponse(data) {
  const given = data?.referral_link || data?.referral_url || data?.link;
  if (typeof given === "string" && given.trim()) return given.trim();
  return referralLinkFor(data?.referral_code);
}

/**
 * Fetch the referral code, once.
 *
 * ⚠️ CALL IT ONLY WHEN SIGNED IN. The endpoint is authenticated; asking
 * as a guest returns 401 and would park the store in `error`, so the
 * guest panel — which has no link to show anyway — never calls it.
 */
export function loadReferral() {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (state.status === "ready") return Promise.resolve(state.link);
  if (state.inFlight) return state.inFlight;

  state.status = "loading";
  state.error = null;
  publish();

  state.inFlight = nodeServerAxios
    .get("/users/referral")
    .then((res) => {
      const data = res?.data?.data;
      state.code = data?.referral_code || "";
      state.link = linkFromResponse(data);
      /**
       * ⚠️ A 200 WITH NO CODE IS NOT SUCCESS. An account that has not
       * been issued one yet answers 200 with an empty payload, and
       * calling that "ready" would render an empty field as if it were
       * a link to share.
       */
      state.status = state.link ? "ready" : "error";
      if (!state.link) state.error = "no-code";
      publish();
      return state.link;
    })
    .catch((err) => {
      state.status = "error";
      state.error = err?.response?.status || "network";
      publish();
      return null;
    })
    .finally(() => {
      state.inFlight = null;
    });

  return state.inFlight;
}

/** Drop the cache — used after a sign-in so the next read is the new user's. */
export function resetReferral() {
  state.status = "idle";
  state.code = "";
  state.link = "";
  state.error = null;
  publish();
}

const getSnapshot = () => state.snapshot;
/** Stable server snapshot — a fresh object here would loop. */
const SERVER_SNAPSHOT = { status: "idle", code: "", link: "", error: null };
const getServerSnapshot = () => SERVER_SNAPSHOT;

/**
 * @returns {{status: string, code: string, link: string, error: unknown}}
 */
export function useReferral() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
