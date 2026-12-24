/**
 * Where a completed sign-in lands — ONE value for every full sign-in flow.
 * ------------------------------------------------------------------
 * Used by the Clerk round trip (app/sso-callback, lib/auth/use-clerk-social.js:
 * Google, Apple, Discord, X) and by the marketing-site flow
 * (components/auth/landing-auth-flow.jsx). Each of those used to hardcode "/chat" on its
 * own, so changing the destination meant finding them all.
 *
 * Every member goes to Agentic Chat, whatever the plan (a lower plan sees
 * its upgrade prompt there). The in-app sign-in popup deliberately does NOT
 * navigate: signing in mid-task keeps the reader on the page they were on.
 * Logout targets are separate and unchanged.
 *
 * NEXT_PUBLIC_ENABLE_APP=false (waitlist lockdown): back to the landing page.
 *
 * ⚠️ KEEP THIS MODULE'S IMPORTS IMPORT-FREE (see lib/auth/clerk-config.js):
 * lib/feature-flags.js imports nothing. The path is a literal rather than
 * AGENTIC_CHAT_PATH because lib/agentic-chat/constants.js pulls in i18n;
 * lib/auth/__tests__/after-sign-in.test.js keeps the two equal.
 */

import { APP_ENABLED } from "@/lib/feature-flags";

/** The post-sign-in destination when the app is open. */
export const AFTER_SIGN_IN_APP_PATH = "/agentic-chat";

/** Where a completed sign-in lands. */
export const AFTER_SIGN_IN = APP_ENABLED ? AFTER_SIGN_IN_APP_PATH : "/";
