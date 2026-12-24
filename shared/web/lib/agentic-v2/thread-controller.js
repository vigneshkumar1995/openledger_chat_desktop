/**
 * One v2 thread in the browser: turns, the runs feeding them, and the
 * actions on them. Framework-free (subscribe/getSnapshot), so React reads
 * it with useSyncExternalStore and tests drive it directly.
 * ------------------------------------------------------------------
 * A turn is one user message and everything the assistant did for it.
 * Its assistant side is either LIVE (runIds → RunState via the reducer;
 * approval continuations append more runIds) or STORED (loaded from
 * Studio or IndexedDB after the fact: text, cards, sources, status).
 *
 * Modes:
 *   synced     Studio is the record. The harness commits the turns
 *              (persist=true); this only reads them back.
 *   device     IndexedDB only (persist=false, history sent by the client).
 *   temporary  nothing is kept anywhere (persist=false, tmp_ thread).
 */

import { initialRunState, isRunActive, reduceRun, turnView } from "./reducer";
import { TERMINAL_TYPES } from "./protocol";
import { cachedAssistantView, mergeStoredView } from "./view-cache";
import { ulid } from "./ids";
import { MAX_INLINE_IMAGE_CHARS, MAX_INLINE_IMAGES, MAX_INLINE_TOTAL_CHARS, inlineThreadImages, isLabel, labelsMap, mentionedLabels, pinLabels, threadImages } from "./labels";
import { MAX_FILES_PER_RUN } from "./files";
import { cleanDocuments } from "./embed";
import { cleanTextDocuments } from "./text-documents";
import { browserTimezone } from "./scheduled";
import { tx } from "@/lib/i18n/translate";
import { shrinkInlineDataUrl } from "./inline-shrink";
import { attachmentRefs, restoreAttachments } from "./thread-repository";
import { applyKeptPicsToTurns, keepPic, loadKeptPics } from "./pic-keep";
import { noteSpendUsd } from "@/lib/billing/usage-store";
import { isSoulThreadUpgrade } from "./souls";
import { isHardRefusal, threadHasChildSafetyRefusal } from "./lane";

export const MODES = ["synced", "device", "temporary"];

/**
 * One notification per animation frame while a run streams. rAF stops in a
 * background tab (and doesn't exist in node tests), so a timer fires too:
 * whichever comes first wins. Returns a cancel function.
 */
