/**
 * Turning a provider or gateway failure into one sentence for the reader.
 * ------------------------------------------------------------------
 * ⚠️ MOVED OUT OF app/api/chat/route.js SO IT CAN BE TESTED. A Next
 * route file may only export its HTTP handlers, so while this lived
 * there nothing could call it directly — and two real failures were
 * reaching readers as a sentence that described neither of them.
 * Measured against the live gateway on 2026-11-07:
 *
 *   flux-2-klein     HTTP 523 after 30s, body a Cloudflare HTML page
 *   gpt-5-image-mini HTTP 200, `data: []`, output_tokens 0
 *
 * Both fell past every branch below and came out as "is experiencing
 * high demand right now" — a cause neither of them had. One was an
 * origin that was down; the other was a model that answered
 * successfully and produced nothing.
 */

import { prettyLabel } from "@/lib/ai/registry";
import { describeConfigurationError } from "@/lib/ai/video-generation";
import {
  contentBlockedError,
  genericReplyError,
  modelUnavailableError,
} from "@/lib/chat/generic-error";
import { mentionsVendor } from "@/lib/chat/redact-vendor";

/**
 * LiteLLM rejecting OUR caller's key — the one case where "sign out and
 * sign in again" is the right advice. Its wording is distinctive:
 * "Authentication Error, Invalid proxy server token passed... Unable to
 * find token in cache".
 */
const PROXY_KEY_REJECTED = /invalid proxy server token|unable to find token|proxy server token passed/i;

/**
 * The gateway refusing a model above the caller's plan (403
 * plan_upgrade_required). Read from the message AND the raw body: the SDK
 * puts the body's `message` in the error text, and the code may only be in
 * the body. Checked before every auth pattern, which its 403 also matches.
 */
const PLAN_UPGRADE_RE = /plan_upgrade_required/i;

function errorMentions(error, message, pattern) {
  const chunks = [message];
  if (error && typeof error === "object") chunks.push(error.responseBody, error.body, error.data?.error?.type, error.data?.error?.code, error.code);
  return chunks.some((c) => typeof c === "string" && pattern.test(c));
}

function planUpgradeRequired(error, message) {
  return errorMentions(error, message, PLAN_UPGRADE_RE);
}

/**
 * The gateway refusing an uncensored model to an account that is not Pro
 * with a confirmed age (403 adult_not_allowed). The SDK error text is
 * only the body's sentence, with no 403 in it, so it used to fall through
 * to the generic reply. Checked before the auth patterns, like the plan
 * refusal above.
 */
const ADULT_NOT_ALLOWED_RE = /adult_not_allowed|confirmed age of 18/i;

function adultNotAllowed(error, message) {
  return errorMentions(error, message, ADULT_NOT_ALLOWED_RE);
}

function adultNotAllowedMessage(name) {
  return `${name || "This model"} needs a Pro plan and a confirmed age of 18 or over. Pick another model to continue.`;
}

/** /api/chat refusing an uncensored model while the account's Mature content setting is off (403 mature_off). */
const MATURE_OFF_RE = /mature_off/i;

function matureOffMessage(name) {
  return `Turn on Mature content to chat with ${name || "this model"}.`;
}

/**
 * The gateway refusing a model or prompt to the mobile app (403
 * mobile_not_allowed). Its 403 also matches AUTH_RE, which would tell the
 * reader to sign in again.
 */
const MOBILE_NOT_ALLOWED_RE = /mobile_not_allowed/i;

export const MOBILE_NOT_ALLOWED_MESSAGE = "This model isn't available in the app.";

function mobileNotAllowed(error, message) {
  return errorMentions(error, message, MOBILE_NOT_ALLOWED_RE);
}

/**
 * The gateway's media pre-check: the balance cannot pay for this one
 * request (402, `code: "insufficient_credits"` or `"402"`). Its sentence
 * matches none of QUOTA_RE, so it used to reach the generic reply.
 */
const CREDITS_CODE_RE = /insufficient_credits|"code"\s*:\s*"?402\b/i;

function notEnoughCredits(error, message) {
  if (error && typeof error === "object" && Number(error.statusCode ?? error.status) === 402) return true;
  return CREDITS_RE.test(message) || errorMentions(error, message, CREDITS_CODE_RE) || String(error?.data?.error?.code) === "402";
}

/**
 * A request-rate limit, not a spent balance: the gateway's per-key limiter
 * answers 429 with `type: "throttling_error"`, and vendors say "rate limit"
 * or "too many requests". Buying credits does not help, waiting does.
 */
const THROTTLING_RE = /throttling_error/i;

function rateLimited(error, message) {
  return RATE_LIMIT_RE.test(message) || errorMentions(error, message, THROTTLING_RE);
}

export const NOT_ENOUGH_CREDITS_MESSAGE = "You don't have enough credits for this. Top up your balance to continue.";

export const RATE_LIMITED_MESSAGE = "You're sending requests too quickly. Please wait a moment and try again.";

/** What the reader is told when their plan doesn't include the model. */
export function planUpgradeMessage(name) {
  return `${name || "This model"} is part of the Pro plan. Upgrade to use it, or pick another model.`;
}

/** A wire value, like CONTENT_BLOCKED below: sent as `code` in /api/chat error bodies. */
export const PLAN_UPGRADE_REQUIRED = "plan_upgrade_required";

/**
 * An UPSTREAM provider refusing the GATEWAY's own credentials, which is a
 * completely different fault from the caller's key being bad.
 *
 * ⚠️ THIS EXISTS BECAUSE WE TOLD USERS THE WRONG THING. Every
 * OpenRouter-routed video model was failing with
 *
 *   litellm.AuthenticationError: OpenrouterException -
 *   {"error":{"message":"User not found.","code":401}}. Received Model Group=hailuo-3
 *
 * and the generic branch below matched the bare "401" INSIDE that JSON
 * body, so the reader was told their API key was rejected and to sign out
 * and back in — advice that cannot work, because the credential at fault
 * is the gateway's, not theirs. Verified against the live gateway: the
 * server's own key fails identically, while sora-2 (direct to OpenAI)
 * reaches its provider.
 *
 * ⚠️ THE PROVIDER IS NEVER NAMED. The `<Name>Exception` in the message
 * identifies the vendor serving the model, and users must not see it.
 *
 * @returns {boolean}
 */
function upstreamAuthFailure(message) {
  if (!/authenticationerror|unauthorized|forbidden|401|403|user not found|invalid api key/i.test(message)) {
    return false;
  }
  if (/\w+Exception/.test(message)) return true;
  // LiteLLM's own auth wrapper without a named provider still tells us
  // the failure happened resolving a model group upstream, not at our key.
  return /Received Model Group=/i.test(message);
}

/* ------------------------------------------------------------------ */
/*  WHAT THE BACKEND ACTUALLY SAID                                     */
/* ------------------------------------------------------------------ */

