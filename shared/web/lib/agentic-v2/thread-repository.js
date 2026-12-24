/**
 * Where a v2 thread's history lives, per mode.
 * ------------------------------------------------------------------
 *   synced     Studio (`/api/v1/agentic/*`, the user's JWT via nodeServerAxios).
 *              The harness writes the turns; this only reads, renames,
 *              deletes and records card decisions.
 *   device     IndexedDB `openledger_agentic_v2_u_<user id>` (tables threads,
 *              messages), written by saveTurn when a turn ends. Never leaves
 *              the browser. One database PER SIGNED-IN ACCOUNT, so a shared
 *              browser never shows one person's chats to another. Signed out,
 *              the browser's guest has its own `openledger_agentic_v2_g_<guest
 *              id>`, copied into the account's database and then deleted when
 *              that guest signs in (adoptGuestDeviceThreads). While a session
 *              exists but its user id is not known yet there is no store.
 *              The old un-scoped `openledger_agentic_v2` is never opened again:
 *              its rows can't be told apart by owner, so they are left
 *              unreadable rather than handed to whoever signs in next.
 *   temporary  nothing: every method is a no-op, and nothing is sent to Studio.
 *
 * The active-run pointer (which run to resume after a reload) is kept in
 * localStorage for synced/device threads — under the store's scope,
 * `agentic-v2:u_<id>:active:<thread>` (`g_<guest id>` for a guest's device
 * chat) — and in memory for temporary ones.
 * It carries the question and its pictures, so a resumed turn shows both.
 * Inline pictures (device chats) are too big for localStorage: the device
 * store keeps them in its `pending` table until the run ends.
 */

import Dexie from "dexie";
import { getStore } from "@/lib/redux/store";
import { stripInternalNotes, withoutDuplicateVideoApprovals } from "./reducer";
import { taskFromStoredCards } from "./sandbox";
import { isHardRefusal } from "./lane";
import { tx } from "@/lib/i18n/translate";
import { getGuestId } from "@/lib/chat/store";
import { DEVICE_THREADS_CHANGED_EVENT } from "./sidebar";

export const ACTIVE_MAX_AGE_MS = 24 * 3600_000;
const ACTIVE_KEY = (scope, threadId) => `agentic-v2:${scope}:active:${threadId}`;
const memoryActive = new Map();

/** The signed-in account's id from the auth store, or null (signed out / not known yet). */
export function signedInUserId() {
  try {
    const auth = getStore().getState().auth;
    return auth?.authToken && auth.userInfo?.id != null ? auth.userInfo.id : null;
  } catch {
    return null;
  }
}

const scopeId = (raw) => String(raw ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);

/** A user id → a storage scope (`u_<id>`), or null when there is no usable id. */
export function userScope(userId) {
  if (userId == null) return null;
  const id = scopeId(userId);
  return id ? `u_${id}` : null;
}

/** A guest id (lib/chat/store.js getGuestId) → a storage scope (`g_<id>`), or null. */
export function guestScope(guestId) {
  if (guestId == null) return null;
  const id = scopeId(guestId);
  return id ? `g_${id}` : null;
}

/** The browser guest's scope, only while nobody is signed in (a session whose user id is still loading has none). */
export function signedOutGuestScope() {
  if (typeof window === "undefined") return null;
  try {
    if (getStore().getState().auth?.authToken) return null;
    return guestScope(getGuestId());
  } catch {
    return null;
  }
}

