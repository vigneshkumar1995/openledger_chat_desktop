/**
 * Brand copy and marks — driven by NEXT_PUBLIC_* env vars so the product
 * name can be changed in one place (.env.local) without hunting string
 * literals.
 *
 * ⚠️ NEXT_PUBLIC_* values are inlined at BUILD time, so the environment
 * that runs `next build` must define them — setting them only at runtime
 * has no effect. The defaults below are therefore the real product name,
 * not placeholders: a pipeline that forgets the vars still ships correct
 * branding.
 *
 * "OpenLedger" elsewhere in the codebase (gateway, auth, SDK samples,
 * chain references) is the VENDOR, not this product, and is deliberately
 * left alone.
 */

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "heyOpen";

export const APP_SHORT_NAME =
  process.env.NEXT_PUBLIC_APP_SHORT_NAME?.trim() || "heyOpen";

/** The title's descriptive half — marketing copy, not a UI string. */
export const APP_TAGLINE =
  process.env.NEXT_PUBLIC_APP_TAGLINE?.trim() ||
  "Private, Uncensored Multi-Model AI by heyOpen";

export const APP_DESCRIPTION =
  process.env.NEXT_PUBLIC_APP_DESCRIPTION?.trim() ||
  "Access leading AI models, agents, image generation, and realtime voice " +
  `with ${APP_NAME}. Private, uncensored AI built with TEE-secured ` +
  "inference and encryption.";

/**
 * What every "get me signed in" control says.
 *
 * ⚠️ ONE CONSTANT, NOT FIVE STRINGS. This label is on the sidebar
 * footer, the sidebar drop-up, the app header and the landing header —
 * four controls that do the same thing and are sometimes on screen
 * together. Typed separately they disagree the first time one is
 * edited, and the disagreement reads as two different actions.
 *
 * Deliberately NOT used by the Network modal or the Token Dashboard's
 * staking card. Those ask for a wallet in order to SIGN something, not
 * to log in, so naming a sign-up would promise something they do not do.
 *
 * ⚠️ THE NAME IS NOW WIDER THAN THE CONSTANT'S OWN NAME. It was
 * "Connect / Login", and before that the controls said "Connect Wallet"
 * — both of which named the MECHANISM. A reader arriving without an
 * account could not tell from either that one was available to them,
 * because neither word says so. "Sign in / Sign up" names the two
 * outcomes instead, and the wallet, Google and email paths behind it
 * are unchanged.
 *
 * The identifier is left as CONNECT_WALLET_LABEL on purpose: renaming
 * it would touch eight call sites for no behavioural gain, and this
 * note is where anyone who greps the old wording will land.
 */
export const CONNECT_WALLET_LABEL = "Sign in / Sign up";

export const APP_GUEST_NAME =
  process.env.NEXT_PUBLIC_APP_GUEST_NAME?.trim() || `${APP_SHORT_NAME} Guest`;

/**
 * Document title for EVERY route.
 *
 * app/layout.js holds the app's only `metadata` export and no page
 * overrides it, so Next inherits this everywhere — changing it here
 * changes every page.
 *
 * Composed rather than a literal so the product name stays defined once,
 * with NEXT_PUBLIC_APP_TITLE as an escape hatch for setting the whole
 * string verbatim.
 *
 * e.g. "OpenChat | Private, Uncensored Multi-Model AI by heyOpen"
 */
export const APP_TITLE =
  process.env.NEXT_PUBLIC_APP_TITLE?.trim() || `${APP_NAME} | ${APP_TAGLINE}`;

/** Reown AppKit metadata description. */
export const APP_WALLET_DESCRIPTION =
  process.env.NEXT_PUBLIC_APP_WALLET_DESCRIPTION?.trim() ||
  `${APP_NAME} AI Assistant`;

/* ---- marks -------------------------------------------------------- *
 * Kept here so a rebrand is one file.
 *
 * Theme-aware brand assets:
 * - Dark theme: heyopen_wordmark_white.svg
 * - Light theme: Heyopen_wordmark_black.svg
 *
 * ⚠️ Render these through <BrandMark> (components/brand-mark.jsx).
 *
 * ⚠️ THE ICON HAS NO PER-THEME VARIANT, AND THAT IS THE BRAND, NOT AN
 * OVERSIGHT. In both supplied wordmarks the mark glyph is the same
 * orange (#f16622) and only the TEXT changes colour between the black
 * and white lockups. So one file serves both themes and the two
 * constants below point at it; orange carries on a light surface and a
 * dark one alike. The older heyopen_icon_mark_white/black.svg pair is
 * left in public/ unreferenced rather than deleted — removing assets is
 * a separate tidy-up, and a stale cached URL should still resolve.
 * ------------------------------------------------------------------- */