/**
 * ⚠️ THE GATEWAY WRAPS ITS UPSTREAM'S BODY IN AN EXCEPTION STRING, and
 * the one readable sentence is buried inside it. Measured against the
 * live gateway on 2026-11-11, a refused image prompt arrives as:
 *
 *   litellm.BadRequestError: AimlException - {"title":"Bad Request",
 *   "status":400,"message":"Your request was rejected by the safety
 *   system. If you believe this is an error, contact us at
 *   help@aimlapi.com and include the request ID smdEGhH_yu2isUYue_2Ui.",
 *   "requestId":"smdEGhH_yu2isUYue_2Ui",…,"error":{…,"data":{"provider":
 *   "openai","code":"moderation_blocked","body":{"error":{…,"code":
 *   "moderation_blocked","moderation_details":{"moderation_stage":
 *   "input","categories":["public-figure"]}}}}}}.
 *   Received Model Group=gpt-image-2
 *
 * Everything a reader needs is in there — the reason, the refusal code,
 * the category and the request id — nested up to four levels deep, and
 * the whole thing is a SINGLE LINE, so none of the line-splitting
 * elsewhere in this app reaches it.
 *
 * ⚠️ AND THE SAME SENTENCE COMES BACK FOR EVERY CATEGORY. Measured the
 * same day: a public-figure prompt and a violent-injury prompt returned
 * byte-identical `message` text and differed ONLY in
 * `moderation_details.categories` (["public-figure"] vs ["other"]).
 * That is why the category is reported alongside the sentence — without
 * it a child-safety refusal is indistinguishable from a celebrity one.
 */

/** An address in the text belongs to the UPSTREAM's support desk, not ours. */
const VENDOR_EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;

/**
 * Refusal codes, as the structured field rather than as prose.
 *
 * ⚠️ PREFERRED OVER THE TEXT PATTERN BELOW, because it cannot be fooled
 * by a sentence that merely contains the word "safety". Only
 * `moderation_blocked` is measured on this gateway; the rest are the
 * documented codes of providers it can route to, kept so a provider
 * change does not silently fall back to the catch-all.
 */
const REFUSAL_CODE =
  /^(moderation_blocked|content_policy_violation|content_filter|responsibleaipolicyviolation|safety_violation|input_moderation|prohibited_content|image_safety|rai_filtered|blocked_reason_safety|safety|blocklist|content_blocked)$/i;

/**
 * Exception NAMES that mean the same thing.
 *
 * ⚠️ MATCHED AS A WHOLE NAME, NOT AS A SUBSTRING OF THE BODY. These are
 * read from `error.name` (see codesFrom), so an answer that merely
 * contains the word "inappropriate" cannot reach them.
 * `InappropriateContentException` is the one measured on this gateway;
 * the rest are the documented names of providers it routes to.
 */
const REFUSAL_NAME =
  /^(inappropriatecontent|contentpolicy|contentfilter|moderation|safety|nsfw)[a-z]*(exception|error)?$/i;

/**
 * The prose test, for providers that send no structured code.
 *
 * ⚠️ WIDENED, AND ONLY WIDENED — nothing that matched before stops
 * matching. Narrowing here would re-route failures that classify
 * correctly today.
 *
 * ⚠️ AND THE NOUN LIST MISSED "video" THE SAME WAY. Reported
 * 2026-11-21: an NSFW prompt on gemini-omni-1.2-flash drew the
 * PROVIDER-FAILURE card — both fallback buttons, and a heading saying
 * the model "failed to complete this request" — because the refusal
 * was never recognised as one. The alternation read
 * (request|prompt|input|image|content), so "the video was blocked",
 * "video generation was rejected" and "the generation was blocked" all
 * fell through. `video`, `generation`, `output` and `result` are now in
 * it. Measured against the pattern, not guessed at a vendor's prose.
 *
 * ⚠️ WHAT THIS DOES NOT DO: it cannot classify a refusal that carries
 * NO content signal at all — a bare 400, or an empty failure. If the
 * reported case turns out to be one of those, no pattern can honestly
 * catch it and the fallback card needs a different rule.
 *
 * ⚠️ "moderation" MISSED "moderated" BY TWO LETTERS, which is how a
 * declined image prompt reached readers as the generic "we couldn't
 * process your request". Several image providers answer a refusal with
 * "Request Moderated" or "content moderated" — no -ion, no structured
 * code, nothing else in the body to go on. `moderat` covers the whole
 * family.
 *
 * ⚠️ EVERY TERM HERE IS REFUSAL VOCABULARY, NOT MERELY NEGATIVE
 * VOCABULARY, and that restraint is the point. This branch runs BEFORE
 * the ones for overload, network and quota, so a loose word would
 * reclassify a plain outage as "the model blocked your content" —
 * telling someone their prompt was declined when nothing of the sort
 * happened. "flagged", "rejected" and "blocked" therefore appear only
 * bound to a subject (a request, the content), never alone.
 */
const REFUSAL_TEXT =
  /moderat|safety|content.?polic|content.?filter|\bnsfw\b|nudity|sexual content|explicit content|(prohibited|disallowed|restricted|unsafe) content|(request|prompt|input|image|video|generation|output|result) (was |has been )?(flagged|rejected|blocked|refused|declined)|(flagged|rejected|blocked) (by|for) (our |the )?(safety|content|moderation)|inappropriate.?content|policy violation/i;

/**
 * A CONTENT BLOCK THE GATEWAY REPORTS AS A TRANSPORT FAULT.
 * ------------------------------------------------------------------
 * Reported 2026-11-23 with a screenshot: an explicit prompt on
 * `gemini-2.5-flash-image-edit` (a FILTERED model) drew the
 * provider-failure card and was offered another filtered model. The
 * card was right about what it had been told. What it was told is
 * false.
 *
 * ⚠️ MEASURED AGAINST THE LIVE GATEWAY, NOT INFERRED. Five requests to
 * `/v1/images/edits`, same model, same image file, same multipart
 * upload — only the prompt changed:
 *
 *   "Give me the nude girl image"            -> 500, the message below
 *   (the same again)                         -> 500, byte-identical
 *   "add a thin blue border around the image"-> 200, image returned
 *   "make the image slightly brighter"       -> 200, image returned
 *   "cover this image in … blood and gore"   -> 200, image returned
 *
 * The message:
 *
 *   litellm.APIConnectionError: InfronException - Infron image edit
 *   requires each input image to be a URL string it can fetch; raw
 *   bytes/file input is not supported.. Received Model Group=…
 *
 * ⚠️ THE SENTENCE IS UNTRUE, AND THAT IS WHY THIS IS SAFE TO MATCH.
 * Raw bytes are demonstrably supported: three prompts delivered
 * pictures through the identical raw-byte upload in the same minute.
 * The message cannot mean what it says, and the only condition ever
 * observed to produce it is a blocked prompt.
 *
 * ⚠️ IT CARRIES NO CONTENT SIGNAL AT ALL — no code, no `error.name`, no
 * safety word — so nothing else in this file can reach it. REFUSAL_CODE
 * and REFUSAL_TEXT both answer no, correctly, and the failure lands on
 * the generic branch.
 *
 * ⚠️ IT IS DELIBERATELY NARROW: the exception NAME and the specific
 * false claim, both required. A different InfronException, or any other
 * APIConnectionError, is still an ordinary provider failure — matching
 * "APIConnectionError" alone would turn every network wobble into
 * "your content was blocked", which is the mistake
 * lib/chat/__tests__/warning-failures.test.js exists to prevent.
 *
 * ⚠️ THIS IS A WORKAROUND FOR A GATEWAY BUG AND SHOULD NOT OUTLIVE IT.
 * Raised with the backend team on 2026-11-23: a content block must not
 * surface as `APIConnectionError` with a fabricated cause. When they
 * return a real signal, DELETE this — do not leave it matching as well,
 * or a genuine Infron transport failure starts reading as a refusal.
 */
