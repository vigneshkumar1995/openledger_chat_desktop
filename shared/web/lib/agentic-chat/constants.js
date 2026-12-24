/**
 * Agentic Chat — shared constants (client + server safe, no secrets).
 * ------------------------------------------------------------------
 * A question is routed to a small team of specialist AI workers (a
 * LangGraph graph running in a separate orchestration service), shown
 * live as each node runs, then combined into one answer. Every node's
 * LLM call is an ordinary gateway request under the user's own key —
 * same billing stance as Council mode, see lib/council/constants.js.
 */

import { msg } from "@/lib/i18n/msg";

export const AGENTIC_CHAT_PATH = "/agentic-chat";

/** The Library: everything Agentic Chat made. It moved out of /agentic-chat (user, 2026-12-18); next.config redirects the old address. */
export const LIBRARY_PATH = "/library";

/** Pro and above — same gate as Council mode. */
export const AGENTIC_CHAT_MIN_PLAN = "pro";

/**
 * Agentic Chat v2 is open to every signed-in plan (T1 contract): a Free
 * account is limited by its daily allowance and the Free tool list, both
 * enforced on the server. Rooms and the v1 screen keep AGENTIC_CHAT_MIN_PLAN.
 */
export const AGENTIC_V2_MIN_PLAN = "free";

/**
 * The graph this v1 slice runs, in display order. Kept in one place so
 * the UI's node list and the harness's actual graph.py structure stay
 * described the same way even though they're different codebases.
 */
export const AGENTIC_CHAT_NODES = [
  /* `label` is a msg() descriptor: render with tm(t, node.label). */
  { id: "router", label: msg("chat:agentic.nodes.router", "Routing your question") },
  { id: "general", label: msg("chat:agentic.nodes.general", "General Reasoning") },
  { id: "web_research", label: msg("chat:agentic.nodes.webResearch", "Web Research") },
  { id: "crypto_research", label: msg("chat:agentic.nodes.cryptoResearch", "Crypto Market Data") },
  { id: "news", label: msg("chat:agentic.nodes.news", "Latest News") },
  { id: "market_sentiment", label: msg("chat:agentic.nodes.marketSentiment", "Market Sentiment") },
  { id: "synthesizer", label: msg("chat:agentic.nodes.synthesizer", "Writing the answer") },
];

/** Every specialist id — everything between the router and the synthesizer. */
export const AGENTIC_CHAT_SPECIALIST_IDS = AGENTIC_CHAT_NODES.filter(
  (n) => n.id !== "router" && n.id !== "synthesizer",
).map((n) => n.id);

/** Saved as a run's finalAnswer when a run never got a real answer (stream
 *  ended with no `final`/`error` event, or the request threw). Shared by
 *  run-store.js (to skip embedding this text — see recallRelevant) and
 *  agentic-chat-screen.jsx (to keep it out of threadHistory sent back to
 *  the harness), so the two can't drift into checking different strings. */
export const UNFINISHED_ANSWER = "This didn't finish. Try asking again.";
