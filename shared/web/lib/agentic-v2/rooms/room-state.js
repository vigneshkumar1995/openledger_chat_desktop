/**
 * A team room's client state, as a pure reducer (plan §3.6, §3.7).
 * ------------------------------------------------------------------
 * Messages come from three places that overlap: REST pages, live events
 * and the person's own optimistic sends. They are merged by message id,
 * so the same message from two sources is one row:
 *
 *   - a REST page and an event for the same id → one row, newest fields;
 *   - an optimistic send is a local row (`local:<idem_key>`) until either
 *     the POST answers or its `message.created` event arrives (matched by
 *     idem_key when the event carries it, else by same text and thread);
 *     whichever comes second finds the real row already there.
 *
 * The top-level list is a window of at most MAX_TOP messages: loading
 * older pages past it drops the newest (hasNewer), and live messages past
 * it drop the oldest (hasOlder), so a long room never grows memory.
 * Replies are kept per thread, MAX_REPLIES each.
 */

import { TURN_ACTIVE, publicBoardTask, publicMember, publicMessage, publicTurn } from "./shapes";
import { tx } from "@/lib/i18n/translate";

export const MAX_TOP = 400;
export const MAX_REPLIES = 300;
export const MAX_NOTICES = 3;
/** A queued/running turn with no news for this long is dropped from the working lines. */
export const TURN_STALE_MS = 6 * 60_000;
const LOCAL = "local:";
const PENDING_SEQ = Number.MAX_SAFE_INTEGER;

export const isLocalId = (id) => typeof id === "string" && id.startsWith(LOCAL);