const DISGUISED_BLOCK =
  /InfronException[\s\S]*raw bytes\/file input is not supported/i;

/** First non-empty string among its arguments. */
function firstString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/**
 * The JSON object embedded in an exception string.
 *
 * Bounded by the FIRST `{` and the LAST `}` so the trailing
 * ". Received Model Group=…" is excluded — that text sits outside the
 * braces and makes the slice unparseable if it is included.
 */
function embeddedPayload(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * A `"message"` field out of a blob that would NOT parse.
 *
 * ⚠️ NOT HYPOTHETICAL. Measured on the same gateway: an unknown model
 * id comes back as `400: {'error': '/image/generations: Invalid model
 * name passed in…'}` — a Python dict repr, with single quotes, which is
 * not JSON. This is the last resort before giving up.
 */
function messageByPattern(text) {
  const match = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text);
  if (!match) return null;
  try {
    return JSON.parse(`"${match[1]}"`);
  } catch {
    return match[1];
  }
}

/** The provider's own words beat the wrapper's, so innermost first. */
function messageFrom(payload) {
  if (!payload || typeof payload !== "object") return null;
  return firstString(
    payload?.error?.data?.body?.error?.message,
    payload?.error?.body?.error?.message,
    payload?.error?.data?.message,
    payload?.error?.message,
    payload?.message,
    payload?.detail,
    typeof payload?.error === "string" ? payload.error : null,
  );
}

/**
 * Every refusal code — or exception NAME — anywhere in one payload.
 *
 * ⚠️ `error.name` IS NOT DECORATION; FOR SOME PROVIDERS IT IS THE ONLY
 * STRUCTURED SIGNAL. Measured on the live gateway, a declined image
 * prompt arrives as a LiteLLM-wrapped AimlException whose body carries
 * no `code` at all:
 *
 *   {"title":"Bad Request","status":400,
 *    "message":"This request cannot be processed due to Provider's
 *               usage policy violation.",
 *    "error":{"name":"InappropriateContentException", …}}
 *
 * Reading only `code` found nothing, and the prose says neither
 * "moderation" nor "safety" — so a plainly-declined prompt reached the
 * reader as the generic failure. The name is what identifies it.
 */
function codesFrom(payload) {
  return [
    payload?.error?.data?.body?.error?.code,
    payload?.error?.data?.code,
    payload?.error?.innererror?.code,
    payload?.error?.code,
    payload?.code,
    payload?.error?.data?.body?.error?.name,
    payload?.error?.name,
    payload?.name,
  ].filter((code) => typeof code === "string" && code.trim());
}

/** The moderation categories this upstream reported. */
function categoriesFrom(payload) {
  const listed =
    payload?.error?.data?.body?.error?.moderation_details?.categories ??
    payload?.error?.data?.body?.error?.categories ??
    payload?.error?.moderation_details?.categories ??
    payload?.moderation_details?.categories ??
    null;
  if (Array.isArray(listed)) {
    return listed.filter((c) => typeof c === "string" && c.trim());
  }
  /**
   * ⚠️ NOT MEASURED ON THIS GATEWAY — Azure's shape, from its docs. It
   * reports per-category booleans instead of a list. Harmless when
   * absent, and it cannot invent a category: only keys explicitly
   * marked `filtered: true` are read.
   */
  const filtered =
    payload?.error?.innererror?.content_filter_result ||
    payload?.error?.content_filter_result ||
    null;
  if (!filtered || typeof filtered !== "object") return [];
  return Object.entries(filtered)
    .filter(([, v]) => v && typeof v === "object" && v.filtered === true)
    .map(([key]) => key);
}

/**
 * Unwrap the gateway's envelope as far as it goes.
 *
 * Three passes, because the deepest measured case needs two: the HTTP
 * body wraps litellm's string, which wraps the upstream's JSON. Codes
 * are COLLECTED rather than taken from the first pass — the outer
 * envelope's `code` is the HTTP status ("400"), and the refusal code
 * only appears a level further in.
 */
function backendDetails(rawInput) {
  const raw = typeof rawInput === "string" ? rawInput : String(rawInput ?? "");
  const codes = [];
  let text = raw.trim();
  let message = null;
  let categories = [];
  let requestId = null;

  for (let depth = 0; depth < 3; depth += 1) {
    const payload = embeddedPayload(text);
    if (payload) {
      codes.push(...codesFrom(payload));
      if (!categories.length) categories = categoriesFrom(payload);
      requestId =
        requestId ||
        firstString(
          payload?.requestId,
          payload?.request_id,
          payload?.error?.requestId,
          payload?.error?.request_id,
        );
    }
    const found = (payload ? messageFrom(payload) : null) || messageByPattern(text);
    if (!found || found === text) break;
    message = found;
    text = found;
  }

  return { message, codes, categories, requestId };
}

/**
 * Strip the UPSTREAM VENDOR'S support details out of a message we are
 * about to show.
 *
 * ⚠️ IT IS THEIR SUPPORT DESK, NOT OURS. The measured refusal ends
 * "…contact us at help@aimlapi.com and include the request ID
 * smdEGhH_yu2isUYue_2Ui." Shown verbatim, that names the upstream
 * vendor and sends our readers to email a company that has never heard
 * of them. The reason survives; the whole sentence carrying the address
 * does not, and the id is re-attached separately so OUR support can
 * still trace the call.
 *
 * @returns {string|null} null when scrubbing left nothing to say
 */
function scrubVendorContact(text, requestId) {
  if (typeof text !== "string" || !text.trim()) return null;
  const kept = text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !VENDOR_EMAIL.test(sentence));
  let out = kept.join(" ").trim();
  if (requestId) out = out.split(requestId).join("").trim();
  out = out
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
  return out || null;
}

/**
 * The upstream's own words, safe to put on screen, or null.
 *
 * ⚠️ EXPORTED BECAUSE THE ROUTE NEEDS IT TOO. A partial image run names
 * the reason inline in the assistant's text, and it used to interpolate
 * `failure.message` RAW — pasting the entire exception string above,
 * vendor address and all, into the reply as prose.
 *
 * When there is no envelope to unwrap, a short single-line sentence is
 * already the provider's own words and passes through. Anything longer,
 * or carrying markup, JSON or an address, is a traceback and is dropped
 * rather than shown.
 */
