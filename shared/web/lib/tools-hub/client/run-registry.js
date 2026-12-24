/**
 * Tool runs that outlive their page — one per tool, for the tab.
 * ------------------------------------------------------------------
 * A tool run used to live in its workspace (use-tool-run.js), and leaving
 * the page aborted the request — the server then aborted the model call
 * (lib/tools-hub/server/http.js), so the work was lost and the leave
 * warning had to hold in-app navigation to protect it.
 *
 * The stream, the job polling and the folded state now live here, keyed by
 * the tool's slug, and the workspace only subscribes. Leaving the page
 * stops nothing; coming back shows the run as it is now (still going, or
 * finished). The same patterns as the chat's run registries:
 *   - reported to the leave warning by THIS store, not the screen, so the
 *     close / reload / log-out prompts hold while the person is elsewhere
 *     (lib/generation/active-generations.js; no holdsNavigation);
 *   - a run that finishes with no page open is saved to the tool's History
 *     here (`saveWhenAway`); a page that is open saves it itself, as before,
 *     and marks it so it is never saved twice;
 *   - one run per tool: a second start while one is running is refused, so
 *     a double click or a return-and-click can't bill twice.
 *
 * ⚠️ A RELOAD STILL ENDS A STREAMED RUN. The request belongs to the page;
 * the server stops when it closes. What survives a reload is written to
 * sessionStorage (`tools-hub:active-run:<slug>`): the typed inputs, and the
 * video/audio job id once the stream hands one back — a job runs on the
 * server, so `resumeAfterReload` polls it again (no new job, no new charge).
 * A streamed run that was cut off is reported as such (`interrupted`) so
 * the page can say so, with the prompt back in the form.
 *
 * Per-tab, like every module singleton here (see module-singletons-are-per-tab).
 */

import { setGeneration } from "@/lib/generation/active-generations";
import { pollJob } from "./jobs";
import { runTool } from "./run";
import { IDLE_RUN, hasOutput, runReducer } from "./run-state";

const MARKER = (slug) => `tools-hub:active-run:${slug}`;
const keepable = (v) => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));

/** slug -> entry */
const runs = new Map();
const listeners = new Map();

/*
 * The tab is being reloaded or closed. The browser cancels the run's request
 * as the page goes, which reads like a failed run — but the marker must
 * survive it, since it is exactly what the reloaded page looks for.
 */
let leaving = false;
if (typeof window !== "undefined") {
  // Capture phase: runs before every ordinary pagehide listener on window —
  // one registered earlier ends the run as a side effect, and the flag must already be set.
  window.addEventListener("pagehide", () => (leaving = true), { capture: true });
  window.addEventListener("pageshow", () => (leaving = false), { capture: true });
}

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
    /* storage blocked: the run still works, it just won't survive a reload */
  }
}

