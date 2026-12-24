/**
 * Agentic Chat event protocol v2.1 — zod mirror of the harness contract.
 * ------------------------------------------------------------------
 * Source of truth: openledger_studio_api_node/agentic-chat/protocol.py
 * (exported as protocol.schema.json, copied next to the fixtures by
 * scripts/sync-protocol-fixtures.mjs). Every NDJSON line is one event:
 *
 *   {"v":1,"run_id":"…","seq":7,"ts":"…","type":"TOOL_CALL_END","parent_id":null, …payload}
 *
 * Payload fields sit beside the envelope, not under a key.
 *
 * Compatibility rules (same as the harness):
 * - Unknown event TYPES are tolerated: `parseEvent` returns null and the
 *   caller skips the line. A newer harness may add events.
 * - Unknown FIELDS are kept (loose objects), so a newer harness's extra
 *   optional fields reach the reducer untouched.
 * - A bad ENVELOPE (wrong v, missing run_id/seq/type, seq < 1) or a known
 *   type with a bad payload throws ProtocolError: that line is not safe
 *   to apply, and silently guessing would corrupt the seq cursor.
 *
 * Client + server safe (no secrets, no Node APIs).
 */

import { z } from "zod";

export const PROTOCOL_VERSION = 1;

export class ProtocolError extends Error {
  constructor(message, { cause, line } = {}) {
    super(message);
    this.name = "ProtocolError";
    if (cause) this.cause = cause;
    if (line !== undefined) this.line = line;
  }
}

const optStr = z.string().nullish();
const Lane = z.enum(["standard", "uncensored"]);

export const Envelope = z.looseObject({
  v: z.literal(PROTOCOL_VERSION),
  run_id: z.string().min(1).max(64),
  seq: z.int().min(1),
  ts: z.string(),
  type: z.string().min(1).max(64),
  parent_id: optStr,
});

export const CARD_KINDS = [
  "sources",
  "image",
  "video_proposal",
  "approval",
  "plan",
  "error",
  "panel",
  // Phase 4 (plan §3.3): creation outputs
  "document",
  "slides",
  "quiz",
  "itinerary",
  "meal_plan",
  "post",
  // Phase 3 (plan §3.1): "Saved to memory · Undo" / "Save this to memory?"
  "memory",
  // Phase 5 (plan §3.4): a reminder/task card and the list of them
  "schedule",
  "schedule_list",
  // R1 Media Studio (plan §3.6): an audio file, and an async media job (own-confirm price + progress)
  "audio",
  "media_job",
  // R2 Office Suite (plan §3.3): a spreadsheet the agent made, and an
  // interactive answer (show_panel: chart, table, stats, form, buttons)
  "sheet",
  // R3: a turn's saved code task (data.events); rebuilds the task panel after a reload, never shown as a card
  "sandbox",
  // reserved for later phases
  "file",
  "artifact",
  "table",
  "chart",
];

/**
 * Card `data` stays loose on the wire: one odd field in a card must not
 * make the whole line a ProtocolError (that would stop the run on screen).
 * The office cards check their data when they render instead:
 *   panel  lib/agentic-v2/panel.js panelComponents() keeps only the five
 *          known components that pass their schemas; anything else is dropped.
 *   sheet  SheetCardData below; the card shows what is there and nothing else.
 */
export const SheetCardData = z.looseObject({
  document_id: optStr,
  version: z.number().int().nullish(),
  title: optStr,
  sheets: z.array(z.union([z.string(), z.looseObject({ name: z.string() })])).nullish(),
  preview: z.looseObject({ sheet: optStr, rows: z.array(z.array(z.any())) }).nullish(),
  files: z.array(z.looseObject({ format: z.string(), url: optStr })).nullish(),
});
export const PanelCardData = z.looseObject({
  title: optStr,
  components: z.array(z.any()).default([]),
});
export const CARD_DATA_SCHEMAS = { sheet: SheetCardData, panel: PanelCardData };

