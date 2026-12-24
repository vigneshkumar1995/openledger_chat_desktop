/**
 * Cached turn views: the same inputs give the SAME view object.
 * ------------------------------------------------------------------
 * A streaming run changes the thread state on every event, and the screen
 * used to rebuild every turn's view (turnView → new objects) each time, so
 * nothing below it could skip a render. Here a turn's view is cached by the
 * identity of the turn, its run state(s) and the approval decisions: a turn
 * whose runs didn't change keeps its view object, and React.memo'd parts
 * (TurnBody, CardView, StepTimeline) skip it.
 *
 * Inside the turn that IS changing, the new view reuses the previous one's
 * cards, timeline rows and sources wherever they are shallow-equal, so only
 * the parts that moved get new identities (a streaming answer leaves the
 * cards and the timeline alone).
 *
 * Views are read-only: callers must never mutate one.
 */

import { turnView } from "./reducer";

/** Shown while POST /runs is in flight, before the turn has a run id. */
const EMPTY_VIEW = {
  text: "",
  timeline: Object.freeze([]),
  cards: Object.freeze([]),
  sources: Object.freeze([]),
  usage: null,
  task: null,
  error: null,
  cancelled: false,
  stopReason: null,
  remaining: Object.freeze([]),
  refused: false,
  refusedReason: null,
  lastRunId: null,
  progress: null,
  steps: Object.freeze([]),
  lane: null,
  engine: null,
  startedAt: null,
  endedAt: null,
};

export const CONNECTING_VIEW = Object.freeze({
  status: "running",
  running: true,
  ...EMPTY_VIEW,
});

function upgradeView(upgrade) {
  return Object.freeze({
    status: "finished",
    running: false,
    ...EMPTY_VIEW,
    upgrade: Object.freeze({ code: upgrade.code, details: upgrade.details || {} }),
  });
}

/** turn object -> {runs, decisions, base, view} */
const cache = new WeakMap();

function sameList(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/** Shallow equality; `depth` 2 also compares nested plain objects one level down (a card's data). */
function shallowEqual(a, b, depth = 1) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    const x = a[k];
    const y = b[k];
    if (x === y) continue;
    if (depth > 1 && x && y && typeof x === "object" && typeof y === "object" && shallowEqual(x, y, depth - 1)) continue;
    return false;
  }
  return true;
}

/** `next` with each element replaced by its equal in `prev` (same position); prev itself when nothing changed. */
function reuseList(prev, next, depth) {
  if (!Array.isArray(prev) || !Array.isArray(next)) return next;
  let changed = prev.length !== next.length;
  const out = next.map((item, i) => {
    const old = prev[i];
    if (old !== undefined && shallowEqual(old, item, depth)) return old;
    changed = true;
    return item;
  });
  return changed ? out : prev;
}

/** Structural sharing between a turn's previous view and its new one. */
export function shareView(prev, next) {
  if (!prev || !next) return next;
  return {
    ...next,
    cards: reuseList(prev.cards, next.cards, 2),
    timeline: reuseList(prev.timeline, next.timeline, 1),
    sources: reuseList(prev.sources, next.sources, 1),
    steps: reuseList(prev.steps, next.steps, 1),
    remaining: reuseList(prev.remaining, next.remaining, 1),
  };
}

function withDecisions(view, decisions) {
  if (!decisions) return view;
  let touched = false;
  const cards = view.cards.map((c) => {
    if (c.kind === "approval" && decisions[c.id] && c.data.status !== "resolved") {
      touched = true;
      return { ...c, data: { ...c.data, status: "deciding", decision: decisions[c.id] } };
    }
    return c;
  });
  return touched ? { ...view, cards } : view;
}

/**
 * A STORED turn (loaded from history) that a continuation run now extends
 * (an approval decided after a reload, or a continuation resumed after
 * one): the saved answer first, then the live runs. A saved approval card
 * shows the decision the continuation carries (or the one just made here).
 * @param {object} stored the turn's saved view
 * @param {object} live turnView of the continuation runs
 * @param {Record<string,string>|null} [decisions] approval_id → decision made in this tab
 */
export function mergeStoredView(stored, live, decisions = null) {
  if (!stored) return live;
  if (!live) return stored;
  const resolved = { ...(decisions || {}) };
  for (const c of live.cards || []) if (c.kind === "approval" && c.data?.status === "resolved" && c.data.decision) resolved[c.id] = c.data.decision;
  const storedCards = (stored.cards || []).map((c) =>
    c?.kind === "approval" && resolved[c.id] && c.data?.status !== "resolved" ? { ...c, data: { ...c.data, status: "resolved", decision: resolved[c.id] } } : c,
  );
  const approvalIds = new Set(storedCards.filter((c) => c?.kind === "approval").map((c) => c.id));
  const liveCards = (live.cards || []).filter((c) => !(c.kind === "approval" && approvalIds.has(c.id)));
  // Saved before its approval was answered: the saved text is only the "needs your approval" line.
  const staged = (stored.cards || []).some((c) => c?.kind === "approval" && c.data?.kind === "tool" && ["pending", "deciding"].includes(c.data?.status));
  const storedText = staged && typeof live.text === "string" && live.text.trim() ? "" : stored.text;
  const seen = new Set();
  // The continuation's sources first: its answer's "[n]" is the n-th of its own list.
  const sources = [...(live.sources || []), ...(stored.sources || [])].filter((src) => {
    const key = typeof src === "object" && src ? src.url || JSON.stringify(src) : String(src);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    ...live,
    text: [storedText, live.text].filter((t) => typeof t === "string" && t.trim()).join("\n\n"),
    cards: [...storedCards, ...liveCards],
    sources,
    task: live.task || stored.task || null,
    lane: stored.lane || live.lane || null,
  };
}

/**
 * The view of one turn's assistant side (live or stored), cached.
 * Same result as the uncached version; unchanged inputs → the same object.
 */
export function cachedAssistantView(state, turn) {
  if (!turn) return null;
  if (turn.runIds?.length) {
    const runs = turn.runIds.map((id) => state?.runs?.[id]);
    const decisions = state?.decisions || null;
    const hit = cache.get(turn);
    if (hit && sameList(hit.runs, runs)) {
      if (hit.decisions === decisions) return hit.view;
      const view = shareView(hit.view, withDecisions(hit.base, decisions));
      cache.set(turn, { ...hit, decisions, view });
      return view;
    }
    const live = turnView(runs);
    const base = turn.stored ? mergeStoredView(turn.stored, live, decisions) : live;
    const view = shareView(hit?.view, withDecisions(base, decisions));
    cache.set(turn, { runs, decisions, base, view });
    return view;
  }
  if (turn.stored) return turn.stored;
  if (turn.upgrade) {
    const hit = cache.get(turn);
    if (hit?.upgrade === turn.upgrade) return hit.view;
    const view = upgradeView(turn.upgrade);
    cache.set(turn, { upgrade: turn.upgrade, view });
    return view;
  }
  if (turn.failed) return null;
  if (state?.connection === "connecting") return CONNECTING_VIEW;
  return null;
}