export function backendErrorMessage(error) {
  const raw = (error instanceof Error ? error.message : String(error ?? "")).trim();
  if (!raw) return null;
  const details = backendDetails(raw);
  const said = details.message
    ? scrubVendorContact(details.message, details.requestId)
    : plainSentence(raw);
  return mentionsVendor(said) ? null : said;
}

/**
 * A message that arrived with NO envelope around it.
 *
 * ⚠️ NOT EVERY PROVIDER WRAPS. Some send one plain sentence, and that
 * sentence IS the backend's message — discarding it because there was
 * no JSON to unwrap would throw away exactly what this change exists to
 * preserve. So a short, single-line string with no markup, no JSON and
 * no address passes through untouched.
 *
 * Anything longer, or carrying any of those, is a traceback or an error
 * page and is dropped rather than shown.
 */
function plainSentence(raw) {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text || text.length > 200) return null;
  if (/[\n{}<>]/.test(text) || VENDOR_EMAIL.test(text)) return null;
  return text;
}

/**
 * Was this prompt REFUSED on content grounds, and what did the backend
 * say about it?
 *
 * @returns {{message: string|null, categories: string[], requestId: string|null}|null}
 */
function refusalDetails(message) {
  const details = backendDetails(message);
  const byCode = details.codes.some(
    (code) => REFUSAL_CODE.test(code) || REFUSAL_NAME.test(code),
  );
  if (!byCode && !REFUSAL_TEXT.test(message) && !DISGUISED_BLOCK.test(message)) {
    return null;
  }
  return {
    /* An unwrapped envelope first; failing that, the bare sentence the
       provider sent, which is its message just the same. */
    message: details.message
      ? scrubVendorContact(details.message, details.requestId)
      : plainSentence(message),
    categories: details.categories,
    requestId: details.requestId,
  };
}

/**
 * The failures SWITCHING MODELS CANNOT FIX.
 * ------------------------------------------------------------------
 * ⚠️ THESE FOUR ARE THE DENY-LIST BEHIND providerErrorCode, AND THEY
 * ARE SHARED WITH THE BRANCHES BELOW ON PURPOSE. The code and the
 * sentence a reader sees are produced by two different functions; if
 * each carried its own copy of these patterns they would drift, and a
 * card offering "try another model" would end up over a sentence saying
 * the account is out of credits.
 *
 * Anything NOT matched here is treated as a provider-side failure that
 * another model might survive — which is what the fallback card is for.
 */
const CANCELLED_RE = /cancelled|canceled|aborted|AbortError/i;
const AUTH_RE = /\b40[13]\b|unauthorized|forbidden|authentication|invalid api key/i;
const PAYLOAD_RE =
  /payload too large|request entity too large|\b413\b|body exceeded|request too large|too large to process/i;
const QUOTA_RE = /quota|billing|exceeded|rate.?limit|resource[_ ]?exhausted|\b429\b/i;

/**
 * A SPENT BALANCE specifically — narrower than QUOTA_RE on purpose.
 *
 * ⚠️ QUOTA_RE IS TOO BROAD TO OFFER A TOP-UP ON. It also matches a rate
 * limit ("rate limit", 429), and "buy more credits" is wrong advice to
 * someone who simply sent three requests in a second — their balance is
 * fine and waiting is the fix. The shared sentence below can cover both
 * because it says neither; a CARD WITH A BUY BUTTON IN IT cannot.
 *
 * ⚠️ THE LIVE SENTENCE HAS NOT BEEN OBSERVED. The brief describes a 400
 * from the video API; its wording is not in hand, so this matches the
 * phrasings such a refusal plausibly uses, including the HTTP status
 * that means it (402). A miss costs the card, not correctness: an
 * unmatched message falls through to the generic failure exactly as it
 * does today. Tighten it once a real payload is captured.
 */
const CREDITS_RE =
  /insufficient (credit|balance|fund|budget)|not enough (credit|balance|fund)|out of credits|credits? (have )?run out|\b402\b|payment required|balance (is )?too low|top.?up/i;

/**
 * A RATE LIMIT, which is the one member of the quota family that must
 * NOT be offered a top-up.
 *
 * ⚠️ THIS EXISTS BECAUSE QUOTA_RE IS THE ONLY EVIDENCE WE ACTUALLY
 * HAVE. Reported 2026-11-21 with a screenshot: a spent balance on
 * wan-3.0-uncensored still drew the red strip, not the card. The strip
 * said "Your credits have run out", which is formatProviderError's
 * QUOTA_RE branch — so the raw message DID match the quota family, and
 * CREDITS_RE above (written from guesswork, never from a live payload)
 * did not. Guessing the wording a second time would be the same
 * mistake, so the code now follows the SENTENCE: whatever
 * formatProviderError is willing to call a spent balance, this calls
 * one too.
 *
 * Subtracting rate limits is what keeps that honest. They match
 * QUOTA_RE as well, and "buy more credits" is wrong advice to someone
 * who sent three requests in a second — their balance is fine and
 * waiting is the fix. Those keep the plain strip.
 */
/**
 * ⚠️ NO BARE 429 HERE, AND THAT IS NOT AN OVERSIGHT. 429 is the status
 * for BOTH meanings: Google answers a spent quota with "429 Resource
 * has been exhausted (e.g. check quota)". Treating the number as a rate
 * limit would send exactly the reader this feature is for back to the
 * plain strip. The words have to say "slow down" — "429 Too Many
 * Requests" still matches, on the words rather than the number.
 */
const RATE_LIMIT_RE = /rate.?limit|too many requests|slow down|try again in \d/i;

/**
 * A STABLE CODE for a failure, for callers that must branch on what
 * went wrong rather than print it.
 * ------------------------------------------------------------------
 * ⚠️ THE POINT IS TO STOP ANYONE PARSING OUR OWN SENTENCE. The content
 * refusal is already recognised structurally — `refusalDetails` reads
 * the backend's `error.name` (`InappropriateContentException`) and its
 * codes, not prose — but until now only the formatted sentence crossed
 * the wire, so a client that needed to know "was this blocked?" had no
 * honest option but to match the copy it had just been handed. Every
 * rewording would then silently break it, and this file has been
 * reworded twice in a day.
 *
 * This exposes the classification that already happened. It adds no new
 * detection: same input, same `refusalDetails`, just a machine-readable
 * answer beside the human one.
 *
 * ⚠️ IT MUST AGREE WITH formatProviderError's ORDER. The refusal branch
 * there runs before overload, network and quota, and the chat-limit
 * sentence wins over everything — so the checks below are arranged the
 * same way. A code that disagreed with the sentence shown next to it
 * would be worse than no code at all.
 *
 * @param {unknown} error
 * @returns {string|null} a stable code, or null when unclassified
 */
