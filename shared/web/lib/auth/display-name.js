/**
 * Which identity names the signed-in user — EVERYWHERE (2026-12-09): the
 * app sidebar, the landing account menu, the account page and the
 * campaign header. Order set 2026-11-27 for the campaign header; the app
 * surfaces used username -> name -> address and never read `email`, so an
 * email sign-in showed Clerk's user id ("ck_use…lnrc"), which the backend
 * stores in `address`.
 *
 *   1. email       — /users/me's `email` when present, else the address
 *                    the user signed in to Clerk with
 *   2. X handle    — "@handle", ONLY from a linked X account
 *   3. address     — /users/me's `address`, shortened; only when both
 *                    of the above are missing
 *
 * Blank / whitespace values count as missing.
 *
 * ⚠️ THE X HANDLE IS STRICT ON PURPOSE. lib/campaign/x-profile.js falls
 * back to Clerk's `user.username` when there is no X account (the card
 * service wants SOME username); here that would put a non-X name in the
 * X slot, so the handle is read from the X external account alone.
 *
 * ⚠️ NO IMPORTS — pure, so the order can be unit-tested.
 */

const clean = (v) => (typeof v === "string" ? v.trim() : "");

/** "0x1234…abcd" — the header's existing short form. */
export const shortAddress = (a) => {
  const s = clean(a);
  return s ? `${s.slice(0, 6)}…${s.slice(-4)}` : "";
};

/** The Clerk user's sign-in email, or "". */
export function emailFromClerkUser(user) {
  if (!user) return "";
  const primary = clean(user.primaryEmailAddress?.emailAddress);
  if (primary) return primary;
  const list = Array.isArray(user.emailAddresses) ? user.emailAddresses : [];
  for (const e of list) {
    const v = clean(e?.emailAddress);
    if (v) return v;
  }
  return "";
}

/** The linked X account's handle (no "@"), or "" — never Clerk's own username. */
export function xHandleFromClerkUser(user) {
  if (!user) return "";
  const accounts = Array.isArray(user.externalAccounts) ? user.externalAccounts : [];
  const x = accounts.find((a) => /^(oauth_)?(x|twitter)$/i.test(String(a?.provider || "")));
  return clean(x?.username).replace(/^@+/, "");
}

/**
 * @typedef {{ name: string, copy: string, kind: "email" | "x" | "address" | "" }} DisplayIdentity
 *   name — what the row shows; copy — what its Copy button puts on the
 *   clipboard; kind — which of the three it is (labels the button).
 */

/** Nothing to show (or not decided yet). */
const NO_IDENTITY = Object.freeze({ name: "", copy: "", kind: "" });

/**
 * The name AND the text the Copy button copies, from ONE decision.
 *
 * ⚠️ THE BUG (2026-12-13): the account menu showed this name but its Copy
 * button was handed `address` separately, so an email or X sign-in
 * copied the address — for those sign-ins the backend's Clerk user id
 * ("ck_user_…"). Deciding both here is what keeps them the same.
 *
 * Copy is the text shown, except for the address: the row shows it
 * shortened ("0x1234…abcd"), which is useless pasted, so the FULL address
 * is copied. The X handle is copied with its "@", as shown.
 *
 * @param {{ payloadEmail?: string, clerkEmail?: string, xHandle?: string, address?: string }} p
 * @returns {DisplayIdentity}
 */
export function displayIdentity({ payloadEmail, clerkEmail, xHandle, address } = {}) {
  const email = clean(payloadEmail) || clean(clerkEmail);
  if (email) return { name: email, copy: email, kind: "email" };
  const handle = clean(xHandle).replace(/^@+/, "");
  if (handle) return { name: `@${handle}`, copy: `@${handle}`, kind: "x" };
  const full = clean(address);
  if (full) return { name: shortAddress(full), copy: full, kind: "address" };
  return NO_IDENTITY;
}

/**
 * @param {{ payloadEmail?: string, clerkEmail?: string, xHandle?: string, address?: string }} p
 * @returns {string} what the header shows ("" only when all are missing)
 */
export function displayName(p) {
  return displayIdentity(p).name;
}

/** The campaign header's original name for displayName. */
export const campaignDisplayName = displayName;

/**
 * What to show RIGHT NOW (and copy), or NO_IDENTITY for "not decided
 * yet" (the row draws its loading bar and offers no Copy).
 *
 * ⚠️ A PAYLOAD EMAIL NEEDS NO WAIT: it is first in the order, so nothing
 * Clerk could say would change the answer. Only without one does the
 * choice wait for Clerk (`clerkReady`) — deciding earlier paints the
 * address and then swaps it for Clerk's email or X handle (the campaign
 * header's refresh flicker, 2026-11-27).
 *
 * @param {{ payloadEmail?: string, clerkEmail?: string, xHandle?: string, address?: string, clerkReady?: boolean }} p
 * @returns {DisplayIdentity}
 */
export function pickDisplayIdentity({ payloadEmail, clerkEmail, xHandle, address, clerkReady } = {}) {
  if (clean(payloadEmail)) return displayIdentity({ payloadEmail });
  if (!clerkReady) return NO_IDENTITY;
  return displayIdentity({ clerkEmail, xHandle, address });
}

/** Just the name of pickDisplayIdentity; "" while not decided. */
export function pickDisplayName(p) {
  return pickDisplayIdentity(p).name;
}
