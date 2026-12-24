/**
 * Any error → one short plain-English sentence for the screen — pure.
 * ------------------------------------------------------------------
 * Errors reach the UI from the BFF ({code, message}), from Studio, from
 * fetch itself, and from our own code. Some of those carry text meant for
 * logs ("request failed (502)", "no video id", a server code, a tool
 * name). Every place that shows an error passes it through here, so the
 * reader only ever sees:
 *
 *   offline     "You seem to be offline. Check your connection and try again."
 *   busy        "This is busy right now. Wait a moment and try again."
 *   limit       "You've reached your limit for now. Check your plan or try again later."
 *   not found   "That couldn't be found. It may have been deleted."
 *   signed out  "Sign in again to continue."
 *   otherwise   the given fallback, or "Something went wrong. Try again."
 *
 * A BFF refusal (4xx) whose message is already a plain sentence is kept,
 * since those are written for people ("That model can't answer in this
 * conversation."). Anything that looks technical is never shown.
 */

import { guardText } from "./display-guard";
import { mentionsVendor } from "@/lib/chat/redact-vendor";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";

/* The exported constants stay English: they are the reference copy (and
   tests compare against them). What the reader sees goes through the
   say*() functions below, translated when the error is shown. */
export const GENERIC_ERROR = "Something went wrong. Try again.";
export const OFFLINE_ERROR = "You seem to be offline. Check your connection and try again.";
export const BUSY_ERROR = "This is busy right now. Wait a moment and try again.";
export const LIMIT_ERROR = "You've reached your limit for now. Check your plan or try again later.";
export const NOT_FOUND_ERROR = "That couldn't be found. It may have been deleted.";
export const SIGNED_OUT_ERROR = "Sign in again to continue.";

const sayGeneric = () => tx("agents:lib.friendlyError.generic", "Something went wrong. Try again.");
const sayOffline = () => tx("agents:lib.friendlyError.offline", "You seem to be offline. Check your connection and try again.");
const sayBusy = () => tx("agents:lib.friendlyError.busy", "This is busy right now. Wait a moment and try again.");
const sayLimit = () => tx("agents:lib.friendlyError.limit", "You've reached your limit for now. Check your plan or try again later.");
const sayNotFound = () => tx("agents:lib.friendlyError.notFound", "That couldn't be found. It may have been deleted.");
const saySignedOut = () => tx("agents:lib.friendlyError.signedOut", "Sign in again to continue.");

const BUSY_CODES = new Set([
  "user_busy",
  "thread_busy",
  "rate_limited",
  "overloaded",
  "busy",
  "run_active",
  "no_gateway_key",
  "studio_unavailable",
  "agent_unavailable",
  "trial_unavailable",
  "studio_unconfigured",
]);
const LIMIT_CODES = new Set(["guest_limit", "no_credits", "upgrade_required", "limit_reached", "quota_exceeded", "daily_limit", "allowance_exhausted"]);
const NOT_FOUND_CODES = new Set(["not_found", "thread_not_found", "project_not_found", "assistant_not_found", "gone"]);

const TOO_LARGE = msg("agents:lib.friendlyError.code.tooLarge", "That's too large to send. Try fewer or smaller pictures or files.");

/**
 * A specific sentence per server code, for when the server's own message
 * isn't one (a code alone, or text meant for logs).
 */
const CODE_MSG = Object.freeze({
  too_large: TOO_LARGE,
  body_too_large: TOO_LARGE,
  message_too_large: TOO_LARGE,
  invalid_json: msg("agents:lib.friendlyError.code.invalidJson", "That request couldn't be read. Refresh the page and try again."),
  file_too_large: msg("agents:lib.friendlyError.code.fileTooLarge", "That file is too large to upload."),
  empty_file: msg("agents:lib.friendlyError.code.emptyFile", "That file is empty."),
  unsupported_file: msg("agents:lib.friendlyError.code.unsupportedFile", "That type of file isn't supported."),
  unsupported_image: msg("agents:lib.friendlyError.code.unsupportedImage", "This kind of picture isn't supported. Use a JPEG or PNG."),
  unsupported_video: msg("agents:lib.friendlyError.code.unsupportedVideo", "This isn't a video we can use. Upload an MP4, MOV or WebM video."),
  file_type_mismatch: msg("agents:lib.friendlyError.code.fileTypeMismatch", "That file's contents don't match its type. It may be damaged or saved in another format."),
  password_protected: msg("agents:lib.friendlyError.code.passwordProtected", "That file is password-protected. Remove the password and upload it again."),
  file_unreadable: msg("agents:lib.friendlyError.code.fileUnreadable", "That file couldn't be read."),
  upload_quota: msg("agents:lib.friendlyError.code.uploadQuota", "You've reached the upload limit for now. Try again later."),
  video_refused: msg("agents:lib.friendlyError.code.videoRefused", "This video can't be made from that description. Try changing it."),
  video_not_found: msg("agents:lib.friendlyError.code.videoNotFound", "This video is no longer available."),
  video_in_progress: msg("agents:lib.friendlyError.code.videoInProgress", "This video is already starting. It will appear in a moment."),
  uncensored_not_shareable: msg("agents:lib.friendlyError.code.uncensoredNotShareable", "Private chats can't be shared."),
  driver_not_allowed: msg("agents:lib.friendlyError.code.driverNotAllowed", "That model can't answer in this conversation."),
  price_changed: msg("agents:lib.friendlyError.code.priceChanged", "The price changed. Check it and approve again."),
  expired: msg("agents:lib.friendlyError.code.expired", "This request expired. Ask again."),
  approval_not_found: msg("agents:lib.friendlyError.code.approvalNotFound", "This request is no longer available."),
  thread_not_found: msg("agents:lib.friendlyError.code.threadNotFound", "That conversation no longer exists."),
  run_not_found: msg("agents:lib.friendlyError.code.runNotFound", "That answer is no longer available."),
  connector_unavailable: msg("agents:lib.friendlyError.code.connectorUnavailable", "This connector isn't available yet."),
  sensitive: msg("agents:lib.friendlyError.code.sensitive", "That looks like private information, so it won't be saved."),
  timeout: msg("agents:lib.friendlyError.code.timeout", "This took too long and was stopped. Try again."),
  export_cooldown: msg("agents:lib.friendlyError.code.exportCooldown", "You can export your data once a day. Try again tomorrow."),
});