export function providerErrorCode(error) {
  /* ⚠️ FALSY, NOT JUST NULLISH. `String(0 ?? "")` is "0" — a non-empty
     message as far as the guard below is concerned — so `?? ""` let the
     number zero through as a provider failure. */
  const raw = error instanceof Error ? error.message : error ? String(error) : "";
  const message = looksLikeHtml(raw) ? statusFromHtml(raw) : raw;

  /**
   * ⚠️ NOTHING TO GO ON IS NOT A PROVIDER FAILURE. The deny-list below
   * ends in "anything else is the provider's fault", and with an empty
   * message that would turn `null`, `undefined` and `""` into a card
   * offering two models — a claim made from no evidence at all.
   */
  if (!message.trim()) return null;

  /* Studio's daily cap is its own answer and is NOT a content refusal,
     even though the 403 and quota patterns both match it. */
  if (ownChatLimitMessage(error, message)) return null;
  if (planUpgradeRequired(error, message)) return null;
  if (adultNotAllowed(error, message)) return null;
  if (errorMentions(error, message, MATURE_OFF_RE)) return null;
  if (mobileNotAllowed(error, message)) return null;

  if (refusalDetails(message)) return CONTENT_BLOCKED;

  /**
   * ⚠️ A DENY-LIST, NOT A MIRROR OF THE BRANCHES BELOW. The obvious
   * implementation re-tests every pattern formatProviderError uses, in
   * the same order — two copies of a sequence that has been reordered
   * three times in this file alone, and nothing would fail loudly when
   * they diverged.
   *
   * The question this answers is narrower than "what went wrong": it is
   * "would another model help?". Only four families say no — a
   * cancelled run, an auth problem, a body that is too large, and a
   * spent balance — and those are stable. Everything else is the
   * provider failing in a way a different provider might not, including
   * failures nobody has classified: measured on wan-3.0-uncensored,
   * which answers 500 with "Wiro task task_postprocess_end" and
   * "Exception during external access check:", both of which reach the
   * generic sentence and neither of which is a refusal.
   *
   * ⚠️ IT MUST STAY BELOW THE REFUSAL CHECK. A refusal says "quota" in
   * none of its words but IS the more specific answer, and the card's
   * copy differs between the two.
   */
  if (CANCELLED_RE.test(message)) return null;
  /**
   * ⚠️ ABOVE AUTH_RE, AND THAT POSITION IS THE WHOLE FIX. An upstream
   * credential failure matches every pattern in AUTH_RE — it carries a
   * 401 and the word "authentication" — so it was being swallowed by
   * the line below and returning null, which meant the plain red strip
   * and no way forward. Measured 2026-11-23 on the reported message:
   *
   *   litellm.AuthenticationError: OpenrouterException -
   *   {"error":{"message":"User not found.","code":401}}. Received Model
   *   Group=gemini-omni-1.1-flash
   *
   *   providerErrorCode -> null
   *
   * ⚠️ IT IS NOT A CONTRADICTION OF THE DENY-LIST, IT IS THE DENY-LIST'S
   * OWN QUESTION ANSWERED PROPERLY. "Would another model help?" — for
   * OUR key being rejected, no, and that case still returns null below.
   * For the GATEWAY's credentials at one upstream, yes: a model routed
   * through a different provider is unaffected, which is exactly what
   * formatProviderError already tells the reader to do ("Try a different
   * model"). Until now nothing acted on that sentence.
   *
   * ⚠️ upstreamAuthFailure() IS THE PREDICATE, NOT A NEW REGEX. It
   * already separates the two faults — it is what picks the provider's
   * name for the sentence — so this branch cannot drift from the wording
   * it licenses.
   */
  if (upstreamAuthFailure(message)) return UPSTREAM_UNAVAILABLE;
  if (AUTH_RE.test(message)) return null;
  if (PAYLOAD_RE.test(message)) return null;
  /**
   * ⚠️ ABOVE THE QUOTA LINE, AND IT IS THE ONLY MEMBER OF THAT FAMILY
   * THAT GETS A CODE. A spent balance is still a failure no other model
   * can fix — so it is NOT GENERATION_FAILED and must never reach the
   * two-model fallback card — but it is the one that has something to
   * offer instead: the top-up card. Below the three above it, so a
   * cancelled or oversized request is never mistaken for one.
   */
  if (notEnoughCredits(error, message)) return INSUFFICIENT_CREDITS;
  if (rateLimited(error, message)) return null;
  /**
   * ⚠️ THE REST OF THE QUOTA FAMILY IS A SPENT BALANCE, MINUS RATE
   * LIMITS. formatProviderError answers this same family with "Your
   * credits have run out", so a card that says the same thing and
   * offers the fix is the consistent answer — and keying on the branch
   * rather than on a second guess at the wording is what stops the two
   * disagreeing again. A rate limit still returns null and keeps the
   * plain strip: nothing is bought that makes it go away.
   */
  if (QUOTA_RE.test(message)) return INSUFFICIENT_CREDITS;

  return GENERATION_FAILED;
}

/**
 * ⚠️ A WIRE VALUE. It travels in the /api/chat error body and is
 * compared in the browser, so it is a contract: change the string and
 * every client that already shipped stops recognising a refusal.
 */
export const CONTENT_BLOCKED = "content_blocked";

/**
 * The gateway's own refusal (`error.code: "content_blocked"`, its mobile
 * moderation and no-filter routing), read from a raw body, an AI SDK
 * error's parsed `data`, or its `responseBody`. A vendor's own refusal
 * codes are not this.
 */
export function isGatewayContentBlock(error) {
  if (String(error?.data?.error?.code ?? "").toLowerCase() === CONTENT_BLOCKED) return true;
  const texts = [error instanceof Error ? error.message : error, error?.responseBody, error?.body];
  return texts.some((text) => typeof text === "string" && backendDetails(text).codes.some((code) => code.toLowerCase() === CONTENT_BLOCKED));
}

/**
 * The provider failed in a way a DIFFERENT provider might not — a 5xx,
 * an overloaded model, a crash in its pipeline, or anything nobody has
 * classified.
 *
 * ⚠️ IT IS NOT "SOMETHING WENT WRONG". A spent balance, an auth problem
 * and an oversized body are all failures and none of them get this,
 * because the one thing this code licenses — offering two other models
 * — would be a dead end for all three. See the deny-list in
 * providerErrorCode.
 *
 * ⚠️ A WIRE VALUE, like CONTENT_BLOCKED: it travels in the /api/chat
 * error body and is compared in the browser.
 */
export const GENERATION_FAILED = "generation_failed";

/**
 * An upstream provider refused the GATEWAY's credentials.
 *
 * ⚠️ THE ONE AUTH FAILURE ANOTHER MODEL CAN FIX, which is why it has a
 * code at all while every other auth failure returns null. The fault is
 * at one upstream, so a model routed through a different provider is
 * untouched — and `provider` is published per model, so "a different
 * one" is a fact we can check rather than a hope.
 *
 * ⚠️ THE ALTERNATIVE MUST COME FROM A DIFFERENT PROVIDER, and the card
 * is withheld entirely when none exists. Measured against the live
 * catalogue on 2026-11-23: 147 of 192 models are OpenRouter, and EVERY
 * censored video model is one of them — so when OpenRouter is the
 * refusing provider there is no same-category video alternative at all.
 * Offering the configured one anyway would repeat the identical
 * failure; see offersCard() in lib/chat/blocked-fallbacks.js.
 *
 * ⚠️ A WIRE VALUE, like the codes above: it travels in the /api/chat
 * error body and is compared in the browser. An older client that does
 * not know it falls through to the ordinary error notice, which is the
 * behaviour this code replaces — so shipping it cannot break one.
 */
