/**
 * Maps run failures to what the workspace does: open a sheet (sign in,
 * upgrade, credits) or show a banner with friendly copy.
 * Failure: {kind: "sign_in"|"upgrade"|"credits"|"banner", code, message?}
 *
 * The copy is put into words (tx) when a failure is made, which is always
 * in the browser after a run starts, so it is in the reader's language.
 */

import { msg } from "@/lib/i18n/msg";
import { tx } from "@/lib/i18n/translate";

export const GATE_KINDS = Object.freeze(new Set(["sign_in", "upgrade", "credits", "age", "mature"]));

const MESSAGES = Object.freeze({
  refused: msg("tools:errors.refused", "The model declined this request. Try rewording it or using a different picture."),
  upstream_failed: msg("tools:errors.upstreamFailed", "The service couldn't finish this one. Try again in a moment."),
  timeout: msg("tools:errors.timeout", "This took too long and was stopped. Try again, or make the request smaller."),
  invalid_input: msg("tools:errors.invalidInput", "Some of the inputs need a fix. Check them and try again."),
  unknown_tool: msg("tools:errors.unknownTool", "This tool isn't available right now."),
  too_large: msg("tools:errors.tooLarge", "That file is too large for this tool. Try a smaller one."),
  rate_limited: msg("tools:errors.rateLimited", "You're going a little fast. Wait a moment and try again."),
  unavailable: msg("tools:errors.unavailable", "This tool is busy or offline right now. Try again in a minute."),
  offline: msg("tools:errors.offline", "You seem to be offline. Check your connection and try again."),
  dropped: msg("tools:errors.dropped", "The connection dropped before the result finished. Try again."),
  stopped_early: msg("tools:errors.stoppedEarly", "The result stopped before it finished. Try again."),
  generic: msg("tools:errors.generic", "Something went wrong. Try again."),
});

/** The friendly sentence for a code, in the reader's language; undefined for a code without one. */
const copyFor = (code) => {
  const m = Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : null;
  return m ? tx(m.key, m.defaultValue) : undefined;
};
const GENERIC = () => copyFor("generic");

const STATUS_CODES = Object.freeze({ 404: "unknown_tool", 413: "too_large", 422: "invalid_input", 429: "rate_limited", 503: "unavailable" });

/** Our own server's message for invalid input is shown as is when it is short and plain. */
const usable = (message) => typeof message === "string" && message.trim().length > 0 && message.length <= 200;

export const banner = (code, message) => ({ kind: "banner", code, message: message ?? copyFor(code) ?? GENERIC() });

/** Friendly copy for an `error` run event or a failed job. */
export function streamErrorCopy(code, message) {
  if (code === "invalid_input" && usable(message)) return message;
  return copyFor(code) ?? GENERIC();
}

/** A non-2xx response from POST /api/tools/{slug}/run as a Failure. */
export function failureFromStatus(status, body) {
  const code = body?.error?.code;
  if (status === 401) return { kind: "sign_in", code: "sign_in_required" };
  if (status === 402) return code === "no_credits" ? { kind: "credits", code } : { kind: "upgrade", code: "upgrade_required" };
  if (status === 403 && code === "adult_not_allowed") return { kind: "age", code };
  if (status === 403 && code === "mature_off") return { kind: "mature", code };
  if (status === 403 && code === "not_available_on_mobile") return banner(code, usable(body.error.message) ? body.error.message : GENERIC());
  const known = STATUS_CODES[status];
  if (known === "invalid_input") return banner(known, usable(body?.error?.message) ? body.error.message : copyFor("invalid_input"));
  return banner(known ?? "generic");
}

export async function failureFromResponse(res) {
  const body = await res.json().catch(() => null);
  return failureFromStatus(res.status, body);
}

/** The failure an in-stream `error` event stands for (no_credits opens the credits sheet). */
export function failureFromEvent(event) {
  if (event.code === "no_credits") return { kind: "credits", code: "no_credits" };
  if (event.code === "upgrade_required") return { kind: "upgrade", code: "upgrade_required" };
  return banner(event.code, streamErrorCopy(event.code, event.message));
}
