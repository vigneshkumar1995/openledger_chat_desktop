/**
 * Browser client for the Phase 3 user APIs (plan §3.1–§3.7).
 * ------------------------------------------------------------------
 * Studio's `/api/v1/agentic/*` routes are called with the user's own JWT
 * (nodeServerAxios, like thread-repository.js), so Studio scopes every
 * row to the caller. The few things the BFF must decide — saving a
 * proposed memory, undoing a saved one, preferences — go through
 * `/api/agentic/v2/*`.
 *
 * ⚠️ Device and temporary chats never call any of this with chat content:
 * the screens that do are only offered for synced chats.
 */

import { API_BASE } from "./run-client";
import { DELETE_ALL_PHRASE } from "./privacy";
import { assistantPayload, draftFrom } from "./assistants";
import { friendlyError } from "./friendly-error";
import { assetsQuery, jobsQuery } from "./media";

const enc = encodeURIComponent;

/** `{key}`, `{data:{key}}`, `{data}` or the body itself. */
function pick(body, key) {
  if (body == null) return body;
  if (key && body[key] !== undefined) return body[key];
  if (body.data !== undefined) return key && body.data?.[key] !== undefined ? body.data[key] : body.data;
  return body;
}

/**
 * The unread count is asked for by the header bell as it mounts, and a
 * mount can happen twice in quick succession (a remount, React's dev
 * double effects) — two identical GETs on load. Calls within this window
 * share one request (and its answer). Far shorter than the bell's 60 s
 * poll, so polling is unchanged. Shared across api instances using the
 * default fetch; an injected fetch (tests) gets its own.
 */
const UNREAD_SHARE_MS = 2_000;
const sharedUnread = { promise: null, at: 0 };

export class AgenticApiError extends Error {
  constructor(status, body) {
    // Never "request failed (502)" or a bare server code: the screen shows this.
    super(friendlyError({ status, code: body?.code || null, message: body?.message || "" }));
    this.name = "AgenticApiError";
    this.status = status;
    this.code = body?.code || null;
    // Office editors: a save clash names the newest version; a refused spec names the part.
    this.latestVersion = Number.isInteger(body?.latest_version) ? body.latest_version : null;
    this.path = typeof body?.path === "string" ? body.path : null;
  }
}

/**
 * @param {object} [opts]
 * @param {object} [opts.http]  axios-like {get, post, patch, put, delete}; default nodeServerAxios
 * @param {typeof fetch} [opts.fetch] for the BFF routes
 * @param {string} [opts.base] BFF base
 */