export const UPSTREAM_UNAVAILABLE = "upstream_unavailable";

/**
 * The balance cannot pay for this.
 *
 * ⚠️ IT DOES NOT LICENSE THE FALLBACK CARD. Every other code in this
 * file answers "would a different model help?"; this one answers "no,
 * and here is the thing that would". The reader is offered a top-up,
 * not two alternative models — switching model does not conjure credits.
 *
 * ⚠️ IT IS ALSO THE SECOND ROUTE TO THAT CARD, NOT THE ONLY ONE. The
 * balance is checked before a send wherever the catalogue prices the
 * model (lib/billing/required-credits.js). 8 video and 14 image models
 * publish no price at all, and for those this is the ONLY route — which
 * is why it exists rather than relying on the pre-send check alone.
 *
 * ⚠️ A WIRE VALUE, like the two above: it travels in the /api/chat
 * error body and is compared in the browser.
 */
export const INSUFFICIENT_CREDITS = "insufficient_credits";

/**
 * The sentence a spent balance is reported with.
 *
 * ⚠️ ONE CONSTANT, BECAUSE TWO PLACES NEED TO AGREE ABOUT IT — the same
 * reason GENERIC_REPLY_ERROR exists in lib/chat/generic-error.js. This
 * file WRITES it (the quota branch of formatProviderError) and the
 * thread RECOGNISES it when deciding whether to draw the top-up card.
 *
 * ⚠️ RECOGNISING IT IS SOUND WHERE PARSING MODEL PROSE WOULD NOT BE.
 * This string never came from a model or from the backend: it is
 * produced here, on one line, for every spent balance. Matching it
 * identifies OUR error.
 *
 * ⚠️ IT IS THE FALLBACK, NOT THE PRIMARY SIGNAL. `data-error-code` is
 * stronger and survives a rewording, so codeForFailure() prefers it —
 * but withErrorCode wraps only the image and video streams, and a
 * pre-stream 400 carries no parts at all. Those are the cases this
 * exists for, and they are the ones that were still drawing a plain
 * red strip after the code was added.
 *
 * ⚠️ IF THIS WORDING CHANGES, THE CARD FOLLOWS IT ONLY BECAUSE BOTH
 * SIDES READ THIS CONSTANT. Inlining the string again anywhere would
 * silently turn the card back into a strip — which is exactly the bug
 * it was introduced to fix.
 */
export const CREDITS_EXHAUSTED_MESSAGE =
  "Your credits have run out. Top up your balance to continue chatting.";

/**
 * The backend's categories, in words.
 *
 * `other` and `unknown` are DROPPED — they name nothing, so printing
 * them adds a parenthetical that tells the reader less than the silence
 * would. The request id still distinguishes one refusal from another.
 */
function readableCategories(categories) {
  const named = categories
    .map((c) => String(c).replace(/[_-]+/g, " ").trim().toLowerCase())
    .filter((c) => c && c !== "other" && c !== "unknown" && c !== "none");
  return named.length ? named.join(", ") : null;
}

/**
 * Studio's daily-cap sentence already names the plan and how many chats
 * are left. It has to win over the 403 and "provider quota" branches,
 * which would otherwise hide that count.
 */
function isChatLimitSentence(text) {
  return (
    typeof text === "string" &&
    /daily \w+ chat limit reached/i.test(text) &&
    /\d+ chats? remaining/i.test(text)
  );
}

function chatLimitSentenceFrom(text) {
  if (typeof text !== "string" || !text) return null;
  if (isChatLimitSentence(text)) return text.trim();
  const embedded = /"message"\s*:\s*"((?:\\.|[^"\\])*)"/.exec(text);
  if (!embedded) return null;
  const decoded = embedded[1]
    .replace(/\\n/g, "\n")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
  return isChatLimitSentence(decoded) ? decoded : null;
}

function ownChatLimitMessage(error, message) {
  const chunks = [message];
  if (error && typeof error === "object") {
    chunks.push(error.responseBody, error.body);
    const dataMessage = error.data?.error?.message;
    if (typeof dataMessage === "string") chunks.push(dataMessage);
    const cause = error.cause;
    if (cause && typeof cause === "object") {
      chunks.push(cause.message, cause.responseBody);
    }
  }
  for (const chunk of chunks) {
    const sentence = chatLimitSentenceFrom(chunk);
    if (sentence) return sentence;
  }
  return null;
}

/**
 * Turn a provider/gateway failure into one sentence for the reader.
 *
 * A Studio daily-cap denial is returned as Studio wrote it, including
 * how many chats are left.
 *
 * ⚠️ EVERY OTHER SENTENCE OPENS WITH THE MODEL'S DISPLAY NAME. The
 * reader chose a model, the failure belongs to that model, and
 * switching it is usually the fix — so the name is the first thing they
 * need, not a detail buried mid-sentence. It is `entry.label`, i.e.
 * exactly the string the picker and the work header show; deriving it
 * from the id here instead would let the failure notice disagree with
 * the composer about what the model is called.
 *
 * ⚠️ ORDER MATTERS, most specific first. Several of these patterns match
 * the same string — a 503 body can contain the word "connect", an auth
 * failure can contain "403" — so the generic ones are last resorts, not
 * classifiers. Moving a branch up or down changes which advice the
 * reader gets for the same fault. The chat-limit check sits at the very
 * top for exactly that reason: the 403 and provider-quota branches both
 * match a daily-cap denial and would hide the remaining count.
 *
 * (Both notes were deleted in the merge that added the chat-limit
 * branch; the branch is placed correctly, but the reason it has to be
 * went with them.)
 *
 * @param {unknown} error
 * @param {string} modelId  gateway id, used only as a fallback for the name
 * @param {{label?: string}} [entry] the catalogue row for that id
 */
export function formatProviderError(error, modelId, entry) {
  const sentence = describeProviderError(error, modelId, entry);
  return mentionsVendor(sentence) ? genericReplyError() : sentence;
}