/** The English of each code's sentence (reference copy; shown text is translated). */
export const CODE_TEXT = Object.freeze(Object.fromEntries(Object.entries(CODE_MSG).map(([code, m]) => [code, m.defaultValue])));

/** Looks like something written for a person, not a log line. */
export function isPlainSentence(text) {
  const t = String(text || "").trim();
  if (t.length < 3 || t.length > 240) return false;
  // A sentence starts with a capital (any cased script: É, Á…), opening
  // punctuation (¿ ¡ 「), or a letter of a script without case (Korean,
  // Japanese, Chinese) — translated server messages must survive this.
  if (!/^(?:\p{Lu}|["'“¿¡「]|[\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}])/u.test(t)) return false;
  if (/[A-Za-z0-9]_[A-Za-z0-9]/.test(t)) return false; // snake_case ids and codes
  if (/\b[a-z]+[A-Z][A-Za-z]*\b/.test(t)) return false; // camelCase identifiers
  if (/[{}<>=`[\]\\|]/.test(t)) return false; // code-ish punctuation
  if (/\(\s*\d{3}\s*\)|\b[45]\d\d\b/.test(t)) return false; // HTTP statuses
  if (/\b(request failed|failed to fetch|undefined|null|NaN|exception|stack|traceback|status code|http|json|api)\b/i.test(t)) return false;
  if (/:\/\//.test(t)) return false; // URLs and storage keys (s3://…)
  if (/\b[A-Z][A-Z0-9_]{3,}:/.test(t)) return false; // ENOENT:, ECONNRESET: and other error codes
  if (/^[A-Za-z]*(?:Error|Exception)\b/.test(t)) return false; // "Error: …", "RangeError …"
  if (mentionsVendor(t)) return false; // names a vendor behind the gateway
  return guardText(t) === t; // no tool names, no credentials
}

function isOffline(err) {
  if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) return true;
  if (err?.name === "TypeError" && /fetch|network|load failed/i.test(String(err?.message || ""))) return true;
  return err?.status === 0 && err?.code == null;
}

/**
 * @param {unknown} err  an Error / RunApiError / AgenticApiError / {status, code, message} / string
 * @param {string} [fallback] the sentence to show when nothing more specific fits
 * @returns {string}
 */
export function friendlyError(err, fallback = GENERIC_ERROR) {
  // The default fallback is shown in the reader's language; a caller's own
  // fallback is passed through as given (the caller translates it).
  const fb = !fallback || fallback === GENERIC_ERROR ? sayGeneric() : fallback;
  if (err == null) return fb;
  if (typeof err === "string") return isPlainSentence(err) ? err : fb;
  if (err?.name === "AbortError") return fb;
  if (isOffline(err)) return sayOffline();

  const status = typeof err.status === "number" ? err.status : null;
  const code = typeof err.code === "string" ? err.code : null;
  const message = typeof err.message === "string" && isPlainSentence(err.message) ? err.message.trim() : null;

  if (status !== null && status >= 400 && status < 500 && message) return message;
  if (code && Object.prototype.hasOwnProperty.call(CODE_MSG, code)) return tx(CODE_MSG[code].key, CODE_MSG[code].defaultValue);
  if (status === 429 || BUSY_CODES.has(code)) return sayBusy();
  if (status === 402 || LIMIT_CODES.has(code)) return sayLimit();
  if (status === 404 || status === 410 || NOT_FOUND_CODES.has(code)) return sayNotFound();
  if (status === 401 || code === "unauthenticated") return saySignedOut();
  // Our own code's errors (no status) may already be a plain sentence.
  if (status === null && message) return message;
  return fb;
}
