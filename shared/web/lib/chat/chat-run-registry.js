/**
 * Classic Chat answers that outlive the route they were asked on.
 * ------------------------------------------------------------------
 * ⚠️ THIS IS A DIFFERENT BUG FROM THE COUNCIL ONE, and the difference
 * decides the fix. Consensus ABORTED its streams in an unmount cleanup
 * (see lib/council/run-registry.js). Classic Chat aborts nothing:
 * `@assistant-ui/react-ai-sdk` contains no abort at all, and
 * `@assistant-ui/react` creates AbortController only in unrelated
 * webmcp/sandbox code. The request is ORPHANED — it very likely runs to
 * completion and is billed — but the runtime holding the messages dies
 * with the route, so the answer has nowhere to land.
 *
 * So there is nothing here to stop cancelling. What was missing is
 * somewhere for the answer to go.
 *
 * ⚠️ IT TEES THE RESPONSE RATHER THAN REPLACING IT. assistant-ui still
 * gets a normal stream and behaves exactly as before — this is not a
 * second rendering path, and a bug in here cannot change what a reader
 * who STAYS on the page sees. The copy is read to the end by this
 * module, on its own, whether or not anybody is watching.
 *
 * ⚠️ AND IT HANDS BACK A WHOLE MESSAGE, NOT A LIVE STREAM. Re-attaching
 * a half-read stream to a freshly created runtime would mean teaching
 * assistant-ui to resume, which is a much larger change with far more
 * ways to corrupt a working send path. Instead the finished text waits
 * here, and the provider seeds it into the next runtime for that
 * conversation as an ordinary assistant message — which the existing
 * persistence effect then saves, with no new storage path.
 *
 * ⚠️ PER TAB. A run started in one tab is invisible to another; the
 * answer reaches them the usual way, through the conversation store.
 */

import { getConversationRepository } from "@/lib/chat/conversation-repository";
import { sseJson } from "@/lib/stream/sse";

/** conversationId -> { running, text, done, model?, sources[], cancelled? } */
const runs = new Map();
/** conversationId -> the AbortController of its in-flight request. */
const controllers = new Map();
/**
 * conversationId -> the controller of a request that has been SENT but
 * has no response yet (no `runs` entry until attach()).
 *
 * ⚠️ WITHOUT THIS THE WAIT FOR THE FIRST BYTE IS INVISIBLE. A slow model
 * can take minutes to answer; leaving the chat in that window and then
 * closing the tab or logging out must still be warned about
 * (lib/chat/use-quick-chat-generation.js reads anyRunning()).
 */
const requests = new Map();
/** Called whenever a run starts, finishes, or the pending text changes. */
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

/**
 * Conversations whose screen is currently on screen.
 * ------------------------------------------------------------------
 * ⚠️ THIS IS HOW A STOP IS TOLD FROM A NAVIGATION, and nothing else
 * can tell them apart. The AI SDK hands the transport ONE AbortSignal
 * and fires it for both: pressing ■ and unmounting the runtime look
 * identical at the fetch layer (measured — the signal aborts with
 * "aborted without reason" either way).
 *
 * A reader who presses ■ is still looking at the chat; a reader who
 * navigated is not. So the mounted set is the discriminator: abort
 * while mounted is deliberate and must really stop the work and the
 * billing; abort while unmounted is the route changing underneath a
 * request that should finish.
 */
const mounted = new Set();

/** The chat for this conversation is on screen. */
export function markMounted(conversationId) {
  if (conversationId) mounted.add(conversationId);
}

/** It has gone away — any abort from here on is the route, not the reader. */
export function markUnmounted(conversationId) {
  if (conversationId) mounted.delete(conversationId);
}

/** Is the reader still looking at this conversation? */
export function isMounted(conversationId) {
  return Boolean(conversationId && mounted.has(conversationId));
}

