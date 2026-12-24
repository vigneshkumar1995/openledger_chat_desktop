/**
 * Team rooms: the JSON shapes of plan §3.2, and the request bodies the BFF
 * accepts. Shared by the BFF (which passes on only these fields) and the
 * browser (which reads only these fields).
 * ------------------------------------------------------------------
 *   Room    {id, title, archived, updated_at, members:[Member], unread?}
 *   Member  {id, kind, assistant_id?, name, handle, emoji, color, model_id, reply_mode, is_octo}
 *   Message {id, seq, author:{kind, assistant_id?, name, handle?, emoji?}, text, parent_message_id,
 *            reply_count, mentions, shared_request, claimed_by?:{handle}, pinned, attachments,
 *            cards, created_at, edited_at}
 *   Turn    {id, assistant_id, handle, status, trigger_message_id, root_message_id, hop}
 *   Task    (board) {id, number, title, body, status, position, assignee_assistant_id,
 *            assignee_is_octo, parent_task_id, depends_on, thread_message_id, result_message_id,
 *            created_at, updated_at}
 */

import { UUID_RE, isUuid } from "../ids";

export { UUID_RE, isUuid };

export const REPLY_MODES = ["mentions", "all", "owner"];
export const TASK_STATUSES = ["open", "claimed", "in_progress", "blocked", "done", "cancelled"];
export const TURN_ACTIVE = new Set(["queued", "running"]);
export const MAX_TEXT = 8000;
export const MAX_TITLE = 120;
export const MAX_AGENTS = 8;
export const MAX_TASK_TITLE = 200;
export const MAX_TASK_BODY = 2000;
export const MESSAGES_PAGE = 50;

const str = (v, max = 400) => (typeof v === "string" ? v.slice(0, max) : "");
const optStr = (v, max = 400) => (typeof v === "string" && v ? v.slice(0, max) : null);
const int = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);
const COLOR_RE = /^#[0-9a-f]{3,8}$/i;
const color = (v) => (typeof v === "string" && COLOR_RE.test(v) ? v : null);

export function publicMember(m) {
  if (!m || typeof m !== "object" || !m.id) return null;
  const kind = m.kind === "user" ? "user" : "agent";
  return {
    id: String(m.id),
    kind,
    assistant_id: optStr(m.assistant_id, 64),
    name: str(m.name, 80) || (m.is_octo ? "HeyOpen" : kind === "user" ? "You" : "Agent"),
    handle: optStr(m.handle, 32),
    emoji: optStr(m.emoji, 16),
    color: color(m.color),
    model_id: optStr(m.model_id, 80),
    reply_mode: REPLY_MODES.includes(m.reply_mode) ? m.reply_mode : kind === "agent" ? "mentions" : null,
    is_octo: Boolean(m.is_octo),
    ...(typeof m.description === "string" ? { description: m.description.slice(0, 300) } : {}),
  };
}

export function publicRoom(r) {
  if (!r || typeof r !== "object" || !isUuid(r.id)) return null;
  return {
    id: r.id,
    title: str(r.title, MAX_TITLE) || "Team chat",
    archived: Boolean(r.archived),
    updated_at: optStr(r.updated_at, 40),
    members: Array.isArray(r.members) ? r.members.map(publicMember).filter(Boolean) : [],
    ...(Number.isFinite(r.unread) ? { unread: Math.max(0, int(r.unread)) } : {}),
  };
}

function publicAuthor(a) {
  const kind = a?.kind === "agent" || a?.kind === "system" ? a.kind : "user";
  return {
    kind,
    assistant_id: optStr(a?.assistant_id, 64),
    name: str(a?.name, 80) || (kind === "system" ? "Notice" : kind === "user" ? "You" : "Agent"),
    handle: optStr(a?.handle, 32),
    emoji: optStr(a?.emoji, 16),
    ...(color(a?.color) ? { color: a.color } : {}),
    ...(a?.is_octo ? { is_octo: true } : {}),
  };
}

export function publicMessage(m) {
  if (!m || typeof m !== "object" || !m.id) return null;
  return {
    id: String(m.id),
    seq: int(m.seq),
    author: publicAuthor(m.author),
    text: str(m.text, MAX_TEXT + 2000),
    parent_message_id: optStr(m.parent_message_id, 64),
    reply_count: Math.max(0, int(m.reply_count)),
    mentions: Array.isArray(m.mentions) ? m.mentions.slice(0, 20) : [],
    shared_request: Boolean(m.shared_request),
    claimed_by: m.claimed_by && typeof m.claimed_by.handle === "string" ? { handle: m.claimed_by.handle.slice(0, 32) } : null,
    pinned: Boolean(m.pinned),
    attachments: Array.isArray(m.attachments) ? m.attachments.slice(0, 20) : [],
    cards: Array.isArray(m.cards) ? m.cards.slice(0, 20) : [],
    created_at: optStr(m.created_at, 40),
    edited_at: optStr(m.edited_at, 40),
    ...(m.deleted || m.deleted_at ? { deleted: true } : {}),
    ...(typeof m.idem_key === "string" ? { idem_key: m.idem_key.slice(0, 80) } : {}),
  };
}