export function createAgenticApi({ http, fetch: fetchImpl, base = API_BASE } = {}) {
  const api = async () => http || (await import("@/lib/auth/node-server-axios")).default;
  const doFetch = fetchImpl || ((...a) => globalThis.fetch(...a));
  const unreadSlot = fetchImpl ? { promise: null, at: 0 } : sharedUnread;
  function unreadCount() {
    if (unreadSlot.promise && Date.now() - unreadSlot.at < UNREAD_SHARE_MS) return unreadSlot.promise;
    const promise = bff("GET", "/notifications/unread");
    unreadSlot.promise = promise;
    unreadSlot.at = Date.now();
    // A failure is not shared: the next call asks again.
    promise.catch(() => {
      if (unreadSlot.promise === promise) unreadSlot.promise = null;
    });
    return promise;
  }

  async function studio(method, path, { params, body, skipAuth } = {}) {
    const h = await api();
    try {
      const res =
        method === "get"
          ? await h.get(path, { params, skipAuth })
          : method === "delete"
            ? await h.delete(path, { ...(body !== undefined ? { data: body } : {}), skipAuth })
            : await h[method](path, body ?? {}, { skipAuth });
      return res?.data ?? null;
    } catch (err) {
      throw new AgenticApiError(err?.response?.status || err?.status || 0, err?.response?.data || null);
    }
  }

  async function bff(method, path, body) {
    const res = await doFetch(`${base}${path}`, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "include",
      cache: "no-store",
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* empty */
    }
    if (!res.ok) throw new AgenticApiError(res.status, data);
    return data;
  }

  return {
    // ---------------------------------------------------------- memory (M1)
    listMemory: () => studio("get", "/agentic/memory"),
    addMemory: ({ text, kind }) => studio("post", "/agentic/memory", { body: { text, kind, source: "user" } }).then((b) => pick(b, "note")),
    updateMemory: (id, patch) => studio("patch", `/agentic/memory/${enc(id)}`, { body: patch }).then((b) => pick(b, "note")),
    deleteMemory: (id) => studio("delete", `/agentic/memory/${enc(id)}`),
    deleteAllMemory: () => studio("delete", "/agentic/memory", { body: { confirm: "DELETE" } }),
    /** A proposed note (ask mode) → saved. BFF: checks the text and the chat's lane. */
    acceptMemory: ({ text, kind, thread_id, lane, replaces_id }) =>
      bff("POST", "/memory/accept", { text, kind, thread_id, ...(lane ? { lane } : {}), ...(replaces_id ? { replaces_id } : {}) }),
    /** A saved note → deleted ("Undo"). */
    undoMemory: (noteId) => bff("POST", "/memory/undo", { note_id: noteId }),

    // ----------------------------------------------------- preferences
    preferences: () => bff("GET", "/preferences"),
    setPreferences: (patch) => bff("PUT", "/preferences", patch),

    // ----------------------------------------------- R3 code tasks (sandbox)
    longTasks: (threadId) => bff("GET", `/long-tasks?thread_id=${enc(threadId)}`).then((b) => (Array.isArray(b?.tasks) ? b.tasks : [])),
    stopLongTask: (id) => bff("POST", `/long-tasks/${enc(id)}/stop`, {}),
    sandboxUsage: () => bff("GET", "/sandboxes/usage"),

    // ----------------------------------------------------- chats (M2)
    searchThreads: (q, { limit = 20 } = {}) => studio("get", "/agentic/threads/search", { params: { q, limit: Math.min(30, limit) } }).then((b) => pick(b, "results") || []),
    listThreads: (params = {}) => studio("get", "/agentic/threads", { params }),
    folders: () => studio("get", "/agentic/folders").then((b) => pick(b, "folders") || []),
    updateThread: (id, patch) => studio("patch", `/agentic/threads/${enc(id)}`, { body: patch }).then((b) => pick(b, "thread")),
    deleteThread: (id) => studio("delete", `/agentic/threads/${enc(id)}`),
    restoreThread: (id) => studio("post", `/agentic/threads/${enc(id)}/restore`).then((b) => pick(b, "thread")),

    // ---------------------------------------------------- privacy (M3)
    startExport: () => studio("post", "/agentic/export"),
    exportStatus: (id) => studio("get", `/agentic/export/${enc(id)}`),
    deleteAllData: () => studio("delete", "/agentic/data", { body: { confirm: DELETE_ALL_PHRASE } }),

    // ------------------------------------------------ share/export (M4)
    createShare: (threadId) => studio("post", `/agentic/threads/${enc(threadId)}/share`),
    listShares: (threadId) => studio("get", "/agentic/shares", { params: { thread_id: threadId } }).then((b) => pick(b, "shares") || []),
    revokeShare: (shareId) => studio("delete", `/agentic/shares/${enc(shareId)}`),
    exportChat: (threadId, format) => studio("post", `/agentic/threads/${enc(threadId)}/export`, { body: { format } }),

    // --------------------------------------------------- projects (M5)
    listProjects: () => studio("get", "/agentic/projects").then((b) => pick(b, "projects") || []),
    getProject: (id) => studio("get", `/agentic/projects/${enc(id)}`).then((b) => pick(b, "project")),
    createProject: (body) => studio("post", "/agentic/projects", { body }).then((b) => pick(b, "project")),
    updateProject: (id, body) => studio("patch", `/agentic/projects/${enc(id)}`, { body }).then((b) => pick(b, "project")),
    deleteProject: (id) => studio("delete", `/agentic/projects/${enc(id)}`),
    projectFiles: (id) => studio("get", `/agentic/projects/${enc(id)}/files`).then((b) => pick(b, "files") || []),
    /** Removes an uploaded file (a project file or a chat attachment); the project's list stops showing it. */
    deleteFile: (id) => studio("delete", `/agentic/files/${enc(id)}`),
    projectThreads: (id) => studio("get", "/agentic/threads", { params: { project_id: id, limit: 50 } }).then((b) => pick(b, "threads") || []),

    // ---------------------------------------------------- library (M6)
    listAssets: (params) => studio("get", "/agentic/assets", { params }),
    deleteAsset: (id) => studio("delete", `/agentic/assets/${enc(id)}`),

    // ------------------------------------------- media studio (R1 §3.2)
    // Through the BFF: op/input checked there, plain-words errors, session cookie.
    /** {op, input} → {quote_id, price_usd, max_usd, limits, needs_approval}. */
    mediaQuote: (op, input) => bff("POST", "/media/quote", { op, input }).then((b) => b?.quote || null),
    /** {quote_id} | {op, input} → job. A paid op without a quote throws status 402 code approval_required. */
    createMediaJob: (body) => bff("POST", "/media/jobs", body).then((b) => b?.job || null),
    listMediaJobs: (params = {}) => {
      const qs = jobsQuery(params);
      return bff("GET", `/media/jobs${qs ? `?${qs}` : ""}`).then((b) => ({ jobs: Array.isArray(b?.jobs) ? b.jobs : [], next_cursor: b?.next_cursor || null }));
    },
    getMediaJob: (id) => bff("GET", `/media/jobs/${enc(id)}`).then((b) => b?.job || null),
    cancelMediaJob: (id) => bff("POST", `/media/jobs/${enc(id)}/cancel`, {}).then((b) => b?.job || null),
    /** The library through the BFF ({kind: "audio"} included). */
    listMediaAssets: (params = {}) => {
      const qs = assetsQuery(params);
      return bff("GET", `/assets${qs ? `?${qs}` : ""}`).then((b) => ({ assets: Array.isArray(b?.assets) ? b.assets : [], next_cursor: b?.next_cursor || null }));
    },
    /** The version chain an asset belongs to, oldest first. */
    assetVersions: (id) => bff("GET", `/assets/${enc(id)}/versions`).then((b) => (Array.isArray(b?.versions) ? b.versions : [])),

    // ------------------------------------- office editors (R2 O1–O4, §3.2)
    // Through the BFF (session cookie, id and shape checks, plain-words errors).
    /** A document or deck with its spec, for the Docs and Slides editors. */
    getEditableDocument: (id) => bff("GET", `/documents/${enc(id)}?edit=1`),
    /** The chain's versions, oldest first: [{id, version, created_at, source}]. */
    documentVersions: (id) => bff("GET", `/documents/${enc(id)}/versions`).then((b) => (Array.isArray(b?.versions) ? b.versions : [])),
    /** {spec, base_version} → the new version (its own id). 409 version_conflict carries `latest_version`. */
    saveDocument: (id, { spec, base_version }) => bff("PUT", `/documents/${enc(id)}`, { spec, base_version }).then((b) => b?.document || null),
    /** A new version copied from `version`. */
    restoreDocument: (id, version) => bff("POST", `/documents/${enc(id)}/restore`, { version }).then((b) => b?.document || null),
    listComments: (id) => bff("GET", `/documents/${enc(id)}/comments`).then((b) => (Array.isArray(b?.comments) ? b.comments : [])),
    /** {block_id, body, parent_comment_id?} → the comment. */
    addComment: (id, body) => bff("POST", `/documents/${enc(id)}/comments`, body).then((b) => b?.comment || null),
    /** {body} | {resolved} → the comment. */
    updateComment: (commentId, patch) => bff("PATCH", `/comments/${enc(commentId)}`, patch).then((b) => b?.comment || null),
    deleteComment: (commentId) => bff("DELETE", `/comments/${enc(commentId)}`),
    /** {block_ids, preset | instruction, base_version} → proposed blocks (not saved). */
    rewriteBlocks: (id, body) => bff("POST", `/documents/${enc(id)}/rewrite`, body).then((b) => (Array.isArray(b?.blocks) ? b.blocks : [])),

    // ---------------------------------- scheduled + notifications (Phase 5)
    // Through the BFF (session auth, id checks, plain-words errors).
    listTasks: (status) => bff("GET", `/tasks${status ? `?status=${enc(status)}` : ""}`).then((b) => b?.tasks || []),
    createTask: (body) => bff("POST", "/tasks", body).then((b) => b?.task || null),
    updateTask: (id, patch) => bff("PATCH", `/tasks/${enc(id)}`, patch).then((b) => b?.task || null),
    deleteTask: (id) => bff("DELETE", `/tasks/${enc(id)}`),
    runTask: (id) => bff("POST", `/tasks/${enc(id)}/run`, {}).then((b) => b?.task || null),
    notifications: ({ cursor, limit = 20 } = {}) => bff("GET", `/notifications?limit=${enc(limit)}${cursor ? `&cursor=${enc(cursor)}` : ""}`),
    unreadCount,
    markRead: (ids) => {
      unreadSlot.promise = null; // a shared count from before this is stale
      return bff("POST", "/notifications/read", ids ? { ids } : {});
    },

    // ------------------------------------------------------- connectors
    // Through the BFF: Studio keeps the tokens; the browser sees only the account email.
    listConnectors: () =>
      bff("GET", "/connectors").then((b) => ({
        available: b?.available === true,
        connectors: Array.isArray(b?.connectors) ? b.connectors : [],
        catalog: b?.catalog && typeof b.catalog === "object" ? b.catalog : {},
      })),
    startGoogle: () => bff("POST", "/connectors/google/start", {}).then((b) => b?.url || null),
    disconnectGoogle: () => bff("DELETE", "/connectors/google"),
    /** A public wallet address (the page refuses keys and phrases before calling). */
    saveWallet: (provider, address) => bff("POST", "/connectors/wallets", { provider, address }).then((b) => b?.connector || null),
    removeWallet: (provider) => bff("DELETE", `/connectors/wallets/${enc(provider)}`),
    /** {kind, name?, server_url?, token?} → {id, next: "oauth"|"done", url?}. */
    startMcp: (body) => bff("POST", "/connectors/mcp", body),
    /** Browse: {q?, category?, featured?, cursor?} → {available, items, next_cursor}. */
    connectorCatalog: ({ q, category, featured, cursor } = {}) => {
      const sp = new URLSearchParams();
      if (q) sp.set("q", q);
      if (category) sp.set("category", category);
      if (featured) sp.set("featured", "1");
      if (cursor) sp.set("cursor", cursor);
      const qs = sp.toString();
      return bff("GET", `/connectors/catalog${qs ? `?${qs}` : ""}`).then((b) => ({
        available: b?.available !== false,
        items: Array.isArray(b?.items) ? b.items : [],
        next_cursor: typeof b?.next_cursor === "string" ? b.next_cursor : null,
      }));
    },
    /** In-chat suggestions: featured entries the user hasn't connected. */
    connectorSuggestions: () => bff("GET", "/connectors/suggestions").then((b) => (Array.isArray(b?.items) ? b.items : [])),
    setMcpActions: (id, enabled) => bff("PATCH", `/connectors/mcp/${enc(id)}`, { actions_enabled: Boolean(enabled) }).then((b) => b?.connector || null),
    removeMcp: (id) => bff("DELETE", `/connectors/mcp/${enc(id)}`),

    // ------------------------------------------------- assistants (M7)
    listAssistants: () => studio("get", "/agentic/assistants").then((b) => pick(b, "assistants") || []),
    getAssistant: (id) => studio("get", `/agentic/assistants/${enc(id)}`).then((b) => pick(b, "assistant")),
    createAssistant: (body) => studio("post", "/agentic/assistants", { body }).then((b) => pick(b, "assistant")),
    updateAssistant: (id, body) => studio("patch", `/agentic/assistants/${enc(id)}`, { body }).then((b) => pick(b, "assistant")),
    deleteAssistant: (id) => studio("delete", `/agentic/assistants/${enc(id)}`),
    /** "Use" on a built-in starter: copy it into the user's list (plan §3.7). */
    async copyStarter(starter) {
      const { value, error } = assistantPayload(draftFrom(starter));
      if (error) throw new AgenticApiError(400, { message: error });
      return pick(await studio("post", "/agentic/assistants", { body: value }), "assistant");
    },

    // ------------------------------------------------------- souls (public catalog; /run stays authed)
    listSouls: (opts = {}) => {
      const params = {};
      if (opts.limit != null) params.limit = opts.limit;
      if (opts.cursor) params.cursor = opts.cursor;
      if (opts.q) params.q = opts.q;
      if (opts.category) params.category = opts.category;
      return studio("get", "/public/agentic/souls", { skipAuth: true, params }).then((b) => ({
        souls: pick(b, "souls") || [],
        next_cursor: typeof b?.next_cursor === "string" ? b.next_cursor : null,
        categories: Array.isArray(b?.categories) ? b.categories : [],
        trial: Array.isArray(b?.trial) ? b.trial : [],
      }));
    },
    getSoul: (slugOrId) => studio("get", `/public/agentic/souls/${enc(slugOrId)}`, { skipAuth: true }).then((b) => pick(b, "soul")),
  };
}

let shared = null;
/** The app-wide instance. */
export const agenticApi = () => (shared ||= createAgenticApi());