export const APP_LOGO_DARK = "/heyopen_wordmark_white.svg";
export const APP_LOGO_LIGHT = "/Heyopen_wordmark_black.svg";
export const APP_ICON_DARK = "/heyopen_icon_mark.svg";
export const APP_ICON_LIGHT = "/heyopen_icon_mark.svg";

/** Full wordmark — expanded sidebar, wide surfaces. */
export const APP_LOGO_SRC =
  process.env.NEXT_PUBLIC_APP_LOGO_SRC?.trim() || APP_LOGO_DARK;

/** Square mark — collapsed rail, modal headers, badges. */
export const APP_ICON_SRC =
  process.env.NEXT_PUBLIC_APP_ICON_SRC?.trim() || APP_ICON_DARK;

/* ---- outbound links ----------------------------------------------- *
 * Home, and HeyOpen's social accounts (user, 2026-12-15).
 *
 * Every social link in the app reads these: the landing footer, the
 * landing JSON-LD (sameAs), the account menu's "Learn More" and the old
 * Pages Router footer. The campaign keeps its own links on purpose.
 *
 * Each one can be changed in .env.local with no code change. The
 * defaults are the official addresses, so a missing variable never
 * drops a link.
 * ------------------------------------------------------------------- */

/**
 * Home.
 *
 * Defaults to the in-app route. Set NEXT_PUBLIC_APP_HOME_URL to an
 * absolute URL and it becomes an external link instead — see
 * isExternalUrl below, which is what decides, so nothing has to be
 * changed in the menu to switch between the two.
 */
export const APP_HOME_URL =
  process.env.NEXT_PUBLIC_APP_HOME_URL?.trim() || "/"; // the landing page; /home redirects there (lib/routing/home-redirect.js)

/** The X profile. */
export const APP_X_URL =
  process.env.NEXT_PUBLIC_APP_X_URL?.trim() || "https://x.com/HeyOpenAI";

/** The Telegram channel. */
export const APP_TELEGRAM_URL =
  process.env.NEXT_PUBLIC_APP_TELEGRAM_URL?.trim() || "https://t.me/heyopen";

/** The Instagram profile. */
export const APP_INSTAGRAM_URL =
  process.env.NEXT_PUBLIC_APP_INSTAGRAM_URL?.trim() ||
  "https://www.instagram.com/heyopen.official";

/** The Discord invite. */
export const APP_DISCORD_URL =
  process.env.NEXT_PUBLIC_APP_DISCORD_URL?.trim() ||
  "https://discord.gg/Xth9Rrg6J";

/** All four, in the order every page shows them. */
export const SOCIAL_URLS = Object.freeze({
  x: APP_X_URL,
  telegram: APP_TELEGRAM_URL,
  instagram: APP_INSTAGRAM_URL,
  discord: APP_DISCORD_URL,
});

/**
 * Does this link leave the app?
 *
 * Protocol-relative ("//host") counts too — it is a real external URL
 * that a naive `startsWith("http")` test would route through the
 * client-side router and break.
 */
export function isExternalUrl(url) {
  return /^([a-z][a-z0-9+.-]*:)?\/\//i.test(String(url || ""));
}

/* ---- referral ----------------------------------------------------- *
 * ⚠️ THESE ARE BUSINESS TERMS, NOT DECORATION. The invite panel states
 * them to the user as a promise ("Give 500 credits, Get 500 credits"),
 * so they live in env rather than as literals in a component: the
 * number shown has to be the number the backend actually grants, and
 * changing it must not require a code change.
 *
 * CREDITS, NOT DOLLARS (user, 2026-12-15). The reward used to be shown
 * as "$10"; it is now a credit count, and there is deliberately no
 * currency setting left, so no surface can put a "$" back in front of it.
 * ------------------------------------------------------------------- */

/** Default reward, in credits, for both sides. */
export const REFERRAL_DEFAULT_CREDITS = 500;

/** A whole, non-negative credit count from an env value, else the default. */
export function parseReferralCredits(raw) {
  const n = Number(String(raw ?? "").trim());
  return String(raw ?? "").trim() !== "" && Number.isInteger(n) && n >= 0 ? n : REFERRAL_DEFAULT_CREDITS;
}

/** Credits the referrer earns. */
export const REFERRAL_GIVE_CREDITS = parseReferralCredits(process.env.NEXT_PUBLIC_REFERRAL_GIVE_CREDITS);

/** Credits the invited friend receives. */
export const REFERRAL_GET_CREDITS = parseReferralCredits(process.env.NEXT_PUBLIC_REFERRAL_GET_CREDITS);

/** A credit count for display: 500 -> "500", 1000 -> "1,000". */
export function referralCredits(n) {
  return Number(n).toLocaleString("en-US");
}
