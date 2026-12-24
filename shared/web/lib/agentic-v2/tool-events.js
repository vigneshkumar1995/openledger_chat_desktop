/**
 * Tool page funnel events (T1 T9). Client + server safe.
 * ------------------------------------------------------------------
 * The app had no analytics mechanism of its own, so these go to our own
 * BFF route (POST /api/agentic/v2/tool-events), which writes one
 * structured log line per event for the per-page report. An event is
 * ONLY {event, slug} (+ the plan the server knows): never the prompt,
 * a file name, or anything typed.
 *
 *   page_view         a tool page was shown
 *   prompt_started    Generate or an example was pressed on a tool page
 *   signup_from_tool  a prompt kept while signed out was picked up signed in
 *   first_result      the run started from a tool page finished with a result
 *   inline_finished   an answer shown on the tool page itself finished (I2)
 *   inline_opened_chat  "Continue in chat" (or "Open in chat") from an inline answer
 *   guest_trial_started   a signed-out visitor's free preview started on an inline page (G2)
 *   guest_trial_finished  that preview finished with an answer
 *   guest_trial_limit     that preview was refused: the guest daily allowance is used up
 */

export const TOOL_EVENTS = Object.freeze([
  "page_view", "prompt_started", "signup_from_tool", "first_result", "inline_finished", "inline_opened_chat",
  "guest_trial_started", "guest_trial_finished", "guest_trial_limit",
]);
export const TOOL_EVENTS_URL = "/api/agentic/v2/tool-events";

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** A clean event, or null (unknown event, odd slug, or anything else at all). */
export function cleanToolEvent(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { event, slug } = raw;
  if (!TOOL_EVENTS.includes(event)) return null;
  if (typeof slug !== "string" || slug.length > 60 || !SLUG_RE.test(slug)) return null;
  return { event, slug };
}

/** Fire and forget: never throws, never blocks the page, never sends text. */
export function trackToolEvent(event, slug, { fetch: f } = {}) {
  const clean = cleanToolEvent({ event, slug });
  if (!clean) return false;
  const doFetch = f || (typeof fetch === "function" ? fetch : null);
  if (!doFetch) return false;
  try {
    const p = doFetch(TOOL_EVENTS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(clean),
      credentials: "same-origin",
      keepalive: true,
    });
    p?.catch?.(() => {});
  } catch {
    /* analytics never breaks the page */
  }
  return true;
}