/** What a reload left behind for this tool, or null. */
export function readRunMarker(slug) {
  try {
    const raw = storage()?.getItem(MARKER(slug));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export const clearRunMarker = (slug) => writeMarker(slug, null);

const keptValues = (values) => Object.fromEntries(Object.entries(values || {}).filter(([, v]) => keepable(v)));

function emit(slug) {
  listeners.get(slug)?.forEach((fn) => fn());
}

function report(slug, entry) {
  setGeneration(`tool:${slug}`, entry && entry.state.phase === "running" ? entry.kind : null);
}

function settle(slug, entry) {
  // Finished (or failed): nothing left to protect or to resume after a reload.
  if (entry.state.phase !== "running") {
    if (leaving) return;
    /*
     * One task later, not now: a reload cancels the request as the page
     * starts to go — before any pagehide listener can say so — and that reads
     * as a failed run. An unloading page never runs the timer, so the marker
     * survives for the reloaded page; a page that stays clears it a tick late.
     */
    setTimeout(() => {
      if (!leaving && runs.get(slug) === entry && entry.state.phase !== "running") writeMarker(slug, null);
    }, 0);
    if (entry.state.phase === "done" && hasOutput(entry.state) && !entry.saved && !listeners.get(slug)?.size) {
      entry.saved = true;
      Promise.resolve(entry.saveWhenAway?.({ values: entry.submitted, run: entry.state, fields: entry.fields })).catch(() => {});
    }
  }
}

const idleEntry = () => ({ state: IDLE_RUN, kind: null, controller: new AbortController(), fetch: null, sleep: undefined, fields: null, submitted: null, saveWhenAway: null, saved: true, polling: null, jobController: null });

function dispatch(slug, action) {
  // A gate can open before any run (a guest pressing Generate): give it an idle entry to live on.
  if (!runs.has(slug) && (action.type === "gate" || action.type === "dismiss")) runs.set(slug, idleEntry());
  const entry = runs.get(slug);
  if (!entry) return;
  if (action.type === "gate" && (entry.state.gate ?? null) === (action.gate ?? null)) return;
  const next = runReducer(entry.state, action);
  if (next === entry.state) return;
  entry.state = next;
  report(slug, entry);
  pollWhenJob(slug, entry);
  settle(slug, entry);
  emit(slug);
}

function pollWhenJob(slug, entry) {
  const job = entry.state.job;
  if (!job?.id || entry.polling === job.id || entry.state.media || entry.state.phase !== "running") return;
  entry.polling = job.id;
  // The job id is what a reload needs to pick the run up again.
  writeMarker(slug, { ...readRunMarker(slug), job });
  const controller = new AbortController();
  entry.jobController = controller;
  pollJob(job.id, { fetch: entry.fetch, sleep: entry.sleep, signal: controller.signal, onStatus: (status) => dispatch(slug, { type: "job", status }) });
}

/** The run shown for this tool now (IDLE_RUN when there is none). */
export function getToolRun(slug) {
  return runs.get(slug)?.state ?? IDLE_RUN;
}

/** The inputs the current run was started with, or null. */
export function getToolRunSubmitted(slug) {
  return runs.get(slug)?.submitted ?? null;
}

export function subscribeToolRun(slug, fn) {
  if (!listeners.has(slug)) listeners.set(slug, new Set());
  listeners.get(slug).add(fn);
  return () => listeners.get(slug)?.delete(fn);
}

export const isToolRunning = (slug) => getToolRun(slug).phase === "running";

/**
 * Start a run. Refused (resolves `{status: "busy"}`) while this tool already
 * has one running — the page disables Run too, this is the guard behind it.
 * @param {string} slug
 * @param {{fields:object[], values:object, submitted?:object, kind:string, fetch:Function, sleep?:Function,
 *          saveWhenAway?:(o:{values,run,fields})=>Promise<void>}} o
 */
export async function startToolRun(slug, { fields, values, submitted = values, kind, fetch: doFetch, sleep, saveWhenAway }) {
  if (isToolRunning(slug)) return { status: "busy" };
  runs.get(slug)?.jobController?.abort();
  const controller = new AbortController();
  const entry = { state: IDLE_RUN, kind, controller, fetch: doFetch, sleep, fields, submitted, saveWhenAway, saved: false, polling: null, jobController: null };
  runs.set(slug, entry);
  writeMarker(slug, { values: keptValues(submitted), at: Date.now() });
  dispatch(slug, { type: "start" });
  const outcome = await runTool({ slug, fields, values, fetch: doFetch, signal: controller.signal, onEvent: (event) => dispatch(slug, { type: "event", event }) });
  if (runs.get(slug) !== entry) return outcome;
  // A deliberate stop (stopToolRun) ends the run outright, so it no longer reads as running.
  dispatch(slug, controller.signal.aborted ? { type: "reset" } : { type: "finish", outcome });
  return outcome;
}

/**
 * After a reload: a video / audio job the stream had handed back runs on the
 * server, so poll it again. Returns true when a job was picked up.
 */
export function resumeToolJob(slug, { job, submitted, fields, kind, fetch: doFetch, sleep, saveWhenAway }) {
  if (!job?.id || isToolRunning(slug)) return false;
  const entry = { state: { ...IDLE_RUN, phase: "running", job, sawDone: true }, kind, controller: new AbortController(), fetch: doFetch, sleep, fields, submitted, saveWhenAway, saved: false, polling: null, jobController: null };
  runs.set(slug, entry);
  report(slug, entry);
  pollWhenJob(slug, entry);
  emit(slug);
  return true;
}

/** The page has saved this run to History itself; the store must not save it again. */
export function markToolRunSaved(slug, run) {
  const entry = runs.get(slug);
  if (entry && entry.state === run) entry.saved = true;
}

export const isToolRunSaved = (slug) => Boolean(runs.get(slug)?.saved);

/** The page's gate / dismiss actions on the shared run. */
export const toolRunAction = (slug, action) => dispatch(slug, action);

/** Stop a run (nothing calls this on navigation — only an explicit stop would). */
export function stopToolRun(slug) {
  const entry = runs.get(slug);
  entry?.controller.abort();
  entry?.jobController?.abort();
}

/** Test-only. */
/** True once the tab has started reloading / closing (agent-sessions keeps its marker then too). */
export const isPageLeaving = () => leaving;

/** Test hook: pretend the page is (or is no longer) going away. */
export function __setLeavingForTests(value) {
  leaving = Boolean(value);
}

export function __resetToolRunsForTests() {
  leaving = false;
  for (const [slug, entry] of runs) {
    entry.controller.abort();
    entry.jobController?.abort();
    setGeneration(`tool:${slug}`, null);
    writeMarker(slug, null);
  }
  runs.clear();
  listeners.clear();
}