export function publicTurn(t) {
  if (!t || typeof t !== "object" || !t.id) return null;
  return {
    id: String(t.id),
    assistant_id: optStr(t.assistant_id, 64),
    handle: optStr(t.handle, 32),
    status: str(t.status, 20) || "queued",
    trigger_message_id: optStr(t.trigger_message_id, 64),
    root_message_id: optStr(t.root_message_id, 64),
    hop: int(t.hop),
  };
}

export function publicBoardTask(t) {
  if (!t || typeof t !== "object" || !t.id) return null;
  return {
    id: String(t.id),
    number: int(t.number),
    title: str(t.title, MAX_TASK_TITLE),
    body: str(t.body, MAX_TASK_BODY),
    status: TASK_STATUSES.includes(t.status) ? t.status : "open",
    position: int(t.position),
    assignee_assistant_id: optStr(t.assignee_assistant_id, 64),
    assignee_is_octo: Boolean(t.assignee_is_octo),
    parent_task_id: optStr(t.parent_task_id, 64),
    depends_on: Array.isArray(t.depends_on) ? t.depends_on.filter((x) => typeof x === "string").slice(0, 20) : [],
    thread_message_id: optStr(t.thread_message_id, 64),
    result_message_id: optStr(t.result_message_id, 64),
    created_at: optStr(t.created_at, 40),
    updated_at: optStr(t.updated_at, 40),
  };
}

export function publicTemplate(t) {
  if (!t || typeof t !== "object" || !t.id) return null;
  return {
    id: str(t.id, 40),
    name: str(t.name, 80),
    emoji: optStr(t.emoji, 16),
    color: color(t.color),
    description: str(t.description, 300),
    suggested_handle: optStr(t.suggested_handle ?? t.handle, 32),
  };
}

// ------------------------------------------------------------ request bodies

const fail = (error) => ({ value: null, error });

/** POST /rooms {title, agents:[assistant_id], templates:[template_id]} */
export function cleanRoomCreate(body) {
  if (!body || typeof body !== "object") return fail("Give the team chat a title.");
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) return fail("Give the team chat a title.");
  if (title.length > MAX_TITLE) return fail(`Keep the title under ${MAX_TITLE} characters.`);
  const agents = Array.isArray(body.agents) ? [...new Set(body.agents)] : [];
  const templates = Array.isArray(body.templates) ? [...new Set(body.templates)] : [];
  if (!agents.every(isUuid)) return fail("One of those assistants isn't valid.");
  if (!templates.every((t) => typeof t === "string" && /^[a-z0-9_-]{1,40}$/.test(t))) return fail("One of those roles isn't valid.");
  if (agents.length + templates.length > MAX_AGENTS) return fail(`A team chat can have up to ${MAX_AGENTS} agents besides HeyOpen.`);
  return { value: { title, agents, templates }, error: null };
}

/** PATCH /rooms/:id {title?, archived?} */
export function cleanRoomPatch(body) {
  if (!body || typeof body !== "object") return fail("Nothing to change.");
  const out = {};
  if (body.title !== undefined) {
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title || title.length > MAX_TITLE) return fail(`Use a title of 1 to ${MAX_TITLE} characters.`);
    out.title = title;
  }
  if (body.archived !== undefined) out.archived = Boolean(body.archived);
  if (!Object.keys(out).length) return fail("Nothing to change.");
  return { value: out, error: null };
}

/** POST /rooms/:id/members {assistant_id | template_id, reply_mode?} */
export function cleanMemberAdd(body) {
  if (!body || typeof body !== "object") return fail("Pick an assistant or a role.");
  const hasA = body.assistant_id !== undefined && body.assistant_id !== null;
  const hasT = body.template_id !== undefined && body.template_id !== null;
  if (hasA === hasT) return fail("Pick an assistant or a role.");
  if (hasA && !isUuid(body.assistant_id)) return fail("That assistant isn't valid.");
  if (hasT && !(typeof body.template_id === "string" && /^[a-z0-9_-]{1,40}$/.test(body.template_id))) return fail("That role isn't valid.");
  if (body.reply_mode !== undefined && !REPLY_MODES.includes(body.reply_mode)) return fail("Pick when this agent replies.");
  return {
    value: { ...(hasA ? { assistant_id: body.assistant_id } : { template_id: body.template_id }), ...(body.reply_mode ? { reply_mode: body.reply_mode } : {}) },
    error: null,
  };
}

/** PATCH /rooms/:id/members/:mid {reply_mode?, model_id?, assistant_id?} (model_id goes to the assistant). */
export function cleanMemberPatch(body) {
  if (!body || typeof body !== "object") return fail("Nothing to change.");
  const out = {};
  if (body.reply_mode !== undefined) {
    if (!REPLY_MODES.includes(body.reply_mode)) return fail("Pick when this agent replies.");
    out.reply_mode = body.reply_mode;
  }
  if (body.model_id !== undefined) {
    if (body.model_id !== null && !isModelId(body.model_id)) return fail("Pick a model from the list.");
    if (!isUuid(body.assistant_id)) return fail("HeyOpen's model can't be changed here.");
    out.model_id = body.model_id;
    out.assistant_id = body.assistant_id;
  }
  if (!Object.keys(out).length) return fail("Nothing to change.");
  return { value: out, error: null };
}

