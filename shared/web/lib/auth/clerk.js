/**
 * Clerk — the identity provider for social and email sign-in.
 * ------------------------------------------------------------------
 * Reown stays the ONLY wallet provider. Clerk is an identity provider
 * and nothing more: it proves who someone is, we exchange that proof
 * for OUR token at /auth/oauth/exchange, and from there every existing
 * step runs unchanged (lib/auth/session.js → cookie + Redux →
 * UserInfoFetcher → /users/me, plan, usage, catalogue).
 *
 * ⚠️ OUR TOKEN REMAINS THE ONLY SESSION THAT COUNTS. Clerk keeps a
 * session of its own and there is no avoiding that, but nothing in this
 * app may read it as "signed in" — `ethos_user_token` is the single
 * source of truth, exactly as it is for a wallet login. Two systems
 * each believing they own the session is how a reader ends up signed
 * out of one and into the other.
 *
 * ⚠️ WHAT THESE METHODS USED TO BE, BECAUSE IT IS NOT OBVIOUS. Google,
 * Apple, Discord and email OTP were REOWN EMBEDDED WALLETS: each one
 * produced a wallet address and finished through the same SIWE path as
 * a real wallet. They were never OAuth identities here. Moving them to
 * Clerk therefore changes what identifies the account, which is why the
 * backend's mapping of a Clerk identity onto the existing user was
 * confirmed before this was written (2026-11-23).
 */

"use client";

import baseAxios from "./base-axios";
import { tx } from "@/lib/i18n/translate";
import { CLERK_ENABLED as CLERK_CONFIGURED } from "./clerk-config";
import { markReferralSent, referralLoginFields } from "./referral";
import { AFTER_SIGN_IN } from "./after-sign-in";

/**
 * ⚠️ RE-EXPORTED FROM AN IMPORT-FREE MODULE, NOT DEFINED HERE. This
 * file imports base-axios and the referral helpers; defining the flag
 * alongside them meant its value depended on that chain having
 * initialised, and in the production bundle it did not — see the header
 * of ./clerk-config.js for what that broke.
 */
export { CLERK_ENABLED } from "./clerk-config";

/**
 * Where Clerk sends the browser back to after a provider round trip.
 * A dedicated route rather than the current page: Clerk's callback
 * component must own a render, and dropping it into /chat would mount
 * the whole app behind it.
 */
export const CLERK_SSO_CALLBACK = "/sso-callback";

/**
 * Where the reader lands once OUR token exists: /agentic-chat, or the
 * landing page under NEXT_PUBLIC_ENABLE_APP=false. Defined in the
 * import-free ./after-sign-in.js, shared with the landing-page flows.
 */
export const CLERK_AFTER_SIGN_IN = AFTER_SIGN_IN;

/**
 * Trade a Clerk session token for our own.
 *
 * ⚠️ THE PAYLOAD CARRIES THE REAL REFERRAL CODES, NOT EMPTY STRINGS.
 * The brief's example shows `""` for both, but this app captures them
 * from the URL on landing (lib/auth/referral.js) and the WALLET login
 * already sends them — see wallet-session-provider.jsx. Sending blanks
 * here would silently drop attribution for anyone who arrived through
 * an invite link and then signed in with Google.
 *
 * ⚠️ THE CODE IS RELEASED ONLY AFTER THE EXCHANGE RETURNS A TOKEN — see
 * markReferralSent() in ./referral.js. Every failure keeps it.
 *
 * ⚠️ `opl` IS SENT AS THE BRIEF SPECIFIES. Nothing in this codebase
 * produces a value for it, so it goes as the empty string rather than
 * being invented or omitted.
 *
 * @param {string} idToken  the Clerk session token
 * @returns {Promise<string>} our backend token
 * @throws {Error} when the exchange returns no token
 */
export async function exchangeClerkToken(idToken) {
  return (await exchangeClerkTokenDetailed(idToken)).token;
}

/**
 * The same exchange, with what the analytics event needs (2026-11-27).
 *
 *   userId        the backend's `user_id`
 *   isNewUser     the backend's `is_new_user` when it sends a boolean,
 *                 else null — not sent yet (backend change requested)
 *   referralCode  the code THIS request carried. Read here because a
 *                 successful exchange clears it from storage
 *                 (markReferralSent) — afterwards it is gone.
 *
 * @returns {Promise<{ token: string, userId: number | string | null, isNewUser: boolean | null, referralCode: string }>}
 */
export async function exchangeClerkTokenDetailed(idToken) {
  if (!idToken) throw new Error(tx("auth:signInFailed", "Sign-in failed. Please try again."));

  const referral = referralLoginFields();
  const response = await baseAxios.post("/auth/oauth/exchange", {
    id_token: idToken,
    referral_code: referral.referral_code,
    affiliate_referral_code: referral.affiliate_referral_code,
    opl: "",
  });

  /* The same shape the wallet and credential logins read, and the same
     rule: the token comes from the response and nowhere else. */
  const token = response.data?.data?.token;
  if (!token) throw new Error(tx("auth:signInFailed", "Sign-in failed. Please try again."));
  /* ⚠️ ONLY HERE: our backend accepted the exchange. A Clerk sign-in
     that succeeded but whose exchange failed (thrown above) keeps the
     code for the next attempt. */
  markReferralSent(referral);
  const data = response.data?.data || {};
  return {
    token,
    userId: data.user_id ?? null,
    isNewUser: typeof data.is_new_user === "boolean" ? data.is_new_user : null,
    referralCode: referral.referral_code || "",
  };
}

/**
 * Which provider owns this sign-in method.
 * ------------------------------------------------------------------
 * ⚠️ THE BRIEF'S ROUTING TABLE, AS A FUNCTION, SO IT CAN BE TESTED.
 * It was one inline ternary in the login modal, where the only way to
 * check it is to click four tiles in a browser with a Clerk instance
 * configured. The rule it encodes is the whole point of the feature:
 *
 *   Google / Apple / Discord / email OTP -> Clerk
 *   Wallet                               -> Reown
 *
 * ⚠️ AND "CLERK OWNS IT" IS NOT ENOUGH ON ITS OWN. A build with no
 * publishable key must fall back to the AppKit social it has always
 * used, or sign-in breaks for anyone who has not configured Clerk —
 * including CI and the verification harness.
 *
 * @param {{clerk?: string|null, social?: string|null}} provider  a row of PROVIDERS
 * @param {boolean} [enabled]  CLERK_ENABLED; a parameter so it is testable
 * @returns {"clerk"|"appkit-social"|"wallet"}
 */
export function authRouteFor(provider, enabled = CLERK_CONFIGURED) {
  if (provider?.clerk && enabled) return "clerk";
  return provider?.social ? "appkit-social" : "wallet";
}
