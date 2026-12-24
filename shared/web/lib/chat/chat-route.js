/**
 * Classic Chat's address for one model: /chat/<model-id>.
 * ------------------------------------------------------------------
 * A link that names a model (the /models/<slug> pages, the landing's
 * model ticker and its "Start an uncensored chat") opens a new chat with
 * that model chosen, if the reader can run it. It used to be
 * /chat?model=<id>; the path form replaced it (user, 2026-12-13) and old
 * links are redirected by middleware.js (legacyModelRedirect below).
 *
 * ⚠️ /chat/<segment> IS ALSO A CONVERSATION. The two are told apart by
 * shape: Classic Chat creates conversations as "c_" + a UUID (or, where
 * crypto.randomUUID is missing, a base-36 string; conversation-store-idb.js
 * createConversation), device-local ids start with "t_", and older links
 * carry a bare UUID. No model id looks like any of these. Anything else
 * is read as a model id. A segment that is neither a model this reader's
 * catalogue has nor a stored conversation opens a new chat on the
 * reader's current model at /chat (see lib/chat/use-model-route.js).
 *
 * Import-free on purpose: middleware.js and the marketing pages use it.
 */

export const CHAT_PATH = "/chat";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/* "c_…" (Classic Chat's own ids) and "t_…" (device-local). */
const PREFIXED_ID_RE = /^[ct]_[A-Za-z0-9_-]+$/;

/** True for a segment shaped like a Classic Chat conversation id. */
export function isConversationId(segment) {
  return typeof segment === "string" && (UUID_RE.test(segment) || PREFIXED_ID_RE.test(segment));
}

/**
 * The model id a /chat/<segment> address names, or null when the segment
 * is a conversation (or there is none).
 *
 * @param {string|undefined|null} segment the decoded path segment after /chat/
 */
export function modelIdFromSegment(segment) {
  if (typeof segment !== "string" || !segment || isConversationId(segment)) return null;
  return segment;
}

/** The chat with this model chosen: /chat/<id>. */
export function chatModelHref(id) {
  return `${CHAT_PATH}/${encodeURIComponent(id)}`;
}

/**
 * An old /chat?model=<id> link: the model id it names, or null when the
 * request is anything else. Only the bare /chat carries it; on
 * /chat/<id> a stray ?model= is left alone.
 *
 * @param {string} pathname
 * @param {URLSearchParams} searchParams
 */
export function legacyModelRedirect(pathname, searchParams) {
  if (pathname !== CHAT_PATH && pathname !== `${CHAT_PATH}/`) return null;
  const id = searchParams?.get("model");
  return id ? id : null;
}
