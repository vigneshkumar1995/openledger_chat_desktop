/**
 * Google Tag Manager — the container and its on/off switch (2026-11-27,
 * "HeyOpen Tracking Request for Developers").
 *
 * One container for the marketing site (pages/_document.js) and the app
 * (app/layout.js). GA4 runs INSIDE GTM — never add a separate
 * gtag/js?id=G-… script, it double-counts.
 *
 * ⚠️ ON UNLESS NEXT_PUBLIC_ENABLE_GTM=false — the convention of
 * lib/feature-flags.js. Production needs no new variable (the landing
 * has loaded GTM all along); dev and staging set it to "false" so test
 * traffic stays out of marketing's GA4. Baked at build time.
 *
 * ⚠️ GTM_INLINE IS MARKETING'S SNIPPET, UNCHANGED. It is not GTM's stock
 * install (no `gtm.start` push); that was raised with them, not "fixed"
 * here.
 *
 * ⚠️ NO IMPORTS — read by pages/_document.js and app/layout.js.
 */

export const GTM_ID = "GTM-PZTZQ7JH";

export const GTM_ENABLED = process.env.NEXT_PUBLIC_ENABLE_GTM !== "false";

export const GTM_SRC = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;

export const GTM_INLINE = `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());`;
