/**
 * Referral codes from a share link, kept until a login delivers them.
 * ------------------------------------------------------------------
 * A visitor arrives on `/?referral_code=…` (and/or
 * `?affiliate_referral_code=…`). The code is saved here, sent with the
 * sign-in request (Clerk's /auth/oauth/exchange, Reown's /auth/login),
 * and then applied once more through POST /users/referral on the node
 * server (components/providers/user-info-fetcher.jsx). Credits are not
 * granted here.
 *
 *   localStorage                  what
 *   referral_code                 the code itself, plain text
 *   referral_code_saved_at        when it was saved (ms)
 *   affiliate_referral_code       the affiliate code, plain text
 *   affiliate_referral_code_saved_at
 *   referral_apply_pending        JSON: the codes a login DELIVERED,
 *                                 waiting for /users/referral
 *
 * ⚠️ localStorage, NOT sessionStorage (changed 2026-11-25). sessionStorage
 * dies with the tab, so a reader who opened the link, closed the tab and
 * signed up later lost the code. Values saved under the old
 * sessionStorage keys are moved over once.
 *
 * ⚠️ AN EMPTY OR MISSING PARAMETER NEVER ERASES A SAVED CODE. A new
 * non-empty code replaces the old one: the most recent link wins.
 *
 * ⚠️ CODES EXPIRE AFTER 30 DAYS. localStorage never forgets on its own;
 * without this a code clicked months ago, or by someone else on a
 * shared computer, would ride along on the next sign-up.
 *
 * ⚠️ CLEARED ONLY WHEN THE BACKEND ACCEPTED THE LOGIN, never because the
 * OAuth provider or the wallet said yes. markReferralSent() is called
 * after a token came back from OUR backend; every failure before that
 * leaves the code where it is, for the next attempt.
 *
 * ⚠️ "SENT" IS NOT "FORGOTTEN". The login delivers the code, but the
 * app has always applied it a second time via /users/referral, and that
 * call runs after the login — sometimes on another page (the X waitlist
 * callback navigates away). So markReferralSent() MOVES the delivered
 * codes to `referral_apply_pending` rather than dropping them; the apply
 * step reads them from there and clears them when it is done.
 *
 * Every storage access is guarded: private mode or blocked site data can
 * throw, and a referral must never be the reason a sign-in fails.
 */

export const REFERRAL_KEY = "referral_code";
export const AFFILIATE_KEY = "affiliate_referral_code";
export const APPLY_PENDING_KEY = "referral_apply_pending";
const SAVED_AT_SUFFIX = "_saved_at";

/** How long a saved code stays usable. */
export const REFERRAL_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Where these lived before 2026-11-25. */
const LEGACY_SESSION_KEYS = {
  [REFERRAL_KEY]: "openledger_referral_code",
  [AFFILIATE_KEY]: "openledger_affiliate_referral_code",
};

