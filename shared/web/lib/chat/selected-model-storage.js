"use client";

/**
 * The last model the reader chose, per account.
 * ------------------------------------------------------------------
 * ⚠️ WHY THIS EXISTS: `currentModel` in model-store.js is a module
 * variable, so a refresh put everyone back on the default. Nothing was
 * remembering the choice at all.
 *
 * ⚠️ NAMESPACED LIKE recent-models-store AND favourites-store, and for
 * the same reason: one browser can serve more than one account. A
 * single slot would hand the next person the previous person's model —
 * possibly one their plan cannot run, which then fails at send time
 * for a choice they never made. "guest" is its own bucket, so a model
 * picked while signed out does not follow someone into their account.
 *
 * ⚠️ IT STORES AN ID, NOT A MODEL. What that id resolves to is the
 * catalogue's business, and the catalogue changes: models are removed,
 * plans change, a privacy level narrows the list. reconcileSelection
 * checks the restored id against `usable` and drops it silently when it
 * no longer qualifies — see restoreSelectedModel there.
 */

const isBrowser = () => typeof window !== "undefined";
const keyFor = (ns) => `ethos:selectedmodel:${ns}`;

let namespace = "guest";

/** Point the store at an account (or back at "guest"). */
export function setSelectedModelUser(userKey) {
  namespace = userKey || "guest";
}

/** The id saved for the current account, or null. */
export function readSelectedModel() {
  if (!isBrowser()) return null;
  try {
    const id = localStorage.getItem(keyFor(namespace));
    return typeof id === "string" && id ? id : null;
  } catch {
    return null; // storage blocked (private window, cleared site data)
  }
}

/** Remember this id for the current account. */
export function writeSelectedModel(id) {
  if (!isBrowser()) return;
  try {
    if (typeof id === "string" && id) localStorage.setItem(keyFor(namespace), id);
    else localStorage.removeItem(keyFor(namespace));
  } catch {
    /* storage may be unavailable or full — never fatal to a selection */
  }
}