/** -1 / 0 / 1 for two Redis stream ids ("ms-seq"); a missing id sorts first. */
export function compareStreamIds(a, b) {
  if (a === b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  const [am, as] = String(a).split("-");
  const [bm, bs] = String(b).split("-");
  if (am.length !== bm.length) return am.length < bm.length ? -1 : 1;
  if (am !== bm) return am < bm ? -1 : 1;
  const x = Number(as || 0);
  const y = Number(bs || 0);
  return x === y ? 0 : x < y ? -1 : 1;
}

export function initialRoomState(roomId) {
  return {
    roomId,
    room: null,
    members: [],
    byId: {},
    top: [], // top-level message ids, by seq
    replies: {}, // parentId -> reply ids, by seq
    hasOlder: false,
    hasNewer: false,
    loaded: false,
    unseen: 0, // live top-level messages that arrived beyond the window
    turns: {}, // turnId -> {id, assistant_id, handle, status, label, root_message_id, at}
    finishedTurns: [], // ids of turns that ended (the last 200), so a late event is ignored
    tasks: {}, // taskId -> Task
    tasksLoaded: false,
    pins: {}, // messageId -> {id, text, author, at}
    notices: [], // [{id, text}]
    cardStates: {}, // `${messageId}:${cardId}` -> "approved" | "rejected"
  };
}

const bySeq = (byId) => (a, b) => (byId[a]?.seq ?? 0) - (byId[b]?.seq ?? 0) || (a < b ? -1 : a > b ? 1 : 0);

function insertSorted(list, id, byId) {
  if (list.includes(id)) return list;
  const seq = byId[id]?.seq ?? 0;
  // Live messages almost always belong at the end: check that first.
  const lastId = list[list.length - 1];
  if (!lastId || (byId[lastId]?.seq ?? 0) <= seq) return [...list, id];
  return [...list, id].sort(bySeq(byId));
}

/** Drop ids from byId that no list references any more (after a trim). */
function prune(byId, keep) {
  const out = {};
  for (const id of keep) if (byId[id]) out[id] = byId[id];
  return out;
}

function allIds(state, top = state.top, replies = state.replies) {
  const ids = new Set(top);
  for (const list of Object.values(replies)) for (const id of list) ids.add(id);
  // Parents of open threads stay even when outside the window.
  for (const parent of Object.keys(replies)) ids.add(parent);
  return ids;
}

function mergeMessage(prev, next) {
  if (!prev) return next;
  return {
    ...prev,
    ...next,
    // A reply counted locally is not undone by an older copy of the parent.
    reply_count: Math.max(prev.reply_count || 0, next.reply_count || 0),
  };
}

function trackPin(pins, m) {
  if (!m) return pins;
  if (m.pinned && !m.deleted) {
    const at = pins[m.id]?.at ?? m.seq;
    return { ...pins, [m.id]: { id: m.id, text: m.text, author: m.author, at } };
  }
  if (pins[m.id]) {
    const { [m.id]: _gone, ...rest } = pins;
    return rest;
  }
  return pins;
}

/** Find the optimistic row a real message confirms. */
function pendingMatch(state, m) {
  if (m.author?.kind !== "user") return null;
  if (m.idem_key && state.byId[`${LOCAL}${m.idem_key}`]) return `${LOCAL}${m.idem_key}`;
  const list = m.parent_message_id ? state.replies[m.parent_message_id] || [] : state.top;
  for (const id of list) {
    const row = state.byId[id];
    if (isLocalId(id) && row && !row.failed && row.text === m.text && (row.parent_message_id || null) === (m.parent_message_id || null)) return id;
  }
  return null;
}

function removeLocal(state, localId) {
  if (!localId || !state.byId[localId]) return state;
  const row = state.byId[localId];
  const { [localId]: _gone, ...byId } = state.byId;
  if (row.parent_message_id) {
    const list = (state.replies[row.parent_message_id] || []).filter((x) => x !== localId);
    return { ...state, byId, replies: { ...state.replies, [row.parent_message_id]: list } };
  }
  return { ...state, byId, top: state.top.filter((x) => x !== localId) };
}

/** Put one real message into the state (from REST, an event or a POST answer). */
function upsert(state, raw, { live = false } = {}) {
  const m = publicMessage(raw);
  if (!m) return state;
  let s = removeLocal(state, pendingMatch(state, m));
  const known = Boolean(s.byId[m.id]);
  if (m.deleted) return removeMessage(s, m.id);
  const byId = { ...s.byId, [m.id]: mergeMessage(s.byId[m.id], m) };
  s = { ...s, byId, pins: trackPin(s.pins, byId[m.id]) };

  if (m.parent_message_id) {
    const pid = m.parent_message_id;
    const parent = s.byId[pid];
    if (parent && live && !known) {
      s = { ...s, byId: { ...s.byId, [pid]: { ...parent, reply_count: (parent.reply_count || 0) + 1 } } };
    }
    if (!s.replies[pid]) {
      // That thread isn't open: count the reply, don't keep it.
      const { [m.id]: _skip, ...rest } = s.byId;
      return { ...s, byId: rest };
    }
    const list = insertSorted(s.replies[pid], m.id, s.byId).slice(-MAX_REPLIES);
    return { ...s, replies: { ...s.replies, [pid]: list } };
  }

  if (s.top.includes(m.id)) return s;
  if (live && s.hasNewer) {
    // The window is scrolled back in history: count it, don't load it.
    const { [m.id]: _skip, ...rest } = s.byId;
    return { ...s, byId: rest, unseen: s.unseen + 1 };
  }
  let top = insertSorted(s.top, m.id, s.byId);
  if (top.length <= MAX_TOP) return { ...s, top };
  top = top.slice(top.length - MAX_TOP);
  s = { ...s, top, hasOlder: true };
  return { ...s, byId: prune(s.byId, allIds(s)) };
}

function removeMessage(state, id) {
  if (!state.byId[id] && !state.top.includes(id)) return state;
  const row = state.byId[id];
  const { [id]: _gone, ...byId } = state.byId;
  const { [id]: _thread, ...replies } = state.replies;
  let next = { ...state, byId, replies, top: state.top.filter((x) => x !== id), pins: trackPin(state.pins, { id, pinned: false }) };
  if (row?.parent_message_id) {
    const pid = row.parent_message_id;
    next.replies = { ...next.replies, [pid]: (next.replies[pid] || []).filter((x) => x !== id) };
    const parent = next.byId[pid];
    if (parent) next.byId = { ...next.byId, [pid]: { ...parent, reply_count: Math.max(0, (parent.reply_count || 0) - 1) } };
  }
  return next;
}

function loadPage(state, messages, direction) {
  // direction: "latest" (replace the window) | "older" | "newer"
  let s = state;
  if (direction === "latest") {
    /* Replace the window, except rows the page can't know about: local
       sends still in flight, and live messages newer than the page (an
       event that arrived while the request was out). Rows inside the
       page's range that it doesn't list were deleted, so they go. */
    let pageMax = -1;
    for (const raw of messages) if (raw && !raw.parent_message_id && Number(raw.seq) > pageMax) pageMax = Number(raw.seq);
    const keep = state.top.filter((id) => isLocalId(id) || (state.byId[id]?.seq ?? -1) > pageMax);
    s = { ...state, top: keep, hasNewer: false, unseen: 0 };
  }
  const byId = { ...s.byId };
  const ids = [];
  let pins = s.pins;
  for (const raw of messages) {
    const m = publicMessage(raw);
    if (!m || m.parent_message_id || m.deleted) continue;
    byId[m.id] = mergeMessage(byId[m.id], m);
    pins = trackPin(pins, byId[m.id]);
    ids.push(m.id);
  }
  const real = s.top.filter((id) => !isLocalId(id));
  const locals = s.top.filter(isLocalId);
  let merged = [...new Set([...real, ...ids])].sort(bySeq(byId));
  let { hasOlder, hasNewer } = s;
  if (merged.length > MAX_TOP) {
    if (direction === "older") {
      merged = merged.slice(0, MAX_TOP);
      hasNewer = true;
    } else {
      merged = merged.slice(merged.length - MAX_TOP);
      hasOlder = true;
    }
  }
  const top = hasNewer ? merged : [...merged, ...locals];
  const next = { ...s, byId, pins, top, hasOlder, hasNewer, loaded: true };
  return { ...next, byId: prune(byId, allIds(next)) };
}

const MAX_FINISHED = 200;

function upsertTurn(state, raw, patch = {}) {
  const t = raw ? publicTurn(raw) : null;
  const id = t?.id || patch.id;
  if (!id) return state;
  // A late event for a turn that already finished never brings its line back.
  if (state.finishedTurns.includes(id)) return state;
  const prev = state.turns[id];
  // Only the fields an event actually carries: turn.started ({turn_id}) keeps the handle from turn.queued.
  const known = t ? Object.fromEntries(Object.entries(t).filter(([k, v]) => v !== null && v !== undefined && (k !== "status" || raw.status))) : {};
  const next = { ...(prev || {}), ...known, ...patch, id, at: patch.at ?? Date.now() };
  if (!TURN_ACTIVE.has(next.status)) {
    const finishedTurns = [...state.finishedTurns, id].slice(-MAX_FINISHED);
    if (!prev) return { ...state, finishedTurns };
    const { [id]: _done, ...turns } = state.turns;
    return { ...state, turns, finishedTurns };
  }
  return { ...state, turns: { ...state.turns, [id]: next } };
}

/**
 * @param {ReturnType<typeof initialRoomState>} state
 * @param {{type:string, [k:string]:any}} action
 */
export function roomReducer(state, action) {
  switch (action.type) {
    case "room": {
      const room = action.room;
      if (!room) return state;
      return { ...state, room, members: room.members?.length ? room.members : state.members };
    }
    case "members":
      return { ...state, members: (action.members || []).map(publicMember).filter(Boolean) };
    case "page":
      return loadPage(state, action.messages || [], action.direction || "latest");
    case "page.meta":
      return { ...state, hasOlder: action.hasOlder ?? state.hasOlder };
    case "thread": {
      // A thread's replies, loaded when its panel opens.
      let s = state;
      const ids = [];
      const byId = { ...s.byId };
      for (const raw of action.messages || []) {
        const m = publicMessage(raw);
        if (!m || m.deleted) continue;
        // Studio may send the thread's first message with its replies: keep it for the panel's header.
        if (m.id === action.parentId) {
          byId[m.id] = mergeMessage(byId[m.id], m);
          continue;
        }
        if (m.parent_message_id !== action.parentId) continue;
        byId[m.id] = mergeMessage(byId[m.id], m);
        ids.push(m.id);
      }
      const existing = (s.replies[action.parentId] || []).filter((id) => byId[id]);
      const list = [...new Set([...existing, ...ids])].sort(bySeq(byId)).slice(-MAX_REPLIES);
      return { ...s, byId, replies: { ...s.replies, [action.parentId]: list } };
    }
    case "thread.close": {
      if (!state.replies[action.parentId]) return state;
      const { [action.parentId]: _closed, ...replies } = state.replies;
      const next = { ...state, replies };
      return { ...next, byId: prune(state.byId, allIds(next)) };
    }
    case "send.start": {
      const local = {
        id: `${LOCAL}${action.idem_key}`,
        seq: PENDING_SEQ,
        author: { kind: "user", name: "You" },
        text: action.text,
        parent_message_id: action.parent_message_id || null,
        reply_count: 0,
        mentions: [],
        shared_request: Boolean(action.shared_request),
        pinned: false,
        attachments: action.attachments || [],
        cards: [],
        created_at: new Date().toISOString(),
        pending: true,
        idem_key: action.idem_key,
      };
      const byId = { ...state.byId, [local.id]: local };
      if (local.parent_message_id) {
        const list = [...(state.replies[local.parent_message_id] || []), local.id];
        return { ...state, byId, replies: { ...state.replies, [local.parent_message_id]: list } };
      }
      return { ...state, byId, top: state.hasNewer ? state.top : [...state.top, local.id] };
    }
    case "send.ok": {
      let s = removeLocal(state, `${LOCAL}${action.idem_key}`);
      s = upsert(s, action.message, { live: true });
      for (const t of action.turns || []) s = upsertTurn(s, t);
      return s;
    }
    case "send.failed": {
      const id = `${LOCAL}${action.idem_key}`;
      const row = state.byId[id];
      if (!row) return state;
      return { ...state, byId: { ...state.byId, [id]: { ...row, pending: false, failed: action.error || tx("agents:lib.rooms.sendFailed", "That didn't send.") } } };
    }
    case "send.retry": {
      const id = `${LOCAL}${action.idem_key}`;
      const row = state.byId[id];
      if (!row) return state;
      return { ...state, byId: { ...state.byId, [id]: { ...row, pending: true, failed: null } } };
    }
    case "send.discard":
      return removeLocal(state, `${LOCAL}${action.idem_key}`);
    case "message":
      return upsert(state, action.message, { live: action.live !== false });
    case "message.patch": {
      // Only for a message already loaded; otherwise the next page load has it.
      const prev = state.byId[action.id];
      if (!prev) return state;
      return { ...state, byId: { ...state.byId, [action.id]: { ...prev, ...action.patch } } };
    }
    case "message.deleted":
      return removeMessage(state, action.id);
    case "pin": {
      const row = state.byId[action.id];
      const pinned = Boolean(action.pinned);
      let s = state;
      if (row) s = { ...s, byId: { ...s.byId, [action.id]: { ...row, pinned } } };
      const source = row || (action.message ? publicMessage(action.message) : null);
      if (pinned && source) {
        return { ...s, pins: { ...s.pins, [action.id]: { id: action.id, text: source.text, author: source.author, at: action.at ?? Date.now() } } };
      }
      return { ...s, pins: trackPin(s.pins, { id: action.id, pinned: false }) };
    }
    case "turn":
      return upsertTurn(state, action.turn, action.patch);
    case "turns.reset":
      return { ...state, turns: {} };
    case "turns.sweep": {
      const now = action.now ?? Date.now();
      const turns = Object.fromEntries(Object.entries(state.turns).filter(([, t]) => now - (t.at || 0) < TURN_STALE_MS));
      return Object.keys(turns).length === Object.keys(state.turns).length ? state : { ...state, turns };
    }
    case "tasks": {
      const tasks = {};
      for (const raw of action.tasks || []) {
        const t = publicBoardTask(raw);
        if (t) tasks[t.id] = t;
      }
      return { ...state, tasks, tasksLoaded: true };
    }
    case "task": {
      if (action.deleted) {
        if (!state.tasks[action.id]) return state;
        const { [action.id]: _gone, ...tasks } = state.tasks;
        return { ...state, tasks };
      }
      const t = publicBoardTask(action.task);
      if (!t) return state;
      return { ...state, tasks: { ...state.tasks, [t.id]: { ...(state.tasks[t.id] || {}), ...t } } };
    }
    case "notice": {
      const text = typeof action.text === "string" ? action.text.trim().slice(0, 300) : "";
      if (!text) return state;
      return { ...state, notices: [...state.notices, { id: action.id || `n${Date.now()}`, text }].slice(-MAX_NOTICES) };
    }
    case "notice.dismiss":
      return { ...state, notices: state.notices.filter((n) => n.id !== action.id) };
    case "card.state":
      return { ...state, cardStates: { ...state.cardStates, [action.key]: action.state } };
    default:
      return state;
  }
}

/**
 * A live event (room-events.js) → reducer actions. Payloads may wrap the
 * object ({message}, {task}, {turn}) or be it.
 * `refetch` names what must be reloaded instead ("members").
 * @returns {{actions:object[], refetch?:string[]}}
 */
export function actionsForEvent(ev) {
  const d = ev?.data && typeof ev.data === "object" ? ev.data : {};
  switch (ev?.type) {
    case "message.created":
    case "message.updated": {
      if (d.message) return { actions: [{ type: "message", message: d.message, live: true }] };
      // A partial update (e.g. a claim): {message_id, claimed_by}.
      const id = d.message_id ?? d.id;
      if (!id) return { actions: [] };
      const { message_id: _m, room_id: _r, at: _a, ...patch } = d;
      return { actions: [{ type: "message.patch", id: String(id), patch }] };
    }
    case "message.deleted": {
      const id = d.message_id ?? d.id ?? d.message?.id;
      return { actions: id ? [{ type: "message.deleted", id: String(id) }] : [] };
    }
    case "pin.changed": {
      const id = d.message_id ?? d.message?.id;
      return { actions: id ? [{ type: "pin", id: String(id), pinned: d.pinned ?? d.on ?? d.message?.pinned, message: d.message }] : [] };
    }
    case "task.changed": {
      if (d.deleted) return { actions: [{ type: "task", deleted: true, id: String(d.task_id ?? d.id ?? d.task?.id) }] };
      return { actions: [{ type: "task", task: d.task ?? d }] };
    }
    case "member.changed":
      return { actions: [], refetch: ["members"] };
    case "turn.queued":
      return { actions: [{ type: "turn", turn: d.turn ?? d, patch: { status: "queued" } }] };
    case "turn.started": {
      const t = d.turn ?? d;
      const id = t.id ?? t.turn_id;
      return { actions: id ? [{ type: "turn", turn: { ...t, id }, patch: { status: "running" } }] : [] };
    }
    case "turn.progress": {
      const id = d.turn_id ?? d.id;
      const label = typeof d.label === "string" ? d.label.slice(0, 120) : typeof d.text === "string" ? d.text.slice(0, 120) : null;
      return { actions: id ? [{ type: "turn", turn: null, patch: { id: String(id), status: "running", ...(label ? { label } : {}), ...(d.handle ? { handle: d.handle } : {}), ...(d.assistant_id !== undefined ? { assistant_id: d.assistant_id } : {}) } }] : [] };
    }
    case "turn.finished": {
      const id = d.turn_id ?? d.id ?? d.turn?.id;
      return { actions: id ? [{ type: "turn", turn: null, patch: { id: String(id), status: (() => { const st = d.status ?? d.turn?.status; return st && !TURN_ACTIVE.has(st) ? st : "done"; })() } }] : [] };
    }
    case "room.notice":
      return { actions: [{ type: "notice", id: ev.id || undefined, text: d.text ?? d.message }] };
    default:
      return { actions: [] };
  }
}

// ----------------------------------------------------------------- selectors

/** The member a message's author is (for colour and emoji), or null. */
export function memberForAuthor(members, author) {
  if (!author || author.kind !== "agent") return null;
  if (author.is_octo || (!author.assistant_id && (author.handle === "octo" || !author.handle))) return members.find((m) => m.is_octo) || null;
  return members.find((m) => m.assistant_id && m.assistant_id === author.assistant_id) || members.find((m) => m.handle && m.handle === author.handle) || null;
}

/** Working lines: one per agent with an active turn (running first, then queued). */
export function workingAgents(state) {
  const byAgent = new Map();
  for (const t of Object.values(state.turns)) {
    const key = t.assistant_id || (t.handle ? `h:${t.handle}` : "octo");
    const prev = byAgent.get(key);
    if (!prev || (t.status === "running" && prev.status !== "running") || (t.status === prev.status && (t.at || 0) > (prev.at || 0))) byAgent.set(key, t);
  }
  return [...byAgent.values()].sort((a, b) => (a.status === b.status ? (a.at || 0) - (b.at || 0) : a.status === "running" ? -1 : 1));
}

export const hasActiveTurns = (state) => Object.keys(state.turns).length > 0;

/** The pin bar: the 5 latest pins. */
export function latestPins(state, n = 5) {
  return Object.values(state.pins)
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, n);
}

export function boardColumns(state) {
  const cols = { open: [], claimed: [], in_progress: [], blocked: [], done: [], cancelled: [] };
  for (const t of Object.values(state.tasks)) (cols[t.status] || cols.open).push(t);
  for (const k of Object.keys(cols)) cols[k].sort((a, b) => a.position - b.position || a.number - b.number);
  return cols;
}