const IDEM_RE = /^[A-Za-z0-9_-]{8,80}$/;

/** A model id as the catalog writes them: no path tricks, no spaces. */
export const isModelId = (v) => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/.test(v) && !v.includes("..") && !v.includes("//");

function cleanAttachments(list) {
  if (list === undefined || list === null) return { value: [] };
  if (!Array.isArray(list) || list.length > 10) return { error: "Attach up to 10 files." };
  const out = [];
  for (const a of list) {
    if (a && isUuid(a.asset_id)) out.push({ asset_id: a.asset_id });
    else if (a && isUuid(a.file_id)) out.push({ file_id: a.file_id });
    else return { error: "One of the attachments isn't valid." };
  }
  return { value: out };
}

/** POST /rooms/:id/messages {text ≤8000, parent_message_id?, shared_request?, idem_key, attachments?} */
export function cleanMessageSend(body) {
  if (!body || typeof body !== "object") return fail("Write a message first.");
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const atts = cleanAttachments(body.attachments);
  if (atts.error) return fail(atts.error);
  if (!text && !atts.value.length) return fail("Write a message first.");
  if (text.length > MAX_TEXT) return fail(`Keep a message under ${MAX_TEXT.toLocaleString("en-US")} characters.`);
  if (typeof body.idem_key !== "string" || !IDEM_RE.test(body.idem_key)) return fail("Refresh the page and try again.");
  if (body.parent_message_id != null && !isUuid(body.parent_message_id)) return fail("That thread no longer exists.");
  return {
    value: {
      text,
      idem_key: body.idem_key,
      ...(body.parent_message_id ? { parent_message_id: body.parent_message_id } : {}),
      ...(body.shared_request ? { shared_request: true } : {}),
      ...(atts.value.length ? { attachments: atts.value } : {}),
    },
    error: null,
  };
}

/** PATCH /messages/:mid {text} */
export function cleanMessageEdit(body) {
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return fail("A message can't be empty.");
  if (text.length > MAX_TEXT) return fail(`Keep a message under ${MAX_TEXT.toLocaleString("en-US")} characters.`);
  return { value: { text }, error: null };
}

/** GET /messages?before_seq&after_seq&parent&limit → the Studio query string. */
export function cleanMessageQuery(searchParams) {
  const q = new URLSearchParams();
  const before = searchParams.get("before_seq");
  const after = searchParams.get("after_seq");
  const parent = searchParams.get("parent");
  const limit = searchParams.get("limit");
  if (before !== null) {
    if (!/^\d{1,12}$/.test(before)) return { error: "Not a valid position." };
    q.set("before_seq", before);
  }
  if (after !== null) {
    if (!/^\d{1,12}$/.test(after)) return { error: "Not a valid position." };
    q.set("after_seq", after);
  }
  if (parent !== null) {
    if (!isUuid(parent)) return { error: "That thread no longer exists." };
    q.set("parent", parent);
  }
  const n = limit === null ? MESSAGES_PAGE : Number.parseInt(limit, 10);
  q.set("limit", String(Number.isFinite(n) ? Math.min(MESSAGES_PAGE, Math.max(1, n)) : MESSAGES_PAGE));
  return { qs: q.toString() };
}

/** POST /tasks {title, body?, assignee?} and PATCH /tasks/:tid {title?, body?, status?, assignee?, position?} */
export function cleanBoardTask(body, { partial = false } = {}) {
  if (!body || typeof body !== "object") return fail("Give the task a title.");
  const out = {};
  if (body.title !== undefined || !partial) {
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) return fail("Give the task a title.");
    if (title.length > MAX_TASK_TITLE) return fail(`Keep the title under ${MAX_TASK_TITLE} characters.`);
    out.title = title;
  }
  if (body.body !== undefined) {
    if (typeof body.body !== "string" || body.body.length > MAX_TASK_BODY) return fail(`Keep the details under ${MAX_TASK_BODY} characters.`);
    out.body = body.body;
  }
  if (body.status !== undefined) {
    if (!TASK_STATUSES.includes(body.status)) return fail("Pick a status from the list.");
    out.status = body.status;
  }
  if (body.assignee !== undefined) {
    // {assistant_id} | {octo:true} | null (unassigned)
    const a = body.assignee;
    if (a === null) out.assignee = null;
    else if (a && a.octo === true) out.assignee = { octo: true };
    else if (a && isUuid(a.assistant_id)) out.assignee = { assistant_id: a.assistant_id };
    else return fail("Pick someone from the room.");
  }
  if (body.position !== undefined) {
    if (!Number.isInteger(body.position) || body.position < 0 || body.position > 100_000) return fail("That position isn't valid.");
    out.position = body.position;
  }
  if (partial && !Object.keys(out).length) return fail("Nothing to change.");
  return { value: out, error: null };
}