/** Watch for runs starting and finishing. Returns an unsubscribe. */
export function subscribe(fn) {
  if (typeof fn !== "function") return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Is an answer still arriving for this conversation? */
export function isRunning(conversationId) {
  return Boolean(conversationId && runs.get(conversationId)?.running);
}

/**
 * Is an answer for this conversation still on its way INTO STORAGE —
 * requested, streaming, or finished but not yet written?
 *
 * ⚠️ NOT THE SAME AS isRunning. The stream ends (running=false) BEFORE
 * persistAnswer writes it, so a screen that reloads the conversation the
 * moment `running` drops reads storage one write too early and shows the
 * question with no answer. This stays true until the write has settled
 * (stored, or failed — then peekCompleted still hands the text over).
 * Read by chat-screen to reopen a chat whose answer landed while it was
 * on screen with no runtime attached (opened after leaving mid-answer).
 */
export function isAnswerPending(conversationId) {
  if (!conversationId) return false;
  if (requests.has(conversationId)) return true;
  const entry = runs.get(conversationId);
  return Boolean(entry && !entry.settled);
}

/** Is an answer arriving for ANY conversation in this tab? (Read by the leave warning.) */
export function anyRunning() {
  if (requests.size) return true;
  for (const run of runs.values()) if (run.running) return true;
  return false;
}

/**
 * The finished answer for a conversation, WITHOUT consuming it.
 *
 * ⚠️ PURE, AND THAT IS THE POINT. The caller reads this while deciding
 * what to seed a runtime with — i.e. during render. An earlier version
 * deleted the entry here, which is a module mutation in a useState
 * initializer: React may run that twice, and the second call would
 * return null after the first had already thrown the answer away.
 * Clearing is a separate, explicit step (clearCompleted) in an effect.
 *
 * @returns {{text: string}|null}
 */
export function peekCompleted(conversationId) {
  const entry = conversationId ? runs.get(conversationId) : null;
  if (!entry || entry.running || !entry.done || !entry.text) return null;
  return { text: entry.text };
}

/**
 * Forget a finished answer once a runtime has taken ownership of it.
 *
 * ⚠️ ONLY AFTER IT IS SAFELY SEEDED. Left behind, the same answer is
 * appended again the next time the conversation mounts.
 */
export function clearCompleted(conversationId) {
  const entry = conversationId ? runs.get(conversationId) : null;
  if (entry && !entry.running) runs.delete(conversationId);
}

/** Forget a conversation's pending answer — used when it is deleted. */
export function clearRun(conversationId) {
  if (conversationId) runs.delete(conversationId);
}

/** The controller that really stops this conversation's request (see the transport). */
export function registerAbort(conversationId, controller) {
  if (conversationId && controller) {
    controllers.set(conversationId, controller);
    requests.set(conversationId, controller);
    emit();
  }
}

/**
 * The request's response has arrived (or it failed): the waiting window
 * is over. A successful response is already a `runs` entry by then (see
 * attach), so a running answer never stops being reported in between.
 * Only this controller's own entry is cleared — a newer send in the same
 * conversation keeps its own.
 */
export function endRequest(conversationId, controller) {
  if (!conversationId || requests.get(conversationId) !== controller) return;
  requests.delete(conversationId);
  emit();
}

/**
 * Stop a conversation's request and forget its answer, whether or not
 * its screen is mounted. Deleting a chat calls this so the reply that
 * was still arriving is neither billed to the end nor written back.
 */
export function cancelRun(conversationId) {
  if (!conversationId) return;
  const entry = runs.get(conversationId);
  if (entry) entry.cancelled = true;
  try {
    controllers.get(conversationId)?.abort();
  } catch {
    /* already finished */
  }
  controllers.delete(conversationId);
  const wasRequesting = requests.delete(conversationId);
  if (runs.delete(conversationId) || wasRequesting) emit();
}

/**
 * The answer is safely in the conversation, so the in-memory copy is
 * redundant — drop it.
 *
 * ⚠️ THIS IS WHAT STOPPED THE ANSWER ARRIVING TWICE. There are two
 * delivery paths for a backgrounded answer — this module writes it to
 * storage (persistAnswer), and the provider seeds the in-memory copy
 * into the next runtime — and nothing reconciled them. `clearCompleted`
 * only runs from a MOUNTING runtime, which is too late: by then the
 * provider has already read storage AND the registry in the same render
 * and appended the answer to a conversation that already contained it.
 *
 * MEASURED: leave mid-answer, come back, and the stored row became
 * "…today?…today?" — one assistant turn with the answer twice, which
 * then survived a reload because the persistence effect wrote it back.
 * It reproduced just as reliably WITHOUT leaving mid-answer: a finished
 * run left its entry behind, and the next mount of that conversation
 * duplicated it.
 *
 * Cleared only where the answer is KNOWN to be recorded. When storage
 * could not take it — no conversation row, or the write threw — the
 * entry stays, because seeding is then the only way the answer can
 * reach the reader.
 */
function dropRecordedRun(conversationId) {
  if (!conversationId || !runs.has(conversationId)) return;
  runs.delete(conversationId);
  emit();
}

/**
 * Text deltas out of an AI SDK UI-message stream.
 *
 * ⚠️ ONLY `text-delta`. The stream also carries reasoning, tool calls,
 * files and metadata; none of those belong in a plain assistant message
 * and guessing at them would produce a transcript that disagrees with
 * what the reader saw while the page was open. A run that produced only
 * an image therefore leaves nothing here, which is correct — the media
 * path has its own store.
 */
/** Fold one SSE frame into the entry: answer text, which model answered, citations. */
function applyFrame(entry, frame) {
  if (!frame || typeof frame !== "object") return;
  if (frame.type === "text-delta" && typeof frame.delta === "string") {
    entry.text += frame.delta;
    return;
  }
  const model = frame.messageMetadata?.custom?.model;
  if (model?.id) entry.model = { id: model.id, label: model.label || model.id };
  if (frame.type === "source-url" && frame.url && !entry.sources.some((x) => x.url === frame.url)) {
    entry.sources.push({
      id: frame.sourceId || frame.url,
      url: frame.url,
      ...(frame.title ? { title: frame.title } : {}),
    });
  }
}

/**
 * Record this response for the conversation, and return a stream for
 * assistant-ui that is unaffected by the recording.
 *
 * @param {string|null} conversationId
 * @param {Response} response
 * @returns {Response} the response to hand on
 */
export function attach(conversationId, response) {
  if (!conversationId || !response?.body) return response;

  /* ⚠️ tee() BEFORE ANYTHING READS. Once a branch is consumed the other
     is already behind; teeing at the boundary is what keeps the copy
     complete even when the reader leaves immediately. */
  const [forUi, forUs] = response.body.tee();

  const entry = { running: true, text: "", done: false, sources: [] };
  runs.set(conversationId, entry);
  emit();

  (async () => {
    try {
      /* sseJson keeps a frame split over reads until it completes, and
         caps a line, so this copy can't buffer without limit. */
      for await (const frame of sseJson(forUs)) applyFrame(entry, frame);
    } catch {
      /* A dropped connection still leaves whatever arrived, which is
         better than discarding a long answer over its last chunk. */
    } finally {
      entry.running = false;
      entry.done = true;
      /* Nothing to hand back: let the entry go rather than leaving a
         conversation looking like it has an answer waiting. */
      if (!entry.text && runs.get(conversationId) === entry) runs.delete(conversationId);
      emit();
      if (!entry.cancelled) await persistAnswer(conversationId, entry);
      /* Written (or the write failed and the copy stays for seeding): see isAnswerPending. */
      entry.settled = true;
      emit();
    }
  })();

  return new Response(forUi, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

/**
 * Write the finished answer into the conversation itself.
 *
 * ⚠️ WITHOUT THIS THE WHOLE MODULE IS UNREACHABLE IN PRACTICE, and that
 * took measuring to see. The in-memory copy above is only readable by a
 * runtime that mounts again in the SAME tab — and today the only way
 * back into a chat that actually re-renders it is a full reload (see
 * chat-survives-navigation.mjs: client-side return shows the welcome
 * screen, a reload restores the thread). A reload is precisely what
 * destroys this module's memory. So the answer has to reach storage,
 * which survives both.
 *
 * ⚠️ NEVER OVER A TURN THAT ALREADY LANDED, BUT ALWAYS OVER A PARTIAL
 * ONE. If the reader stayed, the ordinary persistence path has already
 * written this answer and writing it again would show it twice. If they
 * left mid-answer, that path saved only what had arrived by then, and
 * the full answer replaces it.
 *
 * ⚠️ AND IT NEVER CREATES A CONVERSATION. A row that is not there is a
 * conversation that was deleted or never saved; inventing one would
 * resurrect a chat the reader got rid of.
 */
async function persistAnswer(conversationId, entry) {
  const answer = (entry?.text || "").trim();
  if (!conversationId || !answer) return;
  try {
    const repo = getConversationRepository();
    /**
     * ⚠️ RETRIED ONCE, BECAUSE THE QUESTION MAY NOT BE STORED YET. The
     * screen's own persistence is debounced and flushes on unmount;
     * when the reader leaves immediately, that flush and this run can
     * finish in either order. Writing into an empty conversation would
     * mean an answer with no question, and skipping outright would mean
     * losing the answer whenever we happened to win the race.
     */
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const stored = await repo.get(conversationId);
      const messages = stored?.messages;
      if (Array.isArray(messages) && messages.length > 0) {
        const last = messages[messages.length - 1];
        /**
         * ⚠️ "LAST MESSAGE IS AN ASSISTANT ONE" DOES NOT MEAN THE ANSWER
         * LANDED. Leaving mid-answer persists an EMPTY assistant turn (the
         * placeholder for the answer that never arrived), or one CUT SHORT
         * ("Let me search…": what had streamed so far). Both are replaced
         * by the full answer, keeping everything else on the row. A turn
         * with words that is not a prefix of this answer really completed
         * and is left alone rather than duplicated; the prefix test is also
         * what stops a previous, unrelated answer from being overwritten
         * when the question has not been stored yet.
         */
        const lastIsAssistant = last?.role === "assistant";
        const lastIsPartial =
          lastIsAssistant && (!String(last.text || "").trim() || isTruncationOf(last.text, answer));
        if (lastIsAssistant && !lastIsPartial) {
          /* The reader stayed, so the ordinary persistence path already
             wrote this answer. Nothing to add — and nothing left for a
             later mount to seed on top of it. */
          dropRecordedRun(conversationId);
          return;
        }
        const kept = lastIsAssistant ? messages.slice(0, -1) : messages;
        const base = lastIsAssistant ? last : { role: "assistant", at: Date.now() };
        await repo.saveMessages(conversationId, [
          ...kept,
          {
            ...base,
            text: answer,
            ...(!base.model && entry.model ? { model: entry.model } : {}),
            ...(!base.sources?.length && entry.sources?.length ? { sources: entry.sources } : {}),
          },
        ]);
        /* In storage now, so the seed would be a second copy. */
        dropRecordedRun(conversationId);
        return;
      }
      if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
    }
  } catch (err) {
    console.error("[chat] Failed to save a backgrounded answer:", err);
  }
}

/**
 * Is `stored` an unfinished copy of `full`? Compared without whitespace:
 * the stored turn joins its text parts with breaks the raw stream does
 * not carry, so a byte-for-byte prefix test would miss the very case it
 * is for.
 */
export function isTruncationOf(stored, full) {
  const a = String(stored || "").replace(/\s+/g, "");
  const b = String(full || "").replace(/\s+/g, "");
  return a.length > 0 && b.length > a.length && b.startsWith(a);
}

/** Test seam: drop everything. Never called by the app. */
export function __resetForTests() {
  runs.clear();
  controllers.clear();
  requests.clear();
  listeners.clear();
  mounted.clear();
}
