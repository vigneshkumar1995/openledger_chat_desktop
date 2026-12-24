/**
 * What a reader is told when an OAuth redirect will not start.
 * ------------------------------------------------------------------
 * ⚠️ A MODULE THAT IMPORTS ONLY `./auth-error`, ON PURPOSE. This lived
 * in `./use-clerk-social.js`, which imports `./clerk` — and that pulls
 * base-axios → axios → cookies-next → the auth-sync and handoff
 * modules. The landing pages are statically prerendered Pages Router
 * routes; importing that chain to render one button would ship the
 * application's whole auth stack to anyone looking at a mountain, and
 * late initialisation across exactly that chain is what once made
 * `CLERK_ENABLED` read as undefined in some importers (see
 * ./clerk-config.js, which was split out for the same reason).
 *
 * ⚠️ ONE VOCABULARY, NOT TWO. The sign-in tiles and the waitlist
 * dialog both read from here. A second copy of these sentences is how
 * the same failure ends up described two different ways.
 */

import { readableAuthError } from "./auth-error";
import { tx } from "@/lib/i18n/translate";

/** "oauth_apple" -> "Apple", "oauth_x" -> "X". */
export function providerName(strategy) {
  const raw = String(strategy || "").replace(/^oauth_/, "");
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : tx("auth:thatProvider", "That provider");
}

/**
 * ⚠️ A PROVIDER THAT IS OFF IS NOT AN ERROR THE READER CAUSED, AND
 * CLERK'S OWN WORDS FOR IT ARE UNUSABLE. Both states were measured
 * against the live instance:
 *
 *   oauth_x       -> "oauth_x does not match one of the allowed values
 *                     for parameter strategy"        (not enabled)
 *   oauth_twitter -> "Misconfigured OAuth provider. Please make sure
 *                     you have set it correctly"     (no credentials)
 *
 * The first is parameter validation for whoever wrote the code; the
 * second is an instruction to whoever administers the instance. Neither
 * tells the person in front of the dialog anything they can act on, and
 * this app's rule is that a provider's raw sentence is never shown (see
 * ./auth-error.js).
 *
 * ⚠️ THE TWO SHARE ONE SENTENCE, DELIBERATELY. "Switched off" and
 * "configured wrongly" are different jobs for us and the same dead end
 * for the reader; splitting them would only invite wording that leaks
 * which of our own settings is missing.
 *
 * ⚠️ IT NAMES THE PROVIDER, because the reader pressed a specific
 * button and "sign-in is unavailable" beside four of them is a worse
 * answer than naming the one that is off.
 */
export function messageForStrategy(strategy, err) {
  const first = err?.errors?.[0];
  const code = String(first?.code || "");
  const raw = String(first?.longMessage || first?.message || err?.message || "");

  if (
    code === "misconfigured_oauth_provider" ||
    /does not match one of the allowed values for parameter strategy/i.test(raw) ||
    /misconfigured oauth provider/i.test(raw)
  ) {
    return tx("auth:providerOff", "{{provider}} sign-in isn’t available right now. Please use another method.", { provider: providerName(strategy) });
  }

  /* Everything else still goes through the one shared reader. */
  return readableAuthError(err);
}