export function scheduleFrame(cb) {
  let done = false;
  let raf = null;
  let timer = null;
  const cancel = () => {
    done = true;
    if (raf !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
    clearTimeout(timer);
  };
  const run = () => {
    if (done) return;
    cancel();
    cb();
  };
  const visible = typeof document === "undefined" || !document.hidden;
  if (visible && typeof requestAnimationFrame === "function") raf = requestAnimationFrame(run);
  timer = setTimeout(run, raf === null ? 0 : 100);
  return cancel;
}

/** Events shown at once (not coalesced): the run ending, an error, an approval. */
export function isUrgentEvent(event) {
  if (!event) return true;
  if (TERMINAL_TYPES.has(event.type) || event.type === "APPROVAL_REQUIRED" || event.type === "APPROVAL_RESOLVED") return true;
  return event.type === "TOOL_CALL_END" && event.status === "awaiting_approval";
}

function emptyState(mode, threadId) {
  return {
    mode,
    threadId: threadId || null,
    title: null,
    turns: [],
    runs: {},
    runMeta: {},
    connection: "idle",
    error: null, // {code, message, fallback?, status?}
    laneNotice: null, // "mature_off_thread": an Unfiltered chat's last run went standard (Mature content off)
    loading: false,
    decisions: {}, // approval_id -> "approved"|"rejected" (optimistic)
    files: [], // the thread's files (public file shape), newest last; sent with every run
    // Phase 3: where this chat runs. projectId (M5) is sent for a new synced
    // chat only (a saved chat keeps Studio's); assistantId (M7) undefined =
    // "the thread's own", null = none; memory=false = "don't use memory in this chat".
    projectId: null,
    assistantId: undefined,
    soulId: undefined,
    memory: true,
    // RW2-1: Studio's cursor for the page before the oldest loaded message (null = nothing earlier).
    nextBeforeSeq: null,
    loadingEarlier: false,
    labelPins: null, // image labels pinned before an earlier page went in front (labels.js)
  };
}

/**
 * An earlier page of turns, joined to the turns already shown: a page
 * boundary can split a question from its answer, which then loads as an
 * answer-only turn (`orphan_…`) at the top. The earlier page's last
 * question takes that answer back; the joined turn is marked `joined`.
 */
export function joinPages(earlier, current) {
  const list = [...(earlier || [])];
  const first = current?.[0];
  const last = list[list.length - 1];
  if (first && last && String(first.id).startsWith("orphan_") && !last.stored && !last.runIds?.length && first.stored) {
    list[list.length - 1] = { ...last, stored: first.stored, messageId: first.messageId, assistantRunId: first.assistantRunId, joined: true };
  }
  return list;
}

/**
 * A5: the picture itself, kept on the turn of a chat that is not synced (it
 * was never uploaded, and the blob: preview can't be sent), so a retry and
 * "@img1" in a later message still have it. Bounded like the inline images
 * (labels.js); it is the same string the send already holds in memory.
 */
function keptPicture(a, synced) {
  if (synced || a.asset_id || typeof a.data_url !== "string" || !a.data_url.startsWith("data:image/") || a.data_url.length > MAX_INLINE_IMAGE_CHARS) return {};
  return { data_url: a.data_url, ...(a.unsaved === true ? { unsaved: true } : {}) };
}

/** The run ids a turn stands for: its live runs and the runs its saved question/answer came from. */
const turnRunIds = (t) => [...(t.runIds || []), t.run_id, t.assistantRunId].filter((x) => typeof x === "string" && x);

/**
 * A loaded thread joined with the turns already on screen (A2): turns made
 * here while it loaded (a message sent before the list arrived) are kept
 * after the saved ones. A saved turn for the same run (or with the same id)
 * gives way to the one on screen, which may still be streaming.
 */
export function mergeLoadedTurns(loaded, current) {
  if (!current?.length) return loaded;
  const ids = new Set(current.map((t) => t.id));
  const runs = new Set(current.flatMap(turnRunIds));
  const saved = loaded.filter((t) => !ids.has(t.id) && !turnRunIds(t).some((r) => runs.has(r)));
  return [...saved, ...current];
}

/**
 * @param {object} deps
 * @param {ReturnType<import("./run-client").createRunClient>} deps.client
 * @param {object} deps.repo thread repository for this mode (see thread-repository.js)
 * @param {string} [deps.mode]
 * @param {string} [deps.threadId]
 * @param {(threadId:string) => void} [deps.onThreadId] the thread got its id (URL update)
 * @param {(turn:object, view:object) => void} [deps.onTurnDone]
 * @param {(dataUrl:string) => Promise<string>} [deps.shrinkImage] a large inline picture made smaller before it is sent back
 * @param {(usd:number|null) => void} [deps.onRunCost] a run seen running here just ended, with its USAGE cost (balance update)
 * @param {(cb:() => void) => () => void} [deps.schedule] coalesces streamed
 *   updates (default: one per animation frame); returns a cancel function
 */
/**
 * The numbers a refusal carries for its sheet (T1): the allowance
 * (used / limit / resets_at) and the plan a tool needs (min_plan). Only
 * these fields, only when they have the right type.
 */
export function refusalDetails(body) {
  if (!body || typeof body !== "object") return {};
  const out = {};
  for (const k of ["used", "limit"]) if (Number.isFinite(body[k])) out[k] = body[k];
  if (typeof body.resets_at === "string") out.resets_at = body.resets_at;
  if (typeof body.min_plan === "string") out.min_plan = body.min_plan;
  if (typeof body.age_confirmed === "boolean") out.age_confirmed = body.age_confirmed;
  return Object.keys(out).length ? { details: out } : {};
}

/**
 * Whether the screen must replace its controller. Only a different thread or
 * a different client/repo/mode/embed counts, never a re-created factory
 * function: React can drop a useCallback cache, and replacing the controller
 * then would abandon a run that is still starting.
 *
 * `built.threadId` is the chat the controller SHOWS: the id it was built
 * with, or the id a new chat got on this screen (the screen's onThreadId
 * writes it back). `built.route` is the route id seen when the screen last
 * checked. The route id names another chat only when it moved AND differs
 * from the chat shown:
 *   - a new chat's id is written with replaceState, which Next does not pass
 *     back as the page's id, so the route can stay null while a chat with an
 *     id is on screen; that unchanged null is not "open a new chat";
 *   - ⚠️ a route that DID move is compared with the chat shown, never with a
 *     remembered "own" id: after new chat X → open Y → back to X, the route
 *     equals X's id but the screen shows Y, and keeping Y would send the next
 *     message to Y under X's URL.
 * @param {{threadId?: string|null, route?: string|null, deps: object|null}} built what the current controller was made with
 * @param {string|null} threadId the route's thread id
 * @param {object} deps
 */
export function controllerNeedsRebuild(built, threadId, deps) {
  const prev = built?.deps;
  if (!prev) return true;
  if (Object.keys(deps).some((k) => prev[k] !== deps[k])) return true;
  if (built.threadId === threadId) return false;
  // The route did not move since the last check: this chat's own URL rewrite, not a navigation.
  return !("route" in built) || built.route !== threadId;
}

/**
 * What a reload needs to pick a run up again: the run, its turn, the question
 * and its pictures, and for a retry the run it replaces (the saved turn holding
 * that run is the one it streams into).
 */
function activePointer(run, turn, retryOf = null) {
  return {
    run_id: run.run_id,
    events_url: run.events_url,
    hv: run.harness_version,
    turn_id: turn.id,
    query: turn.user?.text || "",
    attachments: attachmentRefs(turn.user?.attachments),
    ...(retryOf ? { retry_of: retryOf } : {}),
  };
}

/**
 * Calls `cb` when the browser is back online or the tab is shown again, the
 * moments a run that lost its stream may be reachable again. Returns an unsubscribe.
 */
export function browserReconnects(cb) {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  const onVisible = () => {
    if (!document.hidden) cb();
  };
  window.addEventListener("online", cb);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.removeEventListener("online", cb);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/**
 * `upgradeInThread(code)`: a refused send whose code this says yes to becomes
 * the turn's in-thread reply (Sign in / See plans) instead of the error banner.
 */
export function createThreadController({ client, repo, mode = "synced", threadId = null, onThreadId, onTurnDone, shrinkImage = shrinkInlineDataUrl, schedule = scheduleFrame, onRunCost = noteSpendUsd, onReconnect = browserReconnects, upgradeInThread = isSoulThreadUpgrade } = {}) {
  let state = emptyState(mode, threadId);
  const listeners = new Set();
  const streams = new Map(); // runId -> AbortController
  const turnWaiters = new Map(); // turnId -> [resolve(view)]
  let disposed = false; // set by dispose(): a reply that lands later must not touch the screen
  // dispose({ onPendingRun }): told what became of a send that was still starting (the created run, or null).
  let onPendingRun = null;
  const reportPending = (created) => {
    const fn = onPendingRun;
    onPendingRun = null;
    try {
      fn?.(created);
    } catch {
      /* the caller's bookkeeping must not break the run */
    }
  };
  // blob: previews of pictures sent from the composer; the thread shows them, so it releases them.
  const sentPreviews = new Set();
  // Stop pressed while a run was still being created: it is cancelled the moment its id is known.
  let cancelWanted = false;
  // BUG-017: runs shown as "Lost the connection" while the harness may still be
  // running them (or already saved the answer). Picked up again on reconnect.
  const interrupted = new Map(); // runId -> {eventsUrl, gone}
  // On-device chats: `${runId}:${cardId}` → {b64, mime} of every generated picture seen (repo.keepRunPic).
  let runPics = {};
  const cancelIfWanted = (created) => {
    if (!cancelWanted || !created?.run_id) return;
    cancelWanted = false;
    client.cancel(created.run_id, created.harness_version).catch(() => {});
  };

  // The state always changes at once (getSnapshot is never stale); only the
  // listeners' wake-up is coalesced for streamed events. Anything else (user
  // actions, connection changes, the run ending) notifies at once, and takes
  // the pending streamed updates with it.
  let cancelPending = null;
  const notify = () => {
    if (cancelPending) {
      cancelPending();
      cancelPending = null;
    }
    listeners.forEach((l) => l());
  };
  const flushPending = () => {
    cancelPending = null;
    listeners.forEach((l) => l());
  };
  const set = (patch, { batch = false } = {}) => {
    state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
    if (!batch) return notify();
    if (!cancelPending) cancelPending = schedule(flushPending);
  };

  const updateTurn = (turnId, fn) =>
    set((s) => ({ turns: s.turns.map((t) => (t.id === turnId ? fn(t) : t)) }));

  /** An image card replayed without its picture (the harness no longer has it) gets the copy this device kept. */
  function withKeptRunPic(runId, event) {
    const card = event.card;
    const data = card?.kind === "image" ? card.data || {} : null;
    if (!data || data.asset_id || data.url || data.b64) return event;
    const kept = runPics[`${runId}:${card.id}`];
    return kept?.b64 ? { ...event, card: { ...card, data: { ...data, b64: kept.b64, mime: kept.mime || data.mime } } } : event;
  }

  function applyEvent(runId, raw) {
    const event = withKeptRunPic(runId, raw);
    if (state.mode === "device" && event.card?.kind === "image" && event.card.data?.b64) {
      runPics = { ...runPics, [`${runId}:${event.card.id}`]: { b64: event.card.data.b64, mime: event.card.data.mime } };
      Promise.resolve()
        .then(() => repo.keepRunPic?.(state.threadId, runId, event.card))
        .catch(() => {});
    }
    // A replayed backlog (reload, second tab) arrives in one read, so it is
    // folded in with a single render instead of one per event.
    const before = state.runs[runId];
    set((s) => ({ runs: { ...s.runs, [runId]: reduceRun(s.runs[runId] || initialRunState(runId), event) } }), { batch: !isUrgentEvent(event) });
    const after = state.runs[runId];
    if ((event.type === "CARD" || event.type === "TOOL_CALL_END") && event.card) keepPic(state.threadId, event.card);
    if (before && isRunActive(before) && !isRunActive(after)) onRunCost?.(after.usage?.cost_usd ?? null);
  }

  /**
   * The turn a run belongs to: a live run of it, or (a turn loaded from
   * history) the run its question or its saved answer came from. A stored
   * card carries its message's run id, so deciding a reloaded approval finds
   * its turn too.
   */
  function turnOfRun(runId) {
    if (!runId) return undefined;
    return state.turns.find((t) => t.runIds.includes(runId)) || state.turns.find((t) => t.run_id === runId || t.assistantRunId === runId);
  }

  /** The harness already saved the answer but this tab missed the stream (slow BFF, a 409 cancel). */
  async function hydrateFromSaved(runId) {
    if (!runId || !state.threadId || !repo.loadThread) return false;
    let loaded;
    try {
      loaded = await repo.loadThread(state.threadId);
    } catch {
      return false;
    }
    if (disposed) return false;
    const saved = (loaded?.turns || []).find((t) => turnRunIds(t).includes(runId));
    if (!saved?.stored || saved.stored.running) return false;
    const restored = applyKeptPicsToTurns(state.threadId, [saved])[0] || saved;
    const live = turnOfRun(runId);
    const status = saved.stored.cancelled ? "cancelled" : saved.stored.error ? "error" : "finished";
    set((s) => ({
      connection: "idle",
      turns: s.turns.map((t) =>
        t.id === live?.id || turnRunIds(t).includes(runId)
          ? { ...t, stored: restored.stored, messageId: restored.messageId, assistantRunId: restored.assistantRunId || t.assistantRunId }
          : t,
      ),
      runs: {
        ...s.runs,
        [runId]: { ...(s.runs[runId] || initialRunState(runId)), status, error: saved.stored.error || null },
      },
    }));
    if (live) finishTurn(live.id).catch(() => {});
    return true;
  }

  /** The active-run pointer for a continuation of `turn` from `prevRunId`, so a reload finds the turn again. */
  const continuationPointer = (turn, cont, prevRunId) => ({
    ...activePointer(cont, turn),
    prev_run_id: prevRunId || null,
    root_run_id: turn.run_id || turn.runIds[0] || null,
  });

  /** Local bookkeeping is best effort: a failing store must never keep the composer locked. */
  async function bestEffort(label, fn) {
    try {
      await fn();
    } catch (err) {
      console.warn(`[agentic-v2] could not ${label}:`, err?.message || err);
    }
  }

  /**
   * Start reading a run without awaiting it. If the stream itself throws,
   * the run is shown as interrupted (with Retry) and the composer unlocks,
   * instead of staying "running" forever.
   */
  function startStream(runId, eventsUrl, after = 0) {
    streamRun(runId, { eventsUrl, after }).catch((err) => {
      console.warn("[agentic-v2] the run stream failed:", err?.message || err);
      if (disposed) return;
      markInterrupted(runId, eventsUrl, false);
      const turn = turnOfRun(runId);
      if (turn) finishTurn(turn.id).catch(() => {});
    });
  }

  /** The stream can't be read any more: show the run as interrupted with Retry, and try again on reconnect. */
  function markInterrupted(runId, eventsUrl, gone) {
    let marked = false;
    set((s) => {
      const run = s.runs[runId] || initialRunState(runId);
      if (!isRunActive(run)) return { connection: "idle" };
      marked = true;
      const message = gone ? tx("agents:lib.threadController.runGone", "This run is no longer available.") : tx("agents:lib.threadController.lostConnection", "Lost the connection to this run.");
      return { runs: { ...s.runs, [runId]: { ...run, status: "error", error: { code: "interrupted", message, retryable: true } } }, connection: "idle" };
    });
    if (marked) interrupted.set(runId, { eventsUrl, gone });
  }

  /**
   * Back online (or the tab shown again): each interrupted run either has a
   * saved answer by now (a run the harness no longer streams) or is read
   * again from its last applied event. One run at a time, never while
   * another run streams, so the composer is never locked by two runs.
   */
  async function reattachInterrupted() {
    for (const [runId, { eventsUrl, gone }] of [...interrupted]) {
      if (disposed) return;
      const run = state.runs[runId];
      if (run?.status !== "error" || run.error?.code !== "interrupted") {
        interrupted.delete(runId);
        continue;
      }
      if (gone) {
        if (await hydrateFromSaved(runId)) interrupted.delete(runId);
        continue;
      }
      if (streams.size || state.connection === "connecting") return;
      interrupted.delete(runId);
      set((s) => ({ error: null, runs: { ...s.runs, [runId]: { ...s.runs[runId], status: "running", error: null } } }));
      startStream(runId, eventsUrl, run.lastSeq || 0);
      return;
    }
  }

  async function streamRun(runId, { eventsUrl, after = 0 }) {
    // A controller that was disposed (another chat opened) never opens a stream: nothing could stop it.
    if (disposed) return { state: "aborted" };
    streams.get(runId)?.abort();
    const ac = new AbortController();
    streams.set(runId, ac);
    // Only this stream's own entry is removed: a newer stream of the same run
    // (a second resume) must stay in the map, or dispose() could not stop it.
    const release = () => {
      if (streams.get(runId) === ac) streams.delete(runId);
    };
    let result;
    try {
      result = await client.stream({
        eventsUrl,
        after,
        signal: ac.signal,
        onEvent: (e) => applyEvent(runId, e),
        // A stream that was replaced or stopped no longer speaks for the connection.
        onStatus: (st) => !ac.signal.aborted && set({ connection: st.state }),
      });
    } finally {
      release();
    }
    if (result.state === "aborted" || disposed) return result;
    if (result.state === "lost" || result.state === "gone") {
      if (await hydrateFromSaved(runId)) return result;
      markInterrupted(runId, eventsUrl, result.state === "gone");
    } else {
      set({ connection: "idle" });
    }
    const turn = turnOfRun(runId);
    if (turn) await finishTurn(turn.id);
    return result;
  }

  async function finishTurn(turnId) {
    const turn = state.turns.find((t) => t.id === turnId);
    if (!turn) return;
    // A saved turn a continuation extended keeps its saved answer in front.
    const live = turnView(turn.runIds.map((id) => state.runs[id]));
    const view = turn.stored ? mergeStoredView(turn.stored, live, state.decisions) : live;
    if (view.running) return;
    repo.clearActiveRun?.(state.threadId);
    try {
      await repo.saveTurn?.(state.threadId, turn, view, { title: state.title });
    } catch (err) {
      console.warn("[agentic-v2] could not save the turn locally:", err?.message || err);
    }
    onTurnDone?.(turn, view);
    const waiters = turnWaiters.get(turnId) || [];
    turnWaiters.delete(turnId);
    waiters.forEach((w) => w(view));
  }

  /** Device and temporary chats: Studio has nothing, so the client sends its own history (never stored). */
  function historyForDevice(inline = [], { beforeTurnId = null } = {}) {
    const mediaOf = (turnId) => inline.filter((i) => i.turnId === turnId).map((i) => i.id);
    const out = [];
    for (const t of state.turns) {
      if (t.id === beforeTurnId) break;
      if (t.local) continue;
      // A turn whose lane is unknown counts as uncensored (same rule as the server, history.js).
      out.push({ role: "user", text: t.user.text, lane: t.lane || "uncensored", media_ids: [] });
      const view = t.stored || turnView(t.runIds.map((id) => state.runs[id]));
      const media = mediaOf(t.id);
      // child_safety: the BFF puts the chat in strict mode and the harness quarantines the turn (S6-A).
      const refused = view?.refused && isHardRefusal(view.refusedReason) ? { refused_reason: view.refusedReason } : {};
      if (view?.text || media.length || refused.refused_reason === "child_safety") out.push({ role: "assistant", text: view?.text || "", lane: t.lane || view?.lane || "uncensored", media_ids: media, ...refused });
    }
    // A retry leaves later turns out; strict mode must still reach the server. Empty text: never shown to a model.
    if (threadHasChildSafetyRefusal(state) && !out.some((m) => m.refused_reason === "child_safety")) {
      return [{ role: "assistant", text: "", lane: "standard", media_ids: [], refused_reason: "child_safety" }, ...out];
    }
    return out;
  }
  const sendsHistory = () => state.mode === "device" || state.mode === "temporary";
  const forRun = (inline) =>
    Promise.all(
      inline.map(async ({ id, data_url, label, lane, unsaved, prompt, minor_subject }) => ({
        id,
        data_url: await shrinkImage(data_url),
        label,
        lane,
        ...(unsaved === true ? { unsaved: true } : {}),
        ...(typeof prompt === "string" ? { prompt } : {}),
        ...(minor_subject === true ? { minor_subject: true } : {}),
      })),
    );

  // The documents (the extension's page, an attached text) each turn was sent
  // with, for its "Continue" (A4). Memory only: never stored, gone with the controller.
  const turnDocuments = new Map(); // turnId -> cleaned documents

  /**
   * The browser-only pictures to send with `query`: the ones it @-mentions
   * first (in mention order), then the newest, within the same count and
   * size budget, so a tagged older picture is never crowded out.
   */
  function inlineImagesFor(query) {
    const candidates = inlineThreadImages(state, { max: Infinity, totalChars: Infinity });
    const mentioned = mentionedLabels(query);
    const ordered = [
      ...mentioned.map((label) => candidates.find((img) => img.label === label)).filter(Boolean),
      ...candidates.filter((img) => !mentioned.includes(img.label)),
    ];
    const picked = [];
    let total = 0;
    for (const img of ordered) {
      if (picked.length >= MAX_INLINE_IMAGES) break;
      if (total + img.data_url.length > MAX_INLINE_TOTAL_CHARS) continue;
      total += img.data_url.length;
      picked.push(img);
    }
    return picked;
  }

  /** What every run of this thread carries, read from the state NOW (before a new turn is added). */
  function runContext(query = "") {
    const synced = state.mode === "synced";
    const threadFiles = synced ? state.files.slice(-MAX_FILES_PER_RUN) : [];
    return {
      synced,
      labels: synced ? labelsMap(threadImages(state)) : {},
      // Earlier pictures that live only in this tab (temporary/device chats, private models).
      inline: inlineImagesFor(query),
      threadFiles,
      newFiles: threadFiles.filter((f) => !f.sent),
      // Failed files go too: the BFF tells the agent each one couldn't be read and why.
      fileIds: threadFiles.filter((f) => f.status !== "deleted").map((f) => f.id),
    };
  }

  /**
   * The create-run body. ⚠️ send() and continueTurn() both build it here:
   * a continuation built on its own lost the thread's files, image labels,
   * assistant, timezone and page documents (A4).
   */
  async function createBody(ctx, { query, lane, intentHint, engine, memory, driver, attachments = [], continueFrom, retryOf, templateId, preset, documents = [], history }) {
    return {
      query,
      mode: state.mode,
      thread_id: state.threadId || undefined,
      lane,
      ...(lane && intentHint ? { intent_hint: intentHint } : {}),
      engine,
      memory,
      attachments: attachments.map((a) => {
        const ref = { ...(a.asset_id ? { asset_id: a.asset_id } : { data_url: a.data_url }), ...(a.unsaved === true ? { unsaved: true } : {}) };
        return ctx.synced && isLabel(a.label) ? { ...ref, label: a.label } : ref;
      }),
      ...(Object.keys(ctx.labels).length ? { labels: ctx.labels } : {}),
      ...(ctx.fileIds.length ? { file_ids: ctx.fileIds } : {}),
      ...(driver ? { driver } : {}),
      ...(continueFrom ? { continue_from: continueFrom } : {}),
      ...(retryOf?.runId ? { retry_of: retryOf.runId } : {}),
      ...(typeof templateId === "string" && templateId ? { template_id: templateId } : {}),
      // T1: the tool page this message came from (the BFF pins its lane and checks its plan).
      ...(typeof preset === "string" && preset ? { preset } : {}),
      ...(ctx.synced && state.projectId && !state.threadId ? { project_id: state.projectId } : {}),
      ...(typeof state.soulId === "string" && state.soulId ? { soul_id: state.soulId } : {}),
      ...(state.assistantId !== undefined && !state.soulId ? { assistant_id: state.assistantId } : {}),
      ...(history ? { history } : {}),
      ...(ctx.inline.length ? { thread_images: await forRun(ctx.inline) } : {}),
      ...(documents.length ? { documents } : {}),
      timezone: browserTimezone(),
    };
  }

  const stopReconnects = onReconnect?.(() => {
    reattachInterrupted().catch((err) => console.warn("[agentic-v2] could not pick the run up again:", err?.message || err));
  });

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    /** Wake the listeners now if streamed updates are waiting for the next frame. */
    flush() {
      if (cancelPending) notify();
    },

    /** Load a saved thread (synced: Studio; device: IndexedDB) and resume a live run. */
    async load(id) {
      if (!id) return;
      set({ loading: true, threadId: id, error: null });
      try {
        const loaded = await repo.loadThread(id);
        // Another chat was opened while this one loaded: leave it alone (no stream, no files).
        if (disposed) return;
        await loadKeptPics(id);
        if (repo.runPics) runPics = { ...(await repo.runPics(id).catch(() => ({}))), ...runPics };
        if (disposed) return;
        set((s) => ({
          // ⚠️ The composer is open while this loads: a message sent meanwhile
          // is a turn here that the saved list may not have yet. It stays
          // (after the saved turns) instead of being replaced, or its live run
          // would vanish from the screen; a saved copy of the same run gives way to it.
          turns: applyKeptPicsToTurns(id, mergeLoadedTurns(loaded?.turns || [], s.turns)),
          title: loaded?.title || s.title || null,
          loading: false,
          projectId: loaded?.thread?.project_id || null,
          ...(loaded?.thread?.soul_id && state.soulId === undefined ? { soulId: loaded.thread.soul_id } : {}),
          ...(loaded?.thread?.assistant_id && state.assistantId === undefined && !loaded?.thread?.soul_id ? { assistantId: loaded.thread.assistant_id } : {}),
          nextBeforeSeq: Number.isInteger(loaded?.nextBeforeSeq) ? loaded.nextBeforeSeq : null,
          labelPins: null,
        }));
        if (repo.listFiles) {
          // Studio lists an Unfiltered chat's own files only when asked (never for the mobile app).
          const includeUncensored = loaded?.thread?.has_uncensored === true || loaded?.thread?.lane === "uncensored";
          repo
            .listFiles(id, { includeUncensored })
            // Studio lists newest first; the state keeps the newest MAX_FILES_PER_RUN, oldest first.
            .then((files) => !disposed && set({ files: (files || []).filter((f) => f && f.status !== "deleted").slice(0, MAX_FILES_PER_RUN).reverse().map((f) => ({ ...f, sent: true })) }))
            .catch(() => {});
        }
      } catch (err) {
        if (disposed) return;
        set({ loading: false, error: { code: err?.status === 404 ? "thread_not_found" : "load_failed", message: err?.status === 404 ? tx("agents:lib.threadController.threadGone", "This conversation doesn't exist any more.") : tx("agents:lib.threadController.loadFailed", "Could not load this conversation.") } });
        return;
      }
      const active = repo.getActiveRun?.(id);
      if (!active?.run_id || disposed) return;
      // Inline pictures (device chats) don't fit the pointer: the repository keeps them aside.
      const kept = repo.activeRunAttachments ? await repo.activeRunAttachments(id, active.turn_id).catch(() => null) : null;
      if (disposed) return;
      await this.resume(kept ? { ...active, attachments: kept } : active);
    },

    /**
     * RW2-1: the page of history before the oldest loaded message (synced
     * chats; Studio pages back by `before_seq`). The earlier turns go in
     * front. Image labels already given are pinned first, so `@img3` keeps
     * naming the same picture; the earlier pictures get the next free numbers.
     * Resolves true when turns were added.
     */
    async loadEarlier() {
      const before = state.nextBeforeSeq;
      const id = state.threadId;
      if (!Number.isInteger(before) || !id || state.loadingEarlier || !repo.loadThread) return false;
      set({ loadingEarlier: true });
      let page;
      try {
        page = await repo.loadThread(id, { beforeSeq: before });
      } catch {
        if (!disposed && state.threadId === id) set({ loadingEarlier: false, error: { code: "load_failed", message: tx("agents:lib.threadController.loadEarlierFailed", "Could not load earlier messages.") } });
        return false;
      }
      if (disposed || state.threadId !== id) return false;
      set((s) => {
        // A turn shown here may be a retry of a question on the earlier page: it stands for that question.
        const have = new Set(s.turns.flatMap((t) => [t.id, t.retryOf]).filter(Boolean));
        const earlier = applyKeptPicsToTurns(id, joinPages(page?.turns || [], s.turns).filter((t) => !have.has(t.id)));
        const rest = earlier.some((t) => t.joined) ? s.turns.slice(1) : s.turns;
        return {
          labelPins: pinLabels(s),
          turns: [...earlier.map(({ joined, ...t }) => t), ...rest],
          nextBeforeSeq: Number.isInteger(page?.nextBeforeSeq) && page.nextBeforeSeq < before ? page.nextBeforeSeq : null,
          loadingEarlier: false,
        };
      });
      return true;
    },

    /**
     * Re-attach to a run (reload, second tab). Runs are never saved (only
     * finished turns are), so after a reload there is no cursor to resume
     * from: it replays from seq 0 so the timeline is rebuilt, then continues
     * live. A run this controller already holds resumes from its lastSeq.
     * The backlog is folded in with one render per frame (see applyEvent),
     * not one per event.
     */
    async resume({ run_id: runId, events_url: eventsUrl, hv, turn_id: turnId, query, prev_run_id: prevRunId, root_run_id: rootRunId, retry_of: retryOf, attachments }) {
      if (disposed) return { state: "aborted" };
      // A continuation (an approval or "Continue") names the run it continues.
      const prevIds = [prevRunId, rootRunId].filter((x) => typeof x === "string" && x);
      const ownRun = (t) => t.runIds.includes(runId) || t.run_id === runId || t.assistantRunId === runId;
      const byRun = state.turns.find(ownRun);
      // A retry replaces the answer of the turn holding the run it retried (a reloaded turn has Studio's id, not the browser's).
      const retried = !byRun && typeof retryOf === "string" && retryOf ? state.turns.find((t) => turnRunIds(t).includes(retryOf)) : null;
      // The run's own turn (replayed from seq 0, so its saved view gives way) …
      const own = byRun || retried || (prevIds.length ? null : state.turns.find((t) => t.id === turnId));
      // … or the turn it continues: that turn keeps its saved answer and the
      // continuation streams in after it (RW2-4), found by its id or by the
      // run it continues (a live turn's id is the browser's, not Studio's).
      const continued = !own && prevIds.length ? state.turns.find((t) => t.id === turnId || prevIds.some((p) => t.runIds.includes(p) || t.run_id === p || t.assistantRunId === p)) : null;
      const found = own || continued;
      // The question's pictures, kept with the pointer, for a turn that has none on screen.
      const pictures = restoreAttachments(attachments);
      const turn = found || { id: turnId || ulid(), user: { text: query || "", attachments: pictures }, runIds: [], createdAt: Date.now() };
      const withPictures = (t) => (t.user?.attachments?.length || !pictures.length ? t : { ...t, user: { ...t.user, attachments: pictures } });
      const runIdsOf = (t) => (t.id === retried?.id ? [runId] : t.runIds.includes(runId) ? t.runIds : [...t.runIds, runId]);
      const attach = (t) => ({ ...withPictures(t), runIds: runIdsOf(t), stored: continued ? t.stored : null });
      set((s) => ({
        turns: found ? s.turns.map((t) => (t.id === turn.id ? attach(t) : t)) : [...s.turns, attach(turn)],
        runMeta: { ...s.runMeta, [runId]: { eventsUrl, hv } },
        runs: { ...s.runs, [runId]: s.runs[runId] || initialRunState(runId) },
      }));
      return streamRun(runId, { eventsUrl, after: state.runs[runId]?.lastSeq || 0 });
    },

    /**
     * Send a message.
     *   attachments: [{asset_id, label?}|{data_url, label?}] plus display {preview, name}
     * The thread's files (addFile; synced only) ride along as `file_ids`;
     * the ones not sent before show on this turn. Every run also carries the `labels`
     * map of the thread's images, so `@img1` means the same picture to the
     * agent as on screen (plan §3.1).
     */
    /** Phase 3 context: {projectId?, assistantId?, soulId?, memory?} (only the keys given change). */
    setContext(ctx = {}) {
      const patch = {};
      if ("projectId" in ctx) patch.projectId = ctx.projectId || null;
      if ("soulId" in ctx) {
        patch.soulId = ctx.soulId ?? null;
        if (ctx.soulId) patch.assistantId = null;
      }
      if ("assistantId" in ctx) {
        patch.assistantId = ctx.assistantId ?? null;
        if (ctx.assistantId) patch.soulId = null;
      }
      if ("memory" in ctx) patch.memory = ctx.memory !== false;
      if (Object.keys(patch).length) set(patch);
    },

    /**
     * A question answered here without a run (a guest's video request gets the
     * video card): shown like any turn, never sent to the agent as history,
     * never retried and never saved.
     */
    addLocalTurn({ text, reply }) {
      const query = String(text || "").trim();
      if (!query || this.isRunning()) return null;
      const turn = {
        id: ulid(),
        local: true,
        user: { text: query, attachments: [] },
        runIds: [],
        createdAt: Date.now(),
        stored: { status: "finished", running: false, text: String(reply || ""), timeline: [], cards: [], sources: [], usage: null, task: null, error: null, cancelled: false, stopReason: null, remaining: [], refused: false, refusedReason: null, lane: null, driver: null },
      };
      set((s) => ({ turns: [...s.turns, turn], error: null, title: s.title || query.slice(0, 80) }));
      return { turn_id: turn.id, local: true };
    },

    async send({ text, attachments = [], lane, intentHint, engine = "react", memory = state.memory, driver, continueFrom, templateId, documents, preset, retryOf }) {
      const query = String(text || "").trim();
      if (!query || this.isRunning()) return null;
      cancelWanted = false;
      const ctx = runContext(query);
      const { synced, threadFiles, newFiles } = ctx;
      // Phase 5: the extension's page; text files read in the browser (never stored).
      const docList = Array.isArray(documents) ? documents : [];
      const fileDocs = cleanTextDocuments(docList.filter((d) => d?.kind === "file"));
      const pageDocs = [...cleanDocuments(docList.filter((d) => d?.kind !== "file")), ...fileDocs];
      for (const a of attachments) if (typeof a.preview === "string" && a.preview.startsWith("blob:")) sentPreviews.add(a.preview);
      // A retry is a new run of the SAME turn: one question on screen, the newest answer under it.
      const retried = retryOf?.turnId && !retryOf.newTurn ? state.turns.find((t) => t.id === retryOf.turnId) : null;
      // An edit (editTurn) is a retry with new words: the turn's question becomes them; a plain retry sends the same text.
      const turn = retried ? { ...retried, user: { ...retried.user, text: query }, runIds: [], stored: null, failed: false, upgrade: undefined, driver } : {
        id: ulid(),
        user: {
          text: query,
          // A kept inline picture is also its preview: a blob: preview can't be saved or shown after a reload.
          attachments: attachments.map((a) => {
            const kept = keptPicture(a, synced);
            return { kind: "image", asset_id: a.asset_id, label: a.label, preview: kept.data_url || a.preview, name: a.name, ...kept };
          }),
          files: newFiles.map((f) => ({ id: f.id, name: f.name, kind: f.kind, status: f.status })),
          ...(pageDocs[0]?.kind === "page" ? { page: { title: pageDocs[0].title, url: pageDocs[0].url, mode: pageDocs[0].mode } } : {}),
          ...(fileDocs.length ? { docs: fileDocs.map((d) => ({ name: d.name, mime: d.mime })) } : {}),
        },
        runIds: [],
        createdAt: Date.now(),
        engine,
        ...(driver ? { driver } : {}),
      };
      if (pageDocs.length) turnDocuments.set(turn.id, pageDocs);
      set({ files: threadFiles.map((f) => ({ ...f, sent: true })) });
      set((s) => ({
        turns: retried ? s.turns.map((t) => (t.id === turn.id ? turn : t)) : [...s.turns, turn],
        error: null,
        connection: "connecting",
        title: s.title || query.slice(0, 80),
      }));

      let created;
      try {
        created = await client.create(
          await createBody(ctx, {
            query,
            lane,
            intentHint,
            engine,
            memory,
            driver,
            attachments,
            continueFrom,
            retryOf,
            templateId,
            preset,
            documents: pageDocs,
            history: sendsHistory() ? (retryOf?.turnId ? historyForDevice(ctx.inline, { beforeTurnId: retryOf.turnId }) : historyForDevice(ctx.inline).slice(0, -1)) : undefined,
          }),
        );
      } catch (err) {
        if (disposed) {
          reportPending(null);
          return null;
        }
        const extra = refusalDetails(err?.body);
        const unsent = new Set(newFiles.map((f) => f.id));
        set((s) => ({ files: s.files.map((f) => (unsent.has(f.id) ? { ...f, sent: false } : f)) }));
        const error = { code: err?.code || "send_failed", message: err?.message || tx("agents:lib.threadController.sendFailed", "Could not start the run."), status: err?.status, fallback: err?.body?.fallback, ...extra };
        if (retried) {
          // The retry never started: the answer it was meant to replace stays.
          updateTurn(turn.id, () => retried);
          set({ connection: "idle", error });
          return null;
        }
        if (upgradeInThread(err?.code)) {
          updateTurn(turn.id, (t) => ({ ...t, failed: true, upgrade: { code: err.code, details: extra.details || {} } }));
          set({ connection: "idle", error: null });
          return null;
        }
        updateTurn(turn.id, (t) => ({ ...t, failed: true }));
        set({ connection: "idle", error });
        return null;
      }

      if (disposed) {
        // The user moved to another chat while this was starting. The run goes
        // on; remember it so opening this chat again picks it up.
        reportPending(created);
        const id = created.thread_id || state.threadId;
        await bestEffort("remember the run", () => repo.setActiveRun?.(id, activePointer(created, turn, retried ? retryOf.runId : null)));
        await bestEffort("save the conversation", () => repo.touchThread?.(id, { title: state.title, lane: created.lane }));
        return null;
      }
      const newThread = created.thread_id && created.thread_id !== state.threadId;
      updateTurn(turn.id, (t) => ({ ...t, runIds: [created.run_id], lane: created.lane, ...(typeof created.intent_hint === "string" ? { intentHint: created.intent_hint } : {}) }));
      set((s) => ({
        laneNotice: created.lane_notice === "mature_off_thread" ? created.lane_notice : null,
        threadId: created.thread_id || s.threadId,
        runMeta: { ...s.runMeta, [created.run_id]: { eventsUrl: created.events_url, hv: created.harness_version } },
        runs: { ...s.runs, [created.run_id]: initialRunState(created.run_id) },
      }));
      try {
        if (newThread) onThreadId?.(created.thread_id);
      } catch (err) {
        console.warn("[agentic-v2] onThreadId failed:", err?.message || err);
      }
      await bestEffort("remember the run", () => repo.setActiveRun?.(state.threadId, activePointer(created, turn, retried ? retryOf.runId : null)));
      await bestEffort("save the conversation", () => repo.touchThread?.(state.threadId, { title: state.title, lane: created.lane }));
      if (disposed) return null;
      cancelIfWanted(created);
      startStream(created.run_id, created.events_url);
      return { ...created, turn_id: turn.id };
    },

    /**
     * F29: carry on a turn whose last run stopped on its step/time budget.
     * The continuation is a new run (`continue_from`), streamed into the SAME
     * turn like an approval continuation, so the answer grows in place.
     */
    async continueTurn(turnId) {
      const turn = state.turns.find((t) => t.id === turnId);
      if (!turn || this.isRunning()) return null;
      cancelWanted = false;
      const prev = turn.runIds[turn.runIds.length - 1] || turn.run_id;
      if (!prev) return null;
      // A turn loaded from history has no live runs to extend: continue as a new turn.
      if (!turn.runIds.length) return this.send({ text: "Continue", engine: turn.engine, lane: turn.lane || undefined, continueFrom: prev });
      set({ error: null, connection: "connecting" });
      const ctx = runContext();
      let created;
      try {
        created = await client.create(
          await createBody(ctx, {
            query: "Continue",
            lane: turn.lane || undefined,
            engine: turn.engine || "react",
            memory: state.memory,
            driver: turn.driver,
            continueFrom: prev,
            documents: turnDocuments.get(turn.id) || [],
            history: sendsHistory() ? historyForDevice(ctx.inline) : undefined,
          }),
        );
      } catch (err) {
        if (disposed) return null;
        set({ connection: "idle", error: { code: err?.code || "send_failed", message: err?.message || tx("agents:lib.threadController.continueFailed", "Could not continue."), status: err?.status } });
        return null;
      }
      if (disposed) return null;
      updateTurn(turn.id, (t) => ({ ...t, runIds: [...t.runIds, created.run_id] }));
      set((s) => ({
        runMeta: { ...s.runMeta, [created.run_id]: { eventsUrl: created.events_url, hv: created.harness_version } },
        runs: { ...s.runs, [created.run_id]: initialRunState(created.run_id) },
      }));
      await bestEffort("remember the run", () => repo.setActiveRun?.(state.threadId, continuationPointer(turn, created, prev)));
      if (disposed) return null;
      cancelIfWanted(created);
      startStream(created.run_id, created.events_url);
      return created;
    },

    /** Resolves with the turn's final view once it ends (voice mode), or null on timeout. */
    waitForTurn(turnId, { timeoutMs = 180_000 } = {}) {
      const turn = state.turns.find((t) => t.id === turnId);
      if (turn) {
        const view = assistantView(state, turn);
        if (view && !view.running && turn.runIds.length) return Promise.resolve(view);
      }
      return new Promise((resolve) => {
        const list = turnWaiters.get(turnId) || [];
        let timer = null;
        const done = (v) => {
          clearTimeout(timer);
          resolve(v);
        };
        timer = setTimeout(() => {
          const cur = turnWaiters.get(turnId) || [];
          turnWaiters.set(turnId, cur.filter((w) => w !== done));
          resolve(null);
        }, timeoutMs);
        list.push(done);
        turnWaiters.set(turnId, list);
      });
    },

    /** Stop the live run; the stream ends with RUN_CANCELLED. */
    async cancel() {
      const runId = this.activeRunId();
      if (!runId) {
        if (state.connection === "connecting") cancelWanted = true;
        return;
      }
      try {
        await client.cancel(runId, state.runMeta[runId]?.hv);
      } catch (err) {
        if (err?.status === 409) {
          streams.get(runId)?.abort();
          if (!(await hydrateFromSaved(runId))) {
            set((s) => {
              const run = s.runs[runId];
              if (!run || !isRunActive(run)) return { connection: "idle" };
              return {
                connection: "idle",
                runs: {
                  ...s.runs,
                  [runId]: { ...run, status: "error", error: { code: "interrupted", message: tx("agents:lib.threadController.lostConnection", "Lost the connection to this run."), retryable: true } },
                },
              };
            });
          }
          return;
        }
        set({ error: { code: err?.code || "cancel_failed", message: err?.message || tx("agents:lib.threadController.cancelFailed", "Could not stop the run.") } });
      }
    },

    /**
     * Approve or reject a staged action; a decision starts a continuation run.
     * `edits` (F25) changes the parameters first. When the harness re-prices
     * them to a different cost it answers 409 price_changed: nothing was
     * decided, and this resolves {price_changed: cost_usd} so the card asks again.
     * Edits the agent can't accept (422 invalid_edits) resolve {invalid_edits: message}.
     * A request that can't be decided any more (410 expired, 404 approval_not_found)
     * resolves {expired: code}: nothing was decided, and the card offers Ask again.
     */
    async decide(runId, approvalId, decision, { edits, expectedCostUsd } = {}) {
      if (state.decisions[approvalId]) return null;
      set((s) => ({ decisions: { ...s.decisions, [approvalId]: decision } }));
      let cont;
      try {
        const opts = {};
        if (edits) opts.edits = edits;
        if (expectedCostUsd !== undefined) opts.expectedCostUsd = expectedCostUsd;
        cont = await client.decide(runId, approvalId, decision, state.runMeta[runId]?.hv, Object.keys(opts).length ? opts : undefined);
      } catch (err) {
        if (err?.code === "price_changed") {
          set((s) => {
            const decisions = { ...s.decisions };
            delete decisions[approvalId];
            return { decisions };
          });
          return { price_changed: typeof err.body?.cost_usd === "number" ? err.body.cost_usd : null };
        }
        if (err?.code === "invalid_edits") {
          // The agent refused the edits: nothing was decided, the card stays open with a note.
          set((s) => {
            const decisions = { ...s.decisions };
            delete decisions[approvalId];
            return { decisions };
          });
          return { invalid_edits: typeof err.message === "string" && err.message ? err.message : null };
        }
        if (err?.code === "expired" || err?.code === "approval_not_found") {
          // Waited too long: the agent can't take a decision on it any more. Nothing
          // was decided; the card shows why with Ask again, not a banner far from it.
          set((s) => {
            const decisions = { ...s.decisions };
            delete decisions[approvalId];
            return { decisions };
          });
          return { expired: err.code };
        }
        set((s) => {
          const decisions = { ...s.decisions };
          // A recorded decision whose follow-up couldn't start keeps the decision,
          // unless the agent put the request back to pending (it can be decided again).
          if (!err?.body?.decision || err?.body?.status === "pending") delete decisions[approvalId];
          return { decisions, error: { code: err?.code || "approval_failed", message: err?.message || tx("agents:lib.threadController.approvalFailed", "Could not record your decision.") } };
        });
        return null;
      }
      if (disposed) return null;
      // A reloaded (stored) turn is found by its saved run id: the continuation streams into it (RW2-2).
      const turn = turnOfRun(runId);
      if (!turn || !cont?.run_id) return cont;
      updateTurn(turn.id, (t) => ({ ...t, runIds: [...t.runIds, cont.run_id] }));
      set((s) => ({
        runMeta: { ...s.runMeta, [cont.run_id]: { eventsUrl: cont.events_url, hv: cont.harness_version } },
        runs: { ...s.runs, [cont.run_id]: initialRunState(cont.run_id) },
      }));
      await bestEffort("remember the run", () => repo.setActiveRun?.(state.threadId, continuationPointer(turn, cont, runId)));
      if (disposed) return null;
      startStream(cont.run_id, cont.events_url);
      return cont;
    },

    /**
     * Retry: send the turn's question again as a new run of the SAME turn,
     * whose answer replaces the one shown (the earlier answer is not kept on
     * screen). Studio links the saved retry to the turn (turnsFromMessages). `driver` (F19)
     * asks for that model ("Answer with another model"); the harness
     * refuses one the lane doesn't allow (400 driver_not_allowed).
     * `lane` re-sends it in that lane ("Retry with Unfiltered").
     * The retried turn is left out of the new run's history (`retry_of`):
     * with its answer in context, the new model just repeats it.
     * A retry in a set lane sends back the first run's `intent_hint`, so the
     * BFF reuses it instead of asking the classifier again.
     */
    async retry(turnId, { driver, lane, text } = {}) {
      const turn = state.turns.find((t) => t.id === turnId);
      if (!turn || turn.local) return null;
      // A picture of an on-device/temporary chat was never uploaded: its kept data URL goes again (A5).
      const attachments = (turn.user.attachments || [])
        .filter((a) => a.asset_id || a.data_url)
        .map((a) => ({ ...(a.asset_id ? { asset_id: a.asset_id } : { data_url: a.data_url }), label: a.label, preview: a.preview, name: a.name, ...(a.unsaved === true ? { unsaved: true } : {}) }));
      const laneOpts = lane ? { lane, ...(driver ? { driver } : {}) } : driver ? { driver, lane: turn.lane || undefined } : {};
      // The run that saved this turn's question (a continuation saves none): Studio links the retry's question to it.
      const runId = (turn.stored || !turn.runIds?.length ? turn.run_id || turn.assistantRunId : turn.runIds[0]) || null;
      // A child-safety refusal stays on record (strict mode is read from it), so its retry is a turn of its own.
      const newTurn = assistantView(state, turn)?.refusedReason === "child_safety";
      return this.send({ text: text ?? turn.user.text, engine: turn.engine, attachments, ...laneOpts, intentHint: turn.intentHint, retryOf: { turnId: turn.id, runId, ...(newTurn ? { newTurn } : {}) } });
    },

    /**
     * Edit (user, 2026-12-17): the turn's question, changed, sent as a retry
     * of that turn — the same run-in-place, attachments kept, the old answer
     * replaced and left out of the new run's history. The question on screen
     * becomes the new words (send), and Studio saves them as the turn's
     * retry, which turnsFromMessages reads back after a reload.
     * Empty or unchanged text, a local turn, or a run in progress: nothing.
     */
    async editTurn(turnId, text, opts = {}) {
      const query = String(text || "").trim();
      const turn = state.turns.find((t) => t.id === turnId);
      if (!query || !turn || turn.local || this.isRunning()) return null;
      if (query === String(turn.user?.text || "").trim()) return null;
      return this.retry(turnId, { ...opts, text: query });
    },

    /** Stored image ids (asset_id) shown in a turn's answer: a retry marks them "regenerate". */
    imageAssetsOfTurn(turnId) {
      const turn = state.turns.find((t) => t.id === turnId);
      if (!turn) return [];
      const ids = [];
      for (const runId of turn.runIds || []) {
        const run = state.runs[runId];
        for (const id of run?.cardOrder || []) {
          const card = run.cards?.[id]?.card;
          if (card?.kind === "image" && card.data?.asset_id) ids.push(card.data.asset_id);
        }
      }
      return [...new Set(ids)];
    },

    clearError: () => set({ error: null }),
    /* Closes the "this chat was Unfiltered" notice; the next run that goes standard sets it again. */
    clearLaneNotice: () => set({ laneNotice: null }),

    /** The run whose answer a turn shows (its last run), and that run's harness version. */
    runOfTurn(turnId) {
      const turn = state.turns.find((t) => t.id === turnId);
      const runId = turn?.runIds?.[turn.runIds.length - 1] || turn?.run_id || null;
      return runId ? { runId, hv: state.runMeta[runId]?.hv, question: turn.user?.text || "" } : null;
    },

    /** A file finished uploading (synced only): it rides along from the next send on. */
    addFile(file) {
      if (!file?.id || state.mode !== "synced") return;
      set((s) => ({ files: [...s.files.filter((f) => f.id !== file.id), { ...file, sent: false }].slice(-MAX_FILES_PER_RUN) }));
    },
    /** A thread file's status changed (polling). */
    updateFile(file) {
      if (!file?.id) return;
      set((s) => ({ files: s.files.map((f) => (f.id === file.id ? { ...f, ...file } : f)) }));
    },
    /** Stop sending a file with later runs (it stays in Studio); remembered so a reload doesn't bring it back. */
    detachFile(id) {
      set((s) => ({ files: s.files.filter((f) => f.id !== id) }));
      if (state.threadId) repo.detachFile?.(state.threadId, id);
    },

    activeRunId() {
      for (const t of state.turns) for (const id of t.runIds) if (isRunActive(state.runs[id])) return id;
      return null;
    },
    isRunning() {
      return Boolean(this.activeRunId()) || state.connection === "connecting";
    },

    /**
     * Stop listening (unmount). The run keeps going on the harness. `onPendingRun(created | null)`: a send still
     * starting is reported when it settles — its run (to track in the
     * background) or null — without touching anything on screen.
     */
    dispose({ onPendingRun: pending } = {}) {
      disposed = true;
      onPendingRun = typeof pending === "function" ? pending : null;
      stopReconnects?.();
      interrupted.clear();
      if (cancelPending) {
        cancelPending();
        cancelPending = null;
      }
      for (const ac of streams.values()) ac.abort();
      streams.clear();
      listeners.clear();
      // ⚠️ Nothing can finish these turns now (their streams are gone): a voice
      // call waiting on one would show "Thinking…" until its timeout (A7).
      // Each waiter clears its own timer.
      const waiting = [...turnWaiters.values()].flat();
      turnWaiters.clear();
      waiting.forEach((w) => w(null));
      turnDocuments.clear();
      // A disposed controller is never shown again (a new one is built), so its previews can go.
      if (typeof URL !== "undefined" && URL.revokeObjectURL) for (const url of sentPreviews) URL.revokeObjectURL(url);
      sentPreviews.clear();
    },
  };
}

/**
 * The view of one turn's assistant side (live or stored). Cached: a turn
 * whose runs and the decisions didn't change gets the same object back
 * (see view-cache.js). Read-only.
 */
export function assistantView(state, turn) {
  return cachedAssistantView(state, turn);
}