export const Card = z.looseObject({
  kind: z.enum(CARD_KINDS),
  id: z.string(),
  data: z.record(z.string(), z.any()).default({}),
});

const StepStarted = z.looseObject({ step: z.int().min(1), driver: optStr });
const MessageId = z.looseObject({ message_id: z.string() });
const Subagent = z.looseObject({
  subagent_id: z.string(),
  role: z.enum(["research", "media"]),
  title: z.string(),
  status: z.enum(["done", "failed", "limit"]).nullish(),
});

/**
 * A web source ({url, title}) or a file the answer drew on ({kind: "file",
 * file_id, title, loc}), exactly as agentic-chat/protocol.py Source. A file
 * source has no url: requiring one rejected every answer that cited an
 * uploaded file, and the run never finished on screen ("Reconnecting…").
 */
export const Source = z
  .looseObject({
    url: optStr,
    title: optStr,
    kind: z.enum(["web", "file"]).optional().nullable(),
    file_id: optStr,
    loc: z.record(z.string(), z.unknown()).optional().nullable(),
  })
  .refine((s) => (s.kind === "file" ? Boolean(s.file_id) : Boolean(s.url)), {
    message: "a web source needs url; a file source needs file_id",
  });

export const ERROR_CODES = [
  "overloaded",
  "thread_busy",
  "user_busy",
  "no_access",
  "agent_unavailable",
  "timeout",
  "interrupted",
  "fatal",
  "internal",
  "driver_not_allowed",
  "run_exists",
  "not_available_on_mobile",
  "no_credits",
  "access_denied",
  "plan_limit",
];

export const TOOL_STATUSES = ["done", "failed", "refused", "limit", "awaiting_approval"];
export const PLAN_STEP_KINDS = ["research", "image", "video", "document", "slides", "spreadsheet", "photo_edit", "answer"];