function readActive(scope, threadId) {
  if (!scope || !threadId || typeof window === "undefined") return null;
  try {
    const key = ACTIVE_KEY(scope, threadId);
    const raw = localStorage.getItem(key);
    const value = raw ? JSON.parse(raw) : null;
    if (!value) return null;
    // A pointer older than a day is a run long over: drop it.
    if (!(Date.now() - (value.at || 0) < ACTIVE_MAX_AGE_MS)) {
      localStorage.removeItem(key);
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

const isImageDataUrl = (v) => typeof v === "string" && v.startsWith("data:image/");
const assetPreview = (id) => `/api/agentic/v2/assets/${encodeURIComponent(id)}`;

/** A turn's pictures as plain refs to keep (no previews: a blob: URL dies with the page). */
export function attachmentRefs(list) {
  return (Array.isArray(list) ? list : [])
    .filter((a) => a && (!a.kind || a.kind === "image") && (a.asset_id || isImageDataUrl(a.data_url)))
    .map((a) => ({
      kind: "image",
      ...(a.asset_id ? { asset_id: a.asset_id } : { data_url: a.data_url }),
      ...(typeof a.label === "string" && a.label ? { label: a.label } : {}),
      ...(typeof a.name === "string" && a.name ? { name: a.name } : {}),
      // A picture that was never stored (private model) stays marked so on a retry or resume.
      ...(a.unsaved === true ? { unsaved: true } : {}),
    }));
}

/** Kept refs → a turn's attachments, each with a preview that works after a reload. */
export function restoreAttachments(list) {
  return attachmentRefs(list).map((a) => ({ ...a, preview: a.data_url || assetPreview(a.asset_id) }));
}

function writeActive(scope, threadId, value) {
  if (!scope || !threadId || typeof window === "undefined") return;
  try {
    // Only stored pictures fit here; an inline one would blow the localStorage quota.
    const light = value?.attachments ? { ...value, attachments: attachmentRefs(value.attachments).filter((a) => a.asset_id) } : value;
    if (value) localStorage.setItem(ACTIVE_KEY(scope, threadId), JSON.stringify({ ...light, at: Date.now() }));
    else localStorage.removeItem(ACTIVE_KEY(scope, threadId));
  } catch {
    /* storage blocked: resume after reload just won't happen */
  }
}

const DETACHED_KEY = (scope, threadId) => `agentic-v2:${scope}:detached:${threadId}`;
const MAX_DETACHED = 100;
const browserStorage = () => (typeof window === "undefined" ? null : window.localStorage);

/**
 * BUG-040: files removed from a synced chat, kept per account and thread on
 * this device, so a removal holds here even when Studio's unlink call fails.
 */
function detachedStore(getUserId, getStorage) {
  const read = (threadId) => {
    const scope = userScope(getUserId());
    const storage = getStorage();
    if (!scope || !threadId || !storage) return [];
    try {
      const ids = JSON.parse(storage.getItem(DETACHED_KEY(scope, threadId)) || "[]");
      return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
    } catch {
      return [];
    }
  };
  return {
    detachedFileIds: (threadId) => new Set(read(threadId)),
    detachFile(threadId, fileId) {
      const scope = userScope(getUserId());
      const storage = getStorage();
      if (!scope || !threadId || !fileId || !storage) return;
      const ids = [...read(threadId).filter((id) => id !== fileId), fileId].slice(-MAX_DETACHED);
      try {
        storage.setItem(DETACHED_KEY(scope, threadId), JSON.stringify(ids));
      } catch {
        /* storage blocked: the file comes back after a reload */
      }
    },
  };
}

/** getActiveRun / setActiveRun / clearActiveRun under the scope current at call time. */
function activePointers(scope) {
  return {
    getActiveRun: (id) => readActive(scope(), id),
    setActiveRun: (id, value) => writeActive(scope(), id, value),
    clearActiveRun: (id) => writeActive(scope(), id, null),
  };
}

/**
 * Studio message rows (oldest first) → turns with a stored assistant view.
 * A retry's question names the question it retried (`parent_message_id`):
 * its answer replaces that turn's answer, so the question shows once. A
 * retry of a question not in these rows is a turn marked `retryOf`.
 */
export function turnsFromMessages(messages) {
  const turns = [];
  let current = null;
  let retry = null; // the retry question whose answer comes next: {run_id, lane}
  for (const m of messages || []) {
    if (m.role === "user") {
      const retried = m.parent_message_id ? turns.find((t) => t.id === m.parent_message_id) : null;
      retry = retried ? { run_id: m.run_id || null, lane: m.lane } : null;
      if (retried) {
        current = retried;
        // The latest retry's words: the same for a plain retry, the new ones after an edit.
        if (typeof m.text === "string" && m.text.trim()) current.user = { ...current.user, text: m.text };
        continue;
      }
      current = {
        id: m.id,
        ...(m.parent_message_id ? { retryOf: m.parent_message_id } : {}),
        run_id: m.run_id || null,
        user: {
          text: m.text || "",
          // Device rows keep their pictures as refs; Studio rows have asset ids.
          attachments: m.attachments ? restoreAttachments(m.attachments) : (m.asset_ids || []).map((id) => ({ asset_id: id, kind: "image", preview: assetPreview(id) })),
          files: (m.files || []).filter((f) => f?.id).map((f) => ({ id: f.id, name: f.name, kind: f.kind, status: f.status })),
        },
        runIds: [],
        lane: m.lane,
        createdAt: m.created_at ? Date.parse(m.created_at) : null,
        stored: null,
      };
      turns.push(current);
    } else if (m.role === "assistant") {
      if (!current) {
        current = { id: `orphan_${m.id}`, user: { text: "", attachments: [] }, runIds: [], stored: null };
        turns.push(current);
      }
      const states = m.card_states || {};
      const failed = m.status === "error" || m.status === "interrupted";
      // The harness usually commits an `err_<run>` card; a row without one
      // still gets it, so a reloaded failure shows its reason and Retry.
      // A saved video approval duplicates the video card's Generate button (as in a live run).
      // R3: the saved code task ({kind: "sandbox", data: {events}}) is the task panel, not a card.
      const sandboxCards = (m.cards || []).filter((c) => c?.kind === "sandbox");
      // Card ids repeat across runs (`img_1`): a stored card keeps its run, as a live one has it.
      const cards = withoutDuplicateVideoApprovals((m.cards || []).filter((c) => c?.kind !== "sandbox"))
        .map((c) => (!c || c.run_id || !m.run_id ? c : { ...c, run_id: m.run_id }))
        // A saved memory card keeps its run's lane, as a live one has it (memory/accept saves the note in it).
        .map((c) => (c?.kind === "memory" && !c.lane && (m.lane === "uncensored" || m.lane === "standard") ? { ...c, lane: m.lane } : c));
      if (failed && !cards.some((c) => c?.kind === "error")) {
        cards.push({
          kind: "error",
          id: `err_${m.run_id || m.id}`,
          data: { code: m.status === "interrupted" ? "interrupted" : "fatal", message: "", retryable: true },
        });
      }
      if (retry) {
        current.run_id = retry.run_id;
        current.lane = retry.lane;
        retry = null;
      }
      current.messageId = m.id;
      current.assistantRunId = m.run_id || null;
      current.stored = {
        status: m.status === "complete" ? "finished" : m.status || "finished",
        running: false,
        text: stripInternalNotes(m.text || ""),
        timeline: [],
        // A saved entry's extras (a quiz's `score`) ride along as `state_entry`.
        cards: cards.map((c) => (states[c.id] ? { ...c, state: states[c.id].state, state_entry: states[c.id] } : c)),
        sources: m.sources || [],
        usage: null,
        error: m.status === "error" || m.status === "interrupted" ? { code: m.status, message: m.status === "interrupted" ? tx("agents:lib.threadRepository.interrupted", "This answer was interrupted.") : tx("agents:lib.threadRepository.failed", "This answer failed."), retryable: true } : null,
        cancelled: m.status === "cancelled",
        lane: m.lane,
        refused: m.refused === true || isHardRefusal(m.refused_reason),
        refusedReason: typeof m.refused_reason === "string" && m.refused_reason ? m.refused_reason.slice(0, 40) : null,
        driver: m.driver,
        stopReason: typeof m.stop_reason === "string" ? m.stop_reason : null,
        remaining: m.stop_reason === "budget" && Array.isArray(m.remaining) ? m.remaining.filter((x) => typeof x === "string") : [],
        task: sandboxCards.length ? taskFromStoredCards(sandboxCards) : null,
        cost_usd: typeof m.cost_usd === "number" ? m.cost_usd : m.cost_usd != null && Number.isFinite(Number(m.cost_usd)) ? Number(m.cost_usd) : null,
      };
      current = null;
    }
  }
  return turns;
}

// ---------------------------------------------------------------- synced

// ---------------------------------------------------------------- uploads

/**
 * An upload that failed, with what the screen needs to say why:
 * {status, code, message} (Studio's refusal, the PUT's status, or
 * "network" / "timeout" / "aborted"). The message is Studio's own, which
 * uploadErrorText (files.js) shows only when it is a plain sentence.
 */
export class UploadError extends Error {
  constructor({ status = 0, code = null, message = "", limit_bytes = null } = {}) {
    super(message || "upload failed");
    this.name = "UploadError";
    this.status = status;
    this.code = code;
    this.limit_bytes = Number.isSafeInteger(limit_bytes) && limit_bytes > 0 ? limit_bytes : null;
  }
}

/** An axios / fetch failure → UploadError (never the raw error, never headers). */
export function toUploadError(err) {
  if (err instanceof UploadError) return err;
  const data = err?.response?.data;
  const status = err?.response?.status ?? (typeof err?.status === "number" ? err.status : 0);
  const code = typeof data?.code === "string" ? data.code : err?.name === "AbortError" ? "aborted" : err?.code === "ECONNABORTED" ? "timeout" : status ? null : "network";
  const message = typeof data?.message === "string" ? data.message.slice(0, 500) : "";
  return new UploadError({ status, code, message, limit_bytes: data?.limit_bytes });
}

/** Time allowed for one PUT: two minutes, plus a minute per 25 MB (slow phone networks). */
export const putTimeoutMs = (bytes) => 120_000 + Math.ceil((Number(bytes) || 0) / (25 * 1024 * 1024)) * 60_000;
const PUT_RETRY_DELAY_MS = 1000;

/**
 * PUT the file to its presigned URL with exactly the signed headers. One
 * retry on a dropped connection or a 5xx (the URL stays valid for minutes);
 * a timeout or the caller's `signal` stops it. Throws UploadError.
 */
export async function putPresigned(url, { method = "PUT", headers = {}, body, signal, fetchImpl = globalThis.fetch, timeoutMs, sleep } = {}) {
  if (typeof url !== "string" || !/^https?:\/\//.test(url)) throw new UploadError({ status: 502, code: "upload_failed" });
  const wait = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const limit = timeoutMs ?? putTimeoutMs(body?.size);
  for (let attempt = 0; ; attempt += 1) {
    if (signal?.aborted) throw new UploadError({ code: "aborted" });
    const ctl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, limit);
    const onAbort = () => ctl.abort();
    signal?.addEventListener?.("abort", onAbort, { once: true });
    let res = null;
    let failure = null;
    try {
      res = await fetchImpl(url, { method, headers, body, signal: ctl.signal });
    } catch (err) {
      failure = err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", onAbort);
    }
    if (res?.ok) return res;
    if (signal?.aborted) throw new UploadError({ code: "aborted" });
    if (timedOut) throw new UploadError({ code: "timeout" });
    const retryable = failure ? true : res.status >= 500;
    if (attempt === 0 && retryable) {
      await wait(PUT_RETRY_DELAY_MS);
      continue;
    }
    throw failure ? new UploadError({ code: "network" }) : new UploadError({ status: res.status, code: "upload_failed" });
  }
}

/** POST …/complete; a 409 upload_missing right after the PUT (storage catching up) is asked once more. */
async function completeUpload(http_, path, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
  try {
    return await http_.post(path, {});
  } catch (err) {
    const e = toUploadError(err);
    if (e.code !== "upload_missing") throw e;
    await sleep(1500);
    try {
      return await http_.post(path, {});
    } catch (again) {
      throw toUploadError(again);
    }
  }
}

export function createStudioRepository({ http, getUserId = signedInUserId, storage = browserStorage } = {}) {
  const api = async () => http || (await import("@/lib/auth/node-server-axios")).default;
  const active = activePointers(() => userScope(getUserId()));
  const detached = detachedStore(getUserId, storage);
  return {
    mode: "synced",
    /** Extra filters (plan §3.2): archived, pinned, folder, project_id. */
    async listThreads({ cursor, limit = 30, ...filters } = {}) {
      const res = await (await api()).get("/agentic/threads", { params: { cursor, limit, ...filters } });
      return res.data;
    },
    /**
     * The newest page of a chat, or (`beforeSeq`, RW2-1) the page before
     * that message. `nextBeforeSeq`: Studio's cursor for the page before
     * this one, null when this page starts the chat.
     */
    async loadThread(id, { beforeSeq } = {}) {
      const params = { limit: 50, ...(Number.isInteger(beforeSeq) && beforeSeq > 0 ? { before_seq: beforeSeq } : {}) };
      const res = await (await api()).get(`/agentic/threads/${encodeURIComponent(id)}/messages`, { params });
      const next = res.data?.next_before_seq;
      return {
        title: res.data?.thread?.title || null,
        turns: turnsFromMessages(res.data?.messages),
        thread: res.data?.thread,
        nextBeforeSeq: Number.isInteger(next) && next > 0 ? next : null,
      };
    },
    async renameThread(id, title) {
      await (await api()).patch(`/agentic/threads/${encodeURIComponent(id)}`, { title });
    },
    async deleteThread(id) {
      await (await api()).delete(`/agentic/threads/${encodeURIComponent(id)}`);
      active.clearActiveRun(id);
    },
    async setCardState(messageId, cardId, cardState) {
      if (!messageId) return null;
      // A string state, or an entry `{state, ...extras}` (a quiz's `{state:"done", score}`).
      const body = cardState && typeof cardState === "object" ? cardState : { state: cardState };
      const res = await (await api()).patch(`/agentic/messages/${encodeURIComponent(messageId)}/cards/${encodeURIComponent(cardId)}`, body);
      return res.data?.card;
    },
    /** Upload an image through Studio presign (PUT with exactly the signed headers). Throws UploadError. */
    async uploadImage(file, { threadId, lane, signal, mime } = {}) {
      const http_ = await api();
      let data;
      try {
        ({ data } = await http_.post("/agentic/assets/uploads", { kind: "image", mime: mime || file.type, bytes: file.size, thread_id: threadId || undefined, lane }));
      } catch (err) {
        throw toUploadError(err);
      }
      if (!data?.asset_id || !data?.put_url) throw new UploadError({ status: 502, code: "upload_failed" });
      await putPresigned(data.put_url, { method: data.method || "PUT", headers: data.headers || {}, body: file, signal });
      await completeUpload(http_, `/agentic/assets/${encodeURIComponent(data.asset_id)}/complete`);
      return { asset_id: data.asset_id };
    },
    /**
     * Upload a document / spreadsheet / audio / video file (plan §3.3):
     * presign → PUT with exactly the signed headers → complete (enqueues
     * ingest). Returns the public file shape (status "processing" once
     * completed). Throws UploadError (Studio's refusal, or the PUT's).
     */
    async uploadFile(file, { threadId, lane, mime, projectId, signal } = {}) {
      const http_ = await api();
      let data;
      try {
        ({ data } = await http_.post("/agentic/files/uploads", {
          name: String(file.name || "file").slice(0, 255),
          mime: mime || file.type || "application/octet-stream",
          bytes: file.size,
          thread_id: threadId || undefined,
          // M5: a project file (plan §3.5) belongs to the project, not a chat.
          project_id: projectId || undefined,
          lane,
        }));
      } catch (err) {
        throw toUploadError(err);
      }
      if (!data?.file_id || !data?.put_url) throw new UploadError({ status: 502, code: "upload_failed" });
      await putPresigned(data.put_url, { method: "PUT", headers: data.headers || {}, body: file, signal });
      const done = await completeUpload(http_, `/agentic/files/${encodeURIComponent(data.file_id)}/complete`);
      return done?.data?.file || { id: data.file_id, name: file.name, kind: null, status: "processing" };
    },
    async getFile(id) {
      try {
        const res = await (await api()).get(`/agentic/files/${encodeURIComponent(id)}`);
        return res.data?.file;
      } catch (err) {
        throw Object.assign(new Error("file lookup failed"), { status: err?.response?.status || err?.status });
      }
    },
    async listFiles(threadId, { includeUncensored = false } = {}) {
      if (!threadId) return [];
      const params = { thread_id: threadId, limit: 50, ...(includeUncensored === true ? { include_uncensored: 1 } : {}) };
      const res = await (await api()).get("/agentic/files", { params });
      const gone = detached.detachedFileIds(threadId);
      return (res.data?.files || []).filter((f) => !gone.has(f?.id));
    },
    /** BUG-040: unlinked in Studio for every device; the local record still hides it if that call fails. */
    detachFile(threadId, fileId) {
      detached.detachFile(threadId, fileId);
      if (!threadId || !fileId || String(threadId).startsWith("tmp_")) return;
      (async () => {
        try {
          await (await api()).delete(`/agentic/threads/${encodeURIComponent(threadId)}/files/${encodeURIComponent(fileId)}`);
        } catch {
          /* 404 = already unlinked; anything else: the local record keeps it hidden here */
        }
      })();
    },
    /** The `@` picker's Library tab (F9): the user's ready images, newest first. */
    async listLibraryImages({ cursor, limit = 30, includeUncensored = false } = {}) {
      const params = { kind: "image", cursor, limit, ...(includeUncensored === true ? { include_uncensored: 1 } : {}) };
      const res = await (await api()).get("/agentic/assets", { params });
      return { assets: (res.data?.assets || []).filter((a) => !a.status || a.status === "ready"), next_cursor: res.data?.next_cursor || null };
    },
    ...active,
    // The harness commits synced turns; nothing to save here.
    saveTurn: async () => {},
    touchThread: async () => {},
  };
}

// ---------------------------------------------------------------- device

const dbInstances = new Map();
const dbName = (scope) => `openledger_agentic_v2_${scope}`;

/** The device store of one account or guest (`scope` from userScope / guestScope); never a shared one. */
export function agenticV2Db(scope) {
  if (!scope) throw new Error("no account to scope the device store by");
  if (!dbInstances.has(scope)) {
    const db = new Dexie(dbName(scope));
    db.version(1).stores({
      threads: "id, updated_at",
      messages: "id, thread_id, [thread_id+seq]",
    });
    // pending: the pictures of a run still going, by thread (see the header).
    db.version(2).stores({ pending: "id" });
    dbInstances.set(scope, db);
  }
  return dbInstances.get(scope);
}

/** The `pending` row holding a thread's generated pictures until their turn is saved. */
const RUN_PICS_ID = (threadId) => `pics:${threadId}`;

/** Strip what IndexedDB shouldn't keep forever: nothing big but the image itself. */
function storableCards(cards) {
  return (cards || []).filter((c) => c.kind !== "error").map(({ tool_call_id, seq, ...c }) => c);
}

/**
 * @param {object} [opts]
 * @param {object} [opts.db] a Dexie db (tests); still only used while there is a scope
 * @param {() => (string|number|null)} [opts.getUserId] the signed-in account, read on every call
 * @param {() => (string|null)} [opts.getGuestScope] the guest's scope when nobody is signed in, read on every call
 */
export function createDeviceRepository({ db = null, getUserId = signedInUserId, getGuestScope = signedOutGuestScope } = {}) {
  const scope = () => userScope(getUserId()) || getGuestScope();
  /** The account's (or the signed-out guest's) store, or null when there is neither. */
  const store = () => {
    const sc = scope();
    if (!sc) return null;
    return db || agenticV2Db(sc);
  };
  const get = () => {
    const s = store();
    if (!s) throw Object.assign(new Error("not signed in"), { status: 401 });
    return s;
  };
  // Card states chosen before the turn was saved (a live turn): folded in by saveTurn.
  const pendingCardStates = new Map(); // `${runId}|${cardId}` -> entry
  const pointers = activePointers(scope);
  const dropPending = (id) =>
    Promise.resolve()
      .then(() => store()?.pending.delete(id))
      .catch(() => {});
  /** Drops the kept pictures of `runIds` (all of them when null) once their turn is saved or deleted. */
  async function dropRunPics(threadId, runIds) {
    const s = store();
    if (!s || !threadId) return;
    const id = RUN_PICS_ID(threadId);
    await s.transaction("rw", s.pending, async () => {
      const row = await s.pending.get(id);
      const pics = Object.fromEntries(Object.entries(row?.pics || {}).filter(([key]) => runIds && !runIds.some((r) => key.startsWith(`${r}:`))));
      if (Object.keys(pics).length) await s.pending.put({ id, pics });
      else await s.pending.delete(id);
    });
  }
  return {
    mode: "device",
    getActiveRun: pointers.getActiveRun,
    async setActiveRun(id, value) {
      pointers.setActiveRun(id, value);
      const inline = attachmentRefs(value?.attachments).filter((a) => a.data_url);
      if (!inline.length || !store()) return dropPending(id);
      await get().pending.put({ id, turn_id: value.turn_id, attachments: attachmentRefs(value.attachments) });
    },
    clearActiveRun(id) {
      pointers.clearActiveRun(id);
      return dropPending(id);
    },
    /** The pictures of the run being resumed, when the pointer could not hold them. */
    async activeRunAttachments(id, turnId) {
      const row = await store()?.pending.get(id);
      return row && row.turn_id === turnId ? row.attachments : null;
    },
    /**
     * BUG-034: a generated picture, kept the moment it arrives. The harness
     * drops its copy of a device chat's picture minutes after the run ends,
     * so a chat left (or reloaded) mid-run would come back without it.
     */
    async keepRunPic(threadId, runId, card) {
      const s = store();
      const b64 = card?.kind === "image" ? card.data?.b64 : null;
      if (!s || !threadId || !runId || !card.id || typeof b64 !== "string" || !b64) return;
      const id = RUN_PICS_ID(threadId);
      await s.transaction("rw", s.pending, async () => {
        const row = await s.pending.get(id);
        await s.pending.put({ id, pics: { ...(row?.pics || {}), [`${runId}:${card.id}`]: { b64, mime: card.data.mime || "image/png" } } });
      });
    },
    /** `${runId}:${cardId}` → {b64, mime}: the pictures kept by keepRunPic. */
    async runPics(threadId) {
      const row = threadId ? await store()?.pending.get(RUN_PICS_ID(threadId)) : null;
      return row?.pics || {};
    },
    async listThreads() {
      const s = store();
      if (!s) return { threads: [], next_cursor: null };
      const rows = await s.threads.orderBy("updated_at").reverse().limit(100).toArray();
      return { threads: rows, next_cursor: null };
    },
    async loadThread(id) {
      const s = store();
      if (!s) throw Object.assign(new Error("not found"), { status: 404 });
      const thread = await s.threads.get(id);
      if (!thread) throw Object.assign(new Error("not found"), { status: 404 });
      const messages = await s.messages.where("[thread_id+seq]").between([id, 0], [id, Infinity]).toArray();
      return { title: thread.title, turns: turnsFromMessages(messages), thread };
    },
    async renameThread(id, title) {
      await get().threads.update(id, { title, updated_at: Date.now() });
    },
    async deleteThread(id) {
      await get().transaction("rw", get().threads, get().messages, async () => {
        await get().messages.where("thread_id").equals(id).delete();
        await get().threads.delete(id);
      });
      writeActive(scope(), id, null);
      await dropPending(id);
      await dropRunPics(id, null).catch(() => {});
    },
    async touchThread(id, { title, lane } = {}) {
      if (!id || !store()) return;
      const prev = await get().threads.get(id);
      // A lane that isn't known counts as uncensored (the server rule, history.js).
      await get().threads.put({ id, title: prev?.title || title || "New chat", lane: prev?.lane || lane || "uncensored", created_at: prev?.created_at || Date.now(), updated_at: Date.now() });
    },
    async saveTurn(threadId, turn, view) {
      if (!threadId || !store()) return;
      // A turn loaded from here has its user row's id (`<turn>:u`); saved again
      // (a "Continue" or an approval continuation) it keeps its rows and its
      // place (RW2-6), instead of moving to the end as a new pair.
      const base = String(turn.id).endsWith(":u") ? String(turn.id).slice(0, -2) : turn.id;
      const existing = await get().messages.get(`${base}:u`);
      // A new turn goes after the highest seq (not the row count: older saves may have left gaps).
      const lastRow = existing ? null : await get().messages.where("[thread_id+seq]").between([threadId, -Infinity], [threadId, Infinity]).last();
      const seq = Number.isInteger(existing?.seq) ? existing.seq : (Number.isFinite(lastRow?.seq) ? lastRow.seq : 0) + 1;
      const lane = turn.lane || view.lane || "uncensored";
      const runIds = turn.runIds || [];
      const cardStates = {};
      for (const [key, entry] of pendingCardStates) {
        const [runId, cardId] = key.split("|");
        if (runIds.includes(runId)) {
          cardStates[cardId] = entry;
          pendingCardStates.delete(key);
        }
      }
      // Decisions already kept on the saved answer stay (a re-save must not offer a card again).
      if (existing) {
        const prevAnswer = await get().messages.get(`${base}:a`);
        for (const [cardId, entry] of Object.entries(prevAnswer?.card_states || {})) if (!(cardId in cardStates)) cardStates[cardId] = entry;
      }
      const status = view.status === "finished" ? "complete" : view.status === "cancelled" ? "cancelled" : "error";
      const attachments = attachmentRefs(turn.user.attachments);
      await get().messages.bulkPut([
        {
          id: `${base}:u`,
          thread_id: threadId,
          seq,
          role: "user",
          text: turn.user.text,
          // Kept so the pictures (and every later @img label) are still there after a reload.
          ...(attachments.length ? { attachments } : {}),
          lane,
          run_id: turn.run_id || turn.runIds[0] || null,
          created_at: new Date(turn.createdAt || Date.now()).toISOString(),
        },
        { id: `${base}:a`, thread_id: threadId, seq: seq + 1, role: "assistant", text: view.text, lane, cards: storableCards(view.cards), ...(Object.keys(cardStates).length ? { card_states: cardStates } : {}), sources: view.sources, status, refused: view.refused === true, ...(view.refused === true && view.refusedReason ? { refused_reason: view.refusedReason } : {}), driver: view.usage?.driver || view.driver || null, cost_usd: view.usage?.cost_usd ?? null, run_id: turn.runIds[turn.runIds.length - 1] || null, created_at: new Date().toISOString() },
      ]);
      await get().threads.update(threadId, { updated_at: Date.now() });
      await dropRunPics(threadId, runIds).catch(() => {});
    },
    /**
     * Keep a card's state (skipped / approved / done) on its saved message,
     * so a reload never offers a video's Generate (and its bill) again.
     */
    async setCardState(messageId, cardId, cardState) {
      if (!messageId || !cardId || !store()) return null;
      const entry = cardState && typeof cardState === "object" ? { ...cardState } : { state: cardState };
      const row = await get().messages.get(messageId);
      if (!row) return null;
      await get().messages.update(messageId, { card_states: { ...(row.card_states || {}), [cardId]: entry } });
      return { id: cardId, ...entry };
    },
    /** A live turn not saved yet: remember the state until saveTurn writes the card. */
    setPendingCardState(runId, cardId, cardState) {
      if (!runId || !cardId) return;
      pendingCardStates.set(`${runId}|${cardId}`, cardState && typeof cardState === "object" ? { ...cardState } : { state: cardState });
    },
  };
}

/** Rows of `rows` whose id `table` doesn't have yet, added (an existing row is never overwritten). */
async function addMissing(table, rows) {
  if (!rows.length) return 0;
  const have = await table.bulkGet(rows.map((r) => r.id));
  const fresh = rows.filter((_, i) => !have[i]);
  if (fresh.length) await table.bulkAdd(fresh);
  return fresh.length;
}

/**
 * A guest who signs in keeps their on-device chats in this browser: every
 * thread, message and kept picture of the guest store is copied into the
 * account's store (ids already there are left alone), and only once that
 * copy has committed is the guest store deleted. Running it again, or after
 * a failure part-way, copies what is missing and deletes then.
 * @returns {Promise<{threads:number}>} how many threads were added
 */
export async function adoptGuestDeviceThreads(userId, { guestId = typeof window === "undefined" ? null : getGuestId() } = {}) {
  const from = guestScope(guestId);
  const to = userScope(userId);
  if (!from || !to || !(await Dexie.exists(dbName(from)))) return { threads: 0 };
  const src = agenticV2Db(from);
  const dst = agenticV2Db(to);
  const [threads, messages, pending] = await Promise.all([src.threads.toArray(), src.messages.toArray(), src.pending.toArray()]);
  const added = await dst.transaction("rw", dst.threads, dst.messages, dst.pending, async () => {
    const count = await addMissing(dst.threads, threads);
    await addMissing(dst.messages, messages);
    await addMissing(dst.pending, pending);
    return count;
  });
  dbInstances.delete(from);
  await src.delete();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(DEVICE_THREADS_CHANGED_EVENT));
  return { threads: added };
}

// ------------------------------------------------------------- temporary

export function createTemporaryRepository() {
  return {
    mode: "temporary",
    listThreads: async () => ({ threads: [], next_cursor: null }),
    loadThread: async () => ({ title: null, turns: [] }),
    renameThread: async () => {},
    deleteThread: async () => {},
    touchThread: async () => {},
    saveTurn: async () => {},
    setCardState: async () => null,
    getActiveRun: (id) => memoryActive.get(id) || null,
    setActiveRun: (id, v) => (v ? memoryActive.set(id, v) : memoryActive.delete(id)),
    clearActiveRun: (id) => memoryActive.delete(id),
  };
}

export function repositoryFor(mode) {
  if (mode === "device") return createDeviceRepository();
  if (mode === "temporary") return createTemporaryRepository();
  return createStudioRepository();
}
