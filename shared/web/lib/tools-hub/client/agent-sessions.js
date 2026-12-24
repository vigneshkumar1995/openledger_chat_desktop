/**
 * Agent-tool runs that outlive their page — one per tool, for the tab.
 * ------------------------------------------------------------------
 * An `agent` tool (components/tools-hub/workspaces/engines/agent-workspace.jsx)
 * is one Agentic Chat run, streamed with the chat's own thread controller.
 * The workspace used to dispose that controller on unmount: the run went on
 * at the server, but nothing here followed it — the leave warning ended, the
 * answer was never saved to the tool's History, and coming back showed an
 * empty page.
 *
 * The controller is now kept here, keyed by the tool's slug:
 *   - leaving the page does not dispose it, so the stream keeps arriving and
 *     coming back shows the run as it is now;
 *   - this store reports it to the leave warning while it runs (close /
 *     reload / log-out ask; in-app navigation does not);
 *   - a run that finishes with no page open is saved to History through the
 *     page-supplied `saveWhenAway`, exactly as the page would have saved it,
 *     and marked so it is never saved twice;
 *   - the thread id is written to sessionStorage while it runs, so after a
 *     reload the page can load that thread and pick the live run up again
 *     (the run is at the server; nothing is sent again).
 * Per-tab, like every module singleton here.
 */

import { setGeneration } from "@/lib/generation/active-generations";
import { agenticGenerationKind } from "@/lib/agentic-v2/generation-kind";
import { assistantView } from "@/lib/agentic-v2/thread-controller";
import { isPageLeaving } from "@/lib/tools-hub/client/run-registry";

const MARKER = (slug) => `tools-hub:active-agent:${slug}`;
const keepable = (v) => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));

/** slug -> { controller, client, asked, saveWhenAway, savedTurn, unsubscribe } */
const sessions = new Map();
/** slug -> number of open pages */
const pages = new Map();

function storage() {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function writeMarker(slug, marker) {
  try {
    if (marker) storage()?.setItem(MARKER(slug), JSON.stringify(marker));
    else storage()?.removeItem(MARKER(slug));
  } catch {
    /* storage blocked: the run still works, it just can't be picked up after a reload */
  }
}

/** What a reload left behind for this agent tool, or null. */
export function readAgentMarker(slug) {
  try {
    const raw = storage()?.getItem(MARKER(slug));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export const clearAgentMarker = (slug) => writeMarker(slug, null);

/** The first turn's view, as the workspace shows it (one tool run = one turn). */
export function agentTurnView(state) {
  const turn = state?.turns?.[0] ?? null;
  const view = turn && !turn.failed && turn.runIds.length ? assistantView(state, turn) : null;
  return { turn, view };
}

/** A turn that finished with something to keep (the workspace's own test). */
export function agentTurnFinished(state, view) {
  return Boolean(view) && !view.running && !view.error && !view.cancelled && Boolean(state.threadId) && Boolean(view.text || view.cards?.length);
}

function follow(slug, session) {
  const state = session.controller.getSnapshot();
  const { turn, view } = agentTurnView(state);
  const running = Boolean(view?.running);
  setGeneration(`tool-agent:${slug}`, running ? agenticGenerationKind(state) : null);
  if (running && state.threadId) {
    writeMarker(slug, { threadId: state.threadId, values: session.askedKept, at: session.at });
  }
  // A reload cancels the stream as the page goes; keep the marker the reloaded page reconnects from.
  if (turn && view && !running && !isPageLeaving()) {
    writeMarker(slug, null);
    if (agentTurnFinished(state, view) && session.savedTurn !== turn.id && !pages.get(slug)) {
      session.savedTurn = turn.id;
      Promise.resolve(session.saveWhenAway?.(state, view)).catch(() => {});
    }
  }
}

/**
 * Hand this tool's new controller to the store (the previous one, if any, is
 * disposed — a new Run replaces it, as it did on the page).
 * @param {string} slug
 * @param {{controller:object, client:object, asked:object, saveWhenAway:(state, view)=>Promise<void>}} o
 */
export function setAgentSession(slug, { controller, client, asked, saveWhenAway }) {
  const prev = sessions.get(slug);
  if (prev && prev.controller !== controller) {
    prev.unsubscribe?.();
    prev.controller.dispose();
  }
  const askedKept = Object.fromEntries(Object.entries(asked || {}).filter(([, v]) => keepable(v)));
  const session = { controller, client, asked, askedKept, saveWhenAway, savedTurn: null, unsubscribe: null, at: Date.now() };
  sessions.set(slug, session);
  session.unsubscribe = controller.subscribe(() => follow(slug, session));
  follow(slug, session);
  return session;
}

/** The session a page coming back should show, or null. */
export const getAgentSession = (slug) => sessions.get(slug) ?? null;

/** What the current run was asked with, or null. */
export const getAgentToolAsked = (slug) => sessions.get(slug)?.asked ?? null;

/** A page is open on this tool: while one is, the page saves (not the store). Returns the close. */
export function openAgentPage(slug) {
  pages.set(slug, (pages.get(slug) ?? 0) + 1);
  return () => pages.set(slug, Math.max(0, (pages.get(slug) ?? 1) - 1));
}

/** The page saved this turn itself. */
export function markAgentTurnSaved(slug, turnId) {
  const s = sessions.get(slug);
  if (s) s.savedTurn = turnId;
}

export const isAgentTurnSaved = (slug, turnId) => sessions.get(slug)?.savedTurn === turnId;

/** Test-only. */
export function __resetAgentSessionsForTests() {
  for (const [slug, s] of sessions) {
    s.unsubscribe?.();
    s.controller.dispose?.();
    setGeneration(`tool-agent:${slug}`, null);
    writeMarker(slug, null);
  }
  sessions.clear();
  pages.clear();
}
