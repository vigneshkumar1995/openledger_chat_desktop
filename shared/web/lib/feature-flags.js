/**
 * Deployment feature flags, in one place.
 * ------------------------------------------------------------------
 * NEXT_PUBLIC_*, so both routers (the landing pages and the app) and
 * client components can read them. They are inlined at BUILD time: a
 * change needs a rebuild or a dev-server restart, not just a reload.
 *
 * ⚠️ ONLY THE LITERAL "false" TURNS A FLAG OFF. Unset means enabled, so a
 * deployment that has never heard of these variables behaves exactly as
 * it did before they existed.
 */

/** The application (/chat, /compare). Off → the landing site does not link into it. */
export const APP_ENABLED = process.env.NEXT_PUBLIC_ENABLE_APP !== "false";

/** The /campaign page. */
export const CAMPAIGN_ENABLED = process.env.NEXT_PUBLIC_ENABLE_CAMPAIGN !== "false";

/**
 * The "Connect your X account" popup on /campaign (2026-11-27).
 *
 * ⚠️ OFF UNLESS EXACTLY "true" — the OPPOSITE default of the flags above,
 * on purpose: the backend's X-verification API does not exist yet, and
 * production must not show a button that cannot do anything. Turn it on
 * once lib/campaign/x-connect.js is wired to that API.
 */
export const X_CONNECT_ENABLED = process.env.NEXT_PUBLIC_ENABLE_X_CONNECT === "true";

/**
 * The "AI Tools" section in the app sidebar (components/tools-hub/shell/sidebar-tools.jsx).
 * The /ai-tools pages themselves stay public either way: they are indexed URLs.
 */
export const AI_TOOLS_HUB_ENABLED = process.env.NEXT_PUBLIC_AI_TOOLS_HUB !== "false";
