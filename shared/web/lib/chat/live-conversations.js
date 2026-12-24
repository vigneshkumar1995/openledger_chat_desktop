/**
 * Conversations with an answer still being produced in the background,
 * that have NOTHING SAVED yet — so History would otherwise hide them.
 * ------------------------------------------------------------------
 * ⚠️ WHY (2026-12-11). Recent Chats hides a conversation with no
 * messages, and a Compare turn writes its question AND answers only when
 * the run settles (lib/council/run-registry.js persistQuietly). Leaving
 * Compare mid-run therefore left no History row to come back through
 * until the run ended. Media jobs already earn their row the same way
 * (runningMediaJobConversationIds); this is the shared, import-free
 * version for everything else, so the council registry does not have to
 * import the conversation repository that imports it.
 *
 * Read by lib/chat/conversation-repository.js (list keepIds) and
 * lib/chat/use-sidebar-history.js (re-read when the set changes — which
 * is also what puts a finished, just-saved answer into History while the
 * reader is on another page).
 */

/** id -> Set(source) — one conversation can be live for more than one reason. */
const live = new Map();
const listeners = new Set();

function emit() {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* one bad listener must not stop the others */
    }
  }
}

/** Mark (on=true) or clear a conversation as live for `source`. */
export function setLiveConversation(id, source, on) {
  if (!id || !source) return;
  const sources = live.get(id);
  if (on) {
    if (sources?.has(source)) return;
    if (sources) sources.add(source);
    else live.set(id, new Set([source]));
    emit();
    return;
  }
  if (!sources?.delete(source)) return;
  if (!sources.size) live.delete(id);
  emit();
}

/** Ids of conversations live for any reason. */
export function liveConversationIds() {
  return new Set(live.keys());
}

export function subscribeLiveConversations(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function __resetLiveConversationsForTests() {
  live.clear();
  listeners.clear();
}