function local() {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function read(key) {
  try {
    return local()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    local()?.setItem(key, value);
  } catch {
    /* storage full or blocked: the code is simply not kept */
  }
}

function remove(key) {
  try {
    local()?.removeItem(key);
  } catch {
    /* nothing to do */
  }
}

function save(key, code, now = Date.now()) {
  write(key, code);
  write(key + SAVED_AT_SUFFIX, String(now));
}

function forget(key) {
  remove(key);
  remove(key + SAVED_AT_SUFFIX);
}

/** Move a code left in sessionStorage by an older build, once. */
function migrateLegacy() {
  if (typeof window === "undefined") return;
  for (const [key, legacyKey] of Object.entries(LEGACY_SESSION_KEYS)) {
    try {
      const legacy = window.sessionStorage.getItem(legacyKey)?.trim();
      if (legacy && !read(key)?.trim()) save(key, legacy);
      window.sessionStorage.removeItem(legacyKey);
    } catch {
      /* sessionStorage blocked: nothing to move */
    }
  }
}

/** A saved, unexpired code, or "". Expired codes are removed. */
function readCode(key, now = Date.now()) {
  migrateLegacy();
  const code = read(key)?.trim();
  if (!code) return "";
  const savedAt = Number(read(key + SAVED_AT_SUFFIX));
  if (!Number.isFinite(savedAt) || savedAt <= 0) {
    /* Set by hand (QA, devtools) without a date: start its clock now. */
    write(key + SAVED_AT_SUFFIX, String(now));
    return code;
  }
  if (now - savedAt > REFERRAL_TTL_MS) {
    forget(key);
    return "";
  }
  return code;
}

/**
 * Save `?referral_code=` / `?affiliate_referral_code=` from the current
 * URL. Missing or blank parameters change nothing. Safe to call on
 * every page load.
 */
export function captureReferralCodeFromUrl() {
  if (typeof window === "undefined") return;
  migrateLegacy();
  let params;
  try {
    params = new URLSearchParams(window.location.search);
  } catch {
    return;
  }
  const code = params.get("referral_code")?.trim();
  const affiliateCode = params.get("affiliate_referral_code")?.trim();
  if (code) save(REFERRAL_KEY, code);
  if (affiliateCode) save(AFFILIATE_KEY, affiliateCode);
}

/** The saved referral code, or "" (never null). */
export function getStoredReferralCode() {
  return readCode(REFERRAL_KEY);
}

/** The saved affiliate code, or "" (never null). */
export function getStoredAffiliateReferralCode() {
  return readCode(AFFILIATE_KEY);
}

/**
 * The two fields every sign-in request carries. Missing codes are "",
 * as the backend expects.
 * @returns {{ referral_code: string, affiliate_referral_code: string }}
 */
export function referralLoginFields() {
  captureReferralCodeFromUrl();
  return {
    referral_code: getStoredReferralCode(),
    affiliate_referral_code: getStoredAffiliateReferralCode(),
  };
}

/**
 * The backend accepted a login that carried `sent`. Call ONLY once our
 * backend has returned a token.
 *
 * ⚠️ IT MOVES WHAT WAS SENT, NOT WHAT IS STORED NOW. If a newer link was
 * opened (another tab) while the request was in flight, that newer code
 * was never delivered and stays saved for the next login.
 *
 * @param {{ referral_code?: string, affiliate_referral_code?: string }} sent
 */
export function markReferralSent(sent) {
  const referral = sent?.referral_code?.trim() || "";
  const affiliate = sent?.affiliate_referral_code?.trim() || "";
  if (!referral && !affiliate) return;

  if (referral && read(REFERRAL_KEY)?.trim() === referral) forget(REFERRAL_KEY);
  if (affiliate && read(AFFILIATE_KEY)?.trim() === affiliate) forget(AFFILIATE_KEY);

  write(
    APPLY_PENDING_KEY,
    JSON.stringify({ referral_code: referral, affiliate_referral_code: affiliate, at: Date.now() }),
  );
}

function readApplyPending(now = Date.now()) {
  const raw = read(APPLY_PENDING_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || now - Number(value.at) > REFERRAL_TTL_MS) {
      remove(APPLY_PENDING_KEY);
      return null;
    }
    return {
      referral_code: String(value.referral_code || "").trim(),
      affiliate_referral_code: String(value.affiliate_referral_code || "").trim(),
    };
  } catch {
    remove(APPLY_PENDING_KEY);
    return null;
  }
}

/**
 * What POST /users/referral should apply: the codes a login just
 * delivered, else a code saved while already signed in (a signed-in
 * reader who opens a share link). Fields are "" when absent.
 * @returns {{ referral_code: string, affiliate_referral_code: string }}
 */
export function referralCodesToApply() {
  captureReferralCodeFromUrl();
  const pending = readApplyPending();
  return {
    referral_code: pending?.referral_code || getStoredReferralCode(),
    affiliate_referral_code: pending?.affiliate_referral_code || getStoredAffiliateReferralCode(),
  };
}

/**
 * POST /users/referral settled (applied, or refused as already used /
 * invalid). Drops the pending record and any saved code EQUAL to what
 * was applied; a different, newer code stays for the next login.
 * @param {{ referral_code?: string, affiliate_referral_code?: string }} applied
 */
export function markReferralApplied(applied) {
  remove(APPLY_PENDING_KEY);
  const referral = applied?.referral_code?.trim() || "";
  const affiliate = applied?.affiliate_referral_code?.trim() || "";
  if (referral && read(REFERRAL_KEY)?.trim() === referral) forget(REFERRAL_KEY);
  if (affiliate && read(AFFILIATE_KEY)?.trim() === affiliate) forget(AFFILIATE_KEY);
}

/** Forget every saved and pending referral code. */
export function clearStoredReferralCode() {
  forget(REFERRAL_KEY);
  forget(AFFILIATE_KEY);
  remove(APPLY_PENDING_KEY);
  try {
    if (typeof window !== "undefined") {
      for (const legacyKey of Object.values(LEGACY_SESSION_KEYS)) {
        window.sessionStorage.removeItem(legacyKey);
      }
    }
  } catch {
    /* nothing to do */
  }
}

/**
 * The backend's code for "you cannot use your own referral code",
 * answered by POST /users/referral on the node server.
 */
export const SELF_REFERRAL_ERROR_CODE = 2001;

/**
 * The numeric `error_code` a /users/referral answer carries, or null.
 *
 * ⚠️ BY CODE, NEVER BY STATUS OR MESSAGE TEXT. The HTTP status that comes
 * with 2001 is not specified, and the sentence is the backend's wording
 * to change. Accepts an axios error (body on `.response.data`) or a
 * response body (a 200 can still say `success: false`).
 *
 * @param {unknown} source
 * @returns {number|null}
 */
export function referralErrorCode(source) {
  const body =
    source && typeof source === "object" && "response" in source
      ? source.response?.data
      : source;
  const raw = body && typeof body === "object" ? body.error_code : undefined;
  const code = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  return Number.isFinite(code) ? code : null;
}

/** Did /users/referral refuse because the code is the reader's own? */
export function isSelfReferral(source) {
  return referralErrorCode(source) === SELF_REFERRAL_ERROR_CODE;
}