/** Payload schema per known event type. */
export const EVENTS = {
  RUN_STARTED: z.looseObject({
    thread_id: optStr,
    lane: Lane,
    engine: z.enum(["react", "planner"]).default("react"),
    persist: z.boolean().default(true),
    continue_from: optStr,
  }),
  STEP_STARTED: StepStarted,
  STEP_FINISHED: StepStarted,
  STEP_PROGRESS: z.looseObject({ label: z.string(), kind: z.enum(["info", "fallback"]).nullish() }),
  TEXT_MESSAGE_START: z.looseObject({
    message_id: z.string(),
    role: z.literal("assistant").default("assistant"),
    phase: z.enum(["step", "final"]).default("step"),
  }),
  TEXT_MESSAGE_CONTENT: z.looseObject({ message_id: z.string(), delta: z.string() }),
  TEXT_MESSAGE_END: MessageId,
  TEXT_MESSAGE_RESET: MessageId,
  TOOL_CALL_START: z.looseObject({
    tool_call_id: z.string(),
    tool: z.string(),
    label: z.string(),
    preview: z.string().default(""),
  }),
  TOOL_CALL_PROGRESS: z.looseObject({ tool_call_id: optStr, label: z.string() }),
  TOOL_CALL_END: z.looseObject({
    tool_call_id: z.string(),
    tool: z.string(),
    status: z.enum(TOOL_STATUSES),
    summary: z.string().default(""),
    card: Card.nullish(),
  }),
  CARD: z.looseObject({ card: Card }),
  APPROVAL_REQUIRED: z.looseObject({
    approval_id: z.string(),
    // "media": R1 music, podcasts, long speech, a priced video finish. Its
    // proposals are confirmed on their own media_job cards.
    kind: z.enum(["tool", "plan", "video", "media"]),
    title: z.string(),
    payload: z.record(z.string(), z.any()).default({}),
    cost_usd: z.number().nullish(),
    expires_at: optStr,
  }),
  APPROVAL_RESOLVED: z.looseObject({
    approval_id: z.string(),
    decision: z.enum(["approved", "rejected", "expired"]),
  }),
  PLAN: z.looseObject({
    plan_id: z.string(),
    steps: z.array(
      z.looseObject({
        id: z.string(),
        kind: z.enum(PLAN_STEP_KINDS),
        title: z.string(),
        depends_on: z.array(z.string()).default([]),
      }),
    ),
  }),
  PLAN_STEP_UPDATE: z.looseObject({
    plan_id: z.string(),
    step_id: z.string(),
    status: z.enum(["pending", "running", "done", "failed", "skipped"]),
    note: optStr,
  }),
  SUBAGENT_STARTED: Subagent,
  SUBAGENT_FINISHED: Subagent,
  USAGE: z.looseObject({
    steps: z.int().min(0),
    tool_calls: z.int().min(0).default(0),
    seconds: z.number().min(0),
    driver: optStr,
    images: z.int().min(0).default(0),
    videos: z.int().min(0).default(0),
    cost_usd: z.number().nullish(),
  }),
  // R3 sandbox (contract X4): a code task's sandbox, what it ran, its output, files and steps.
  SANDBOX_STARTED: z.looseObject({ sandbox_id: z.string() }),
  SANDBOX_EXEC: z.looseObject({ lang: z.string().default("python"), code_preview: z.string().default("") }),
  SANDBOX_OUTPUT: z.looseObject({ stream: z.string().default("stdout"), text: z.string() }),
  SANDBOX_FILE: z.looseObject({ id: z.string(), kind: z.string().default("file"), name: z.string(), url: optStr }),
  SANDBOX_USAGE: z.looseObject({ wall_seconds: z.number().min(0), cost_usd: z.number().min(0) }),
  SANDBOX_STOPPED: z.looseObject({ reason: optStr, wall_seconds: z.number().min(0).default(0), cost_usd: z.number().nullish() }),
  TASK_PROGRESS: z.looseObject({ task_id: optStr, step: z.int().min(0), of: z.int().min(0).nullish(), label: z.string().default("") }),
  HEARTBEAT: z.looseObject({}),
  RUN_FINISHED: z.looseObject({
    message_id: optStr,
    answer: z.string(),
    sources: z.array(Source).default([]),
    refused: z.boolean().nullish(),
    remaining: z.array(z.string()).nullish(),
    stop_reason: z.enum(["done", "budget"]).nullish(),
  }),
  RUN_CANCELLED: z.looseObject({ reason: z.enum(["user", "superseded"]).default("user") }),
  RUN_ERROR: z.looseObject({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    retryable: z.boolean().default(false),
  }),
};

export const EVENT_TYPES = Object.freeze(Object.keys(EVENTS));
export const TERMINAL_TYPES = new Set(["RUN_FINISHED", "RUN_CANCELLED", "RUN_ERROR"]);
export const RETRYABLE_CODES = new Set([
  "overloaded",
  "thread_busy",
  "user_busy",
  "agent_unavailable",
  "timeout",
  "interrupted",
  "internal",
]);

const ENVELOPE_KEYS = ["v", "run_id", "seq", "ts", "type", "parent_id"];

function describe(error) {
  return error.issues
    .map((i) => `${i.path.length ? i.path.join(".") : "(root)"}: ${i.message}`)
    .join("; ");
}

const isStr = (v, min = 0, max = Infinity) => typeof v === "string" && v.length >= min && v.length <= max;

/**
 * The zod checks of Envelope + the TEXT_MESSAGE_CONTENT / HEARTBEAT payloads,
 * by hand. Neither payload has a default, and loose objects keep every key,
 * so a valid line parses to a plain copy of itself.
 * Exported for the test that pins it to the zod schemas.
 */