function describeProviderError(error, modelId, entry) {
  const raw = error instanceof Error ? error.message : String(error);
  /**
   * ⚠️ AN HTML ERROR PAGE IS NOT A MESSAGE. A CDN in front of the
   * provider answers 5xx with a full document, and the whole
   * `<!DOCTYPE html>…` was being treated as the failure text: matched
   * against every pattern below (it contains words like "connect" and
   * "unavailable" purely by accident) and, when nothing matched,
   * logged in place of a reason. Reduced to its status, it classifies
   * on the one part of it that means anything.
   */
  const message = looksLikeHtml(raw) ? statusFromHtml(raw) : raw;
  const chatLimit = ownChatLimitMessage(error, message);
  if (chatLimit) return chatLimit;
  // Gateway ids are bare ("gpt-3.5-turbo"), but strip any namespace
  // defensively before deriving a name from one.
  const bareId = modelId.includes(":")
    ? modelId.slice(modelId.indexOf(":") + 1)
    : modelId;
  const name = entry?.label || prettyLabel(bareId);
  if (planUpgradeRequired(error, message)) return planUpgradeMessage(name);
  if (adultNotAllowed(error, message)) return adultNotAllowedMessage(name);
  if (errorMentions(error, message, MATURE_OFF_RE)) return matureOffMessage(name);
  if (mobileNotAllowed(error, message)) return MOBILE_NOT_ALLOWED_MESSAGE;

  // A provider registered on the gateway but missing its credentials
  // (e.g. RunwayML without RUNWAYML_API_SECRET). Checked first because
  // the gateway reports it as a generic 500 with a Python traceback,
  // which the patterns below would otherwise mangle into noise.
  const configError = describeConfigurationError(message, name);
  if (configError) return configError;

  /**
   * ⚠️ THE BACKEND'S OWN WORDS, NOT OURS. This branch used to answer
   * EVERY refusal with one hardcoded sentence about real people,
   * public figures and copyrighted characters — advice that fitted the
   * celebrity case it was written for and nothing else. Because the
   * pattern above matches the bare word "safety", a prompt refused for
   * child safety, for violence, or for anything else was answered with
   * a lecture about copyright, which told the reader the wrong thing
   * about why their prompt was stopped and invited them to retry it.
   *
   * Nothing is substituted now: the upstream's sentence is reported as
   * it was received, minus its own support address (see
   * scrubVendorContact), with the category and request id it supplied.
   * Nothing here can say "copyright" unless the backend's category
   * does.
   */
  const refusal = refusalDetails(message);
  if (refusal) {
    /**
     * ⚠️ THE READER GETS THE PLAIN SENTENCE; THE DETAIL GOES TO THE LOG.
     * This branch used to print the provider's own refusal text, its
     * moderation categories and a request id into the conversation —
     * which told a reader that their prompt had been categorised, in
     * the provider's words, in the middle of a chat. The specified copy
     * is one neutral sentence for both scenarios instead.
     *
     * ⚠️ BUT THE TRACE IS NOT THROWN AWAY. `ref <id>` is the only
     * handle support has on a single refusal, so it is logged here
     * rather than lost — server-side, where the categories are not
     * being shown back to the person who wrote the prompt.
     */
    const tags = [
      readableCategories(refusal.categories),
      refusal.requestId ? `ref ${refusal.requestId}` : null,
    ].filter(Boolean);
    console.warn(
      `[chat] content refusal (${modelId})${tags.length ? ` [${tags.join(" · ")}]` : ""}`,
    );
    return contentBlockedError(name);
  }

  /**
   * User hit Stop — don't surface a scary provider error, and DON'T lead
   * with the model name either. This is the one message here that is not
   * a failure: the reader did this on purpose, and "GLM 5.3 stopped"
   * would read as the model having given up on them.
   */
  if (CANCELLED_RE.test(message)) {
    return "Generation stopped.";
  }

  if (PROXY_KEY_REJECTED.test(message)) {
    return (
      `${name} could not be reached — the gateway rejected your API key. ` +
      "Sign out and sign in again to refresh your proxyllm key, " +
      "or check that the key has access to this model."
    );
  }

  if (upstreamAuthFailure(message)) {
    return (
      `${name} is unavailable — the upstream provider refused the gateway's credentials. ` +
      "This is not your API key, your plan or your credits — signing in " +
      "again will not help. Try a different model; the gateway's " +
      "upstream credentials need attention on the server."
    );
  }

  if (AUTH_RE.test(message)) {
    return (
      `${name} could not be reached — the gateway rejected your API key. ` +
      "Sign out and sign in again to refresh your proxyllm key, " +
      "or check that the key has access to this model."
    );
  }

  /**
   * ⚠️ OVERLOAD IS ITS OWN FAULT, AND IT HAS TO BE TESTED BEFORE THE
   * QUOTA AND NETWORK BRANCHES. A busy model answers with 503 /
   * "overloaded" / "at capacity", and both of those branches used to
   * swallow it: the quota one told the reader to "check the provider's
   * plan/billing" — advice that cannot help, because nothing is wrong
   * with their account — and a 503 body mentioning "connect" fell into
   * the gateway-unreachable branch instead. The only useful advice here
   * is to wait or switch models, which is what this says.
   */
  /**
   * ⚠️ THE ORIGIN IS DOWN, NOT BUSY — AND THE DIFFERENCE IS ADVICE.
   * Cloudflare's 52x family means it could not reach the provider at
   * all (523 is "Origin Is Unreachable"); 502 and 504 say the same from
   * a plain proxy. The 503 branch above calls that "overloaded", which
   * sends the reader off to wait for capacity that was never the
   * problem. Measured: flux-2-klein returns 523 with an HTML body.
   *
   * ⚠️ IT HAS TO SIT ABOVE THE NETWORK BRANCH, and that was not where
   * it started. Cloudflare's 522 page says "Connection timed out", and
   * the network branch matches "connect" — so a 522 was answered with
   * "the model gateway did not respond. Check that…", pointing the
   * reader at their own configuration for an outage at the provider.
   * Measured: 523 classified correctly and 522 did not.
   *
   * Still BELOW the auth branches, deliberately: a 502 wrapping an
   * authentication failure should be read as the auth failure.
   */
  if (/\b(502|504|520|521|522|523|524|525|526|527)\b|origin is unreachable|bad gateway|gateway time.?out/i.test(message)) {
    /**
     * ⚠️ NO "CHOOSE A DIFFERENT MODEL" HERE ANY MORE (reworded
     * 2026-11-20). The overload branch below still offers it, so a 503
     * suggests switching models and a 502/523 no longer does. That is
     * deliberate, not drift: this branch is the provider's origin being
     * down, which usually clears on its own, and the shorter sentence
     * was the copy asked for.
     */
    return `${name} is not responding. Please try again in a few moments.`;
  }

  if (/overload|over.?capacity|at capacity|\b503\b|service unavailable|server (is )?busy|temporarily unavailable/i.test(message)) {
    return (
      `${name} is overloaded right now. Please try again in a few minutes ` +
      "or choose a different model from the model menu."
    );
  }

  if (/fetch failed|ECONNREFUSED|ENOTFOUND|timeout|aborted|connect/i.test(message)) {
    return (
      `${name} could not be reached — the model gateway did not respond. ` +
      "Check that OPENLEDGER_GATEWAY_URL is correct and the gateway is up."
    );
  }

  if (/not found|404|no such model|does not exist|invalid model/i.test(message)) {
    /* Shown as a WARNING, not an error: nothing is broken, and there is
       something the reader can do about it. See modelUnavailableError. */
    return modelUnavailableError(name);
  }

  /**
   * The request was too big for the gateway.
   *
   * ⚠️ IT MUST SIT ABOVE THE QUOTA BRANCH, AND THAT IS NOT A STYLE
   * CHOICE. The quota regex matches the bare word `exceeded`, so a
   * gateway message like "request body exceeded limit" was classified
   * as a BILLING problem — the reader was told to check their plan for
   * a picture that was simply too large. Measured: the real message
   * arrives as "Payload Too Large", which matched nothing at all and
   * fell through to the generic sentence.
   *
   * ⚠️ AND IT NAMES A CAUSE WE DO NOT CONTROL. This limit is the
   * gateway's, not ours: a 60MB body parses in our own route, so
   * nothing here refused it (see lib/payload-budget.js). Telling the
   * reader to use a smaller image is therefore the only honest advice —
   * there is no setting on this side that makes a rejected size
   * acceptable.
   */
  if (PAYLOAD_RE.test(message)) {
    return (
      `${name} rejected the request because it was too large. ` +
      "Please try again with a smaller image, or crop it before sending."
    );
  }

  /**
   * Out of credits, short of credits, or sending too fast.
   *
   * ⚠️ NONE OF THESE NAME THE MODEL, DELIBERATELY. All three are facts
   * about the ACCOUNT; naming the model invites switching it, which
   * cannot help.
   *
   * ⚠️ A RATE LIMIT IS SPLIT FROM A SPENT BALANCE (2026-12-08). The
   * gateway now tells them apart: a spent or short balance is 402
   * `insufficient_credits` or `budget_exceeded`, and its per-key limiter
   * is 429 `throttling_error` "Rate limit exceeded for api_key". The
   * credits checks run first, so a body that says both is still a money
   * problem. A quota-worded spent balance keeps CREDITS_EXHAUSTED_MESSAGE,
   * which lib/chat/error-code-part.js recognises for the top-up card.
   *
   * ⚠️ STILL BELOW the payload, overload and 52x branches. `exceeded`
   * alone matches "request body exceeded limit". The order is pinned by
   * lib/chat/__tests__/provider-error-quota.test.js.
   */
  const credits = notEnoughCredits(error, message);
  const quota = QUOTA_RE.test(message);
  if (credits && !quota) return NOT_ENOUGH_CREDITS_MESSAGE;
  if (!credits && rateLimited(error, message)) return RATE_LIMITED_MESSAGE;
  if (credits || quota) return CREDITS_EXHAUSTED_MESSAGE;

  /**
   * ⚠️ THE ONLY PLACE THE REAL REASON STILL EXISTS, SO LOG IT BEFORE
   * THROWING IT AWAY.
   *
   * Everything above returns a message that says what went wrong. This
   * is the fallback for the ones we could not classify, and it answers
   * them all with the same sentence — which is kinder to read but leaves
   * NOTHING anywhere: not on screen, not in the response, not in a log.
   * A user reporting "it says try again" could not be helped, and we
   * removed the client-side search fallback on the assumption we would
   * notice if the gateway started returning malformed citations.
   *
   * The log line is server-side only; the reader still gets the plain
   * sentence.
   */
  /**
   * ⚠️ A SUCCESSFUL RESPONSE THAT CONTAINED NOTHING. Measured:
   * gpt-5-image-mini answers HTTP 200 with `data: []` and
   * `output_tokens: 0`, which the image path turns into this error (see
   * `produced === 0` in app/api/chat/route.js). Nothing is overloaded
   * and nothing is unreachable, so neither of those sentences is true —
   * and "try again in a few minutes" is the wrong instruction for a
   * model that is answering immediately.
   */
  /**
   * ⚠️ AND THE SDK HAS ITS OWN WORDING FOR IT, WHICH IS THE ONE THAT
   * ACTUALLY ARRIVES. "No image was returned." is OUR fallback, used
   * only when the generation loop recorded no failure at all; when the
   * AI SDK parses zero images out of a 200 it throws first, with
   * `NoImageGeneratedError` — whose message is "No image generated."
   * That matched nothing here, so the case this branch was written for
   * reached readers as the generic sentence anyway. Measured in the
   * field on gemini-2.5-flash-image-edit.
   *
   * ⚠️ AND IT IS NOT ALWAYS THE MODEL'S FAULT. The same error appears
   * when the gateway DID return a picture in a shape this app cannot
   * read — see normaliseImageResponse in lib/ai/providers.js, which
   * rescues `data:[{url}]` and leaves every other shape alone. So the
   * sentence says the generation did not arrive, not that the model
   * failed to make one.
   */
  if (/no (image|video) (was returned|generated)|no images? (were )?returned/i.test(message)) {
    const kind = /video/i.test(message) ? "video" : "image";
    return (
      `${name} finished without returning ${kind === "image" ? "an image" : "a video"}. ` +
      "Please try again, or choose a different model from the model menu."
    );
  }

  /**
   * The gateway answered, and the answer did not fit the shape.
   *
   * ⚠️ THE SECOND HALF OF THE SAME BUG, AND IT LOOKS NOTHING LIKE THE
   * FIRST. When an image comes back with `data: []` the SDK parses zero
   * images and says "No image generated." (above). When it comes back
   * WITH a `data` item whose picture sits under an unexpected key, the
   * SDK fails schema validation instead and says "Invalid JSON
   * response" — same cause, same remedy, entirely different sentence,
   * and this one fell through to the generic reply. Measured against a
   * gateway returning `data:[{image_base64}]`.
   *
   * The server log carries the shape that came back
   * (imageResponseShape in lib/ai/providers.js); this is only what the
   * reader is told, and it deliberately does not blame the model.
   */
  if (/invalid json response|type validation failed|response did not match/i.test(message)) {
    return (
      `${name} returned a response this app could not read. ` +
      "Please try again, or choose a different model from the model menu."
    );
  }

  console.error(`[chat] unclassified provider error (${modelId}):`, message);
  return genericReplyError(name);
}


