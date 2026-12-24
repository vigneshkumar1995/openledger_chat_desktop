/**
 * Browser client for the team rooms BFF routes (/api/agentic/v2/rooms/*,
 * plan §3.2). Errors are AgenticApiError, whose message is already in
 * plain words for the screen.
 */

import { AgenticApiError } from "../agentic-api";
import { API_BASE } from "../run-client";

const enc = encodeURIComponent;

/**
 * @param {object} [opts]
 * @param {typeof fetch} [opts.fetch]
 * @param {string} [opts.base]
 */
export function createRoomsApi({ fetch: fetchImpl, base = API_BASE } = {}) {
  const doFetch = fetchImpl || ((...a) => globalThis.fetch(...a));

  async function bff(method, path, body, { signal } = {}) {
    let res;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers: body !== undefined ? { "Content-Type": "application/json" } : {},
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: "include",
        cache: "no-store",
        signal,
      });
    } catch (err) {
      if (err?.name === "AbortError") throw err;
      throw new AgenticApiError(0, null);
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* empty */
    }
    if (!res.ok) throw new AgenticApiError(res.status, data);
    return data;
  }

  const room = (id) => `/rooms/${enc(id)}`;

  return {
    listRooms: ({ archived = false } = {}) => bff("GET", `/rooms${archived ? "?archived=1" : ""}`).then((b) => b?.rooms || []),
    createRoom: (body) => bff("POST", "/rooms", body).then((b) => b?.room || null),
    getRoom: (id, opts) => bff("GET", room(id), undefined, opts).then((b) => b?.room || null),
    updateRoom: (id, patch) => bff("PATCH", room(id), patch).then((b) => b?.room || null),
    deleteRoom: (id) => bff("DELETE", room(id)),

    listMembers: (id) => bff("GET", `${room(id)}/members`).then((b) => b?.members || []),
    addMember: (id, body) => bff("POST", `${room(id)}/members`, body).then((b) => b?.member || null),
    updateMember: (id, mid, patch) => bff("PATCH", `${room(id)}/members/${enc(mid)}`, patch).then((b) => b?.member || null),
    removeMember: (id, mid) => bff("DELETE", `${room(id)}/members/${enc(mid)}`),

    /** {before_seq?, after_seq?, parent?, limit?} → {messages, next} */
    listMessages: (id, query = {}, opts) => {
      const sp = new URLSearchParams();
      for (const k of ["before_seq", "after_seq", "parent", "limit"]) if (query[k] !== undefined && query[k] !== null) sp.set(k, String(query[k]));
      const qs = sp.toString();
      return bff("GET", `${room(id)}/messages${qs ? `?${qs}` : ""}`, undefined, opts).then((b) => ({ messages: b?.messages || [], next: b?.next ?? null }));
    },
    /** {text, parent_message_id?, shared_request?, idem_key, attachments?} → {message, turns} */
    sendMessage: (id, body) => bff("POST", `${room(id)}/messages`, body).then((b) => ({ message: b?.message || null, turns: b?.turns || [] })),
    editMessage: (id, mid, text) => bff("PATCH", `${room(id)}/messages/${enc(mid)}`, { text }).then((b) => b?.message || null),
    deleteMessage: (id, mid) => bff("DELETE", `${room(id)}/messages/${enc(mid)}`),
    pin: (id, mid, on) => bff(on ? "POST" : "DELETE", `${room(id)}/messages/${enc(mid)}/pin`, on ? {} : undefined),

    stop: (id, rootMessageId) => bff("POST", `${room(id)}/stop`, rootMessageId ? { root_message_id: rootMessageId } : {}),

    listTasks: (id) => bff("GET", `${room(id)}/tasks`).then((b) => b?.tasks || []),
    createTask: (id, body) => bff("POST", `${room(id)}/tasks`, body).then((b) => b?.task || null),
    updateTask: (id, tid, patch) => bff("PATCH", `${room(id)}/tasks/${enc(tid)}`, patch).then((b) => b?.task || null),
    deleteTask: (id, tid) => bff("DELETE", `${room(id)}/tasks/${enc(tid)}`),

    templates: () => bff("GET", "/agent-templates").then((b) => b?.templates || []),
    models: (lane = "standard") => bff("GET", `/agent-models?lane=${enc(lane)}`).then((b) => b?.models || []),

    /** The SSE URL for a room (room-events.js adds `after`). */
    eventsUrl: (id) => `${base}${room(id)}/events`,
  };
}

let shared = null;
export const roomsApi = () => (shared ||= createRoomsApi());

/** A fresh idempotency key for one send (retries reuse it). */
export function newIdemKey() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, "");
  const bytes = new Uint8Array(16);
  c?.getRandomValues?.(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("") || `k${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}