export function isFastValid(raw) {
  const { type } = raw;
  if (type !== "TEXT_MESSAGE_CONTENT" && type !== "HEARTBEAT") return false;
  if (raw.v !== PROTOCOL_VERSION || !isStr(raw.run_id, 1, 64) || !Number.isSafeInteger(raw.seq) || raw.seq < 1 || !isStr(raw.ts)) return false;
  if (raw.parent_id !== undefined && raw.parent_id !== null && typeof raw.parent_id !== "string") return false;
  if (type === "TEXT_MESSAGE_CONTENT") return typeof raw.message_id === "string" && typeof raw.delta === "string";
  return true;
}

/**
 * Parse one wire event (an NDJSON line or an already-decoded object).
 *
 * @param {string|object} input
 * @returns {object|null} the validated event (envelope + payload, defaults
 *   applied), or null for a well-formed envelope of an UNKNOWN type and for
 *   a blank line.
 * @throws {ProtocolError} invalid JSON, a bad envelope, or a known type
 *   with an invalid payload.
 */
export function parseEvent(input) {
  let raw = input;
  if (typeof input === "string") {
    const line = input.trim();
    if (!line) return null;
    try {
      raw = JSON.parse(line);
    } catch (cause) {
      throw new ProtocolError("not JSON", { cause, line });
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ProtocolError("event is not an object");
  }

  // Text deltas and heartbeats are nearly every line of a run: checked by
  // hand. Anything that fails the quick check goes through zod below, which
  // gives the same result (or the same error) it always did.
  if (isFastValid(raw)) return { ...raw };

  const envelope = Envelope.safeParse(raw);
  if (!envelope.success) throw new ProtocolError(`bad envelope: ${describe(envelope.error)}`);

  const schema = EVENTS[raw.type];
  if (!schema) return null; // forward compatible: ignore types we don't know

  const payloadIn = {};
  for (const [k, v] of Object.entries(raw)) if (!ENVELOPE_KEYS.includes(k)) payloadIn[k] = v;
  const payload = schema.safeParse(payloadIn);
  if (!payload.success) {
    throw new ProtocolError(`bad ${raw.type} payload: ${describe(payload.error)}`);
  }
  return { ...payload.data, ...envelope.data };
}

/** parseEvent without throwing: {ok:true, event|null} | {ok:false, error}. */
export function safeParseEvent(input) {
  try {
    return { ok: true, event: parseEvent(input) };
  } catch (error) {
    return { ok: false, error };
  }
}

/**
 * A whole run: every line valid, one run_id, seq strictly increasing from
 * 1 (unknown types still consume a seq), exactly one terminal event, last.
 * Mirrors protocol.validate_stream; used by tests and the replay server.
 *
 * @param {string|object[]} input NDJSON text or decoded objects
 * @returns {object[]} the known events, parsed
 */
export function parseStream(input) {
  const lines = typeof input === "string" ? input.split("\n").filter((l) => l.trim()) : input;
  if (!lines.length) throw new ProtocolError("empty stream");
  const out = [];
  let runId = null;
  let expected = 1;
  lines.forEach((line, index) => {
    const raw = typeof line === "string" ? JSON.parse(line) : line;
    const event = parseEvent(raw);
    if (runId === null) runId = raw.run_id;
    if (raw.run_id !== runId) throw new ProtocolError(`event ${index} has run_id ${raw.run_id}, expected ${runId}`);
    if (raw.seq !== expected) throw new ProtocolError(`event ${index} has seq ${raw.seq}, expected ${expected}`);
    expected += 1;
    if (TERMINAL_TYPES.has(raw.type) && index !== lines.length - 1) {
      throw new ProtocolError(`terminal ${raw.type} at ${index} is not the last event`);
    }
    if (event) out.push(event);
  });
  const last = lines[lines.length - 1];
  const lastType = typeof last === "string" ? JSON.parse(last).type : last.type;
  if (!TERMINAL_TYPES.has(lastType)) throw new ProtocolError("stream does not end with a terminal event");
  return out;
}

export const isTerminal = (event) => Boolean(event && TERMINAL_TYPES.has(event.type));