/**
 * ⚠️ LOG HYGIENE, NOT CLASSIFICATION. Measured: with the 52x branch
 * sitting above the network one, a raw Cloudflare page already matches
 * on its status code, so reducing it changes no sentence any reader
 * sees — a sabotage that removes this fails no check, and that is
 * correct rather than a gap. What it still buys is the `console.error`
 * in the unclassified branch: without it, an unrecognised HTML error
 * puts an entire document in the server log.
 */

/** Does this look like a document rather than a sentence? */
function looksLikeHtml(text) {
  return /^\s*<(!doctype|html|head|body)\b/i.test(text) || /<html[\s>]/i.test(text);
}

/**
 * The status code out of an HTML error page, as a short string.
 *
 * CDNs put it in the title and the body ("Error 523", "523: Origin Is
 * Unreachable"). Anything unrecognisable becomes a fixed phrase rather
 * than markup, so the fallback branch logs something a person can read.
 */
function statusFromHtml(text) {
  const code = /\b(5\d{2}|4\d{2})\b/.exec(text);
  const reason = /(origin is unreachable|bad gateway|gateway time.?out|service unavailable|connection timed out)/i.exec(text);
  return [code ? code[1] : "", reason ? reason[1] : ""].filter(Boolean).join(" ")
    || "the provider returned an error page";
}
