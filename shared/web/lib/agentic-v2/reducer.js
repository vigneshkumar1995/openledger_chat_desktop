import { guardText } from "./display-guard";
import { reduceSandbox, taskView } from "./sandbox";
import { isHardRefusal } from "./lane";
/**
 * Harness events → run state. Pure, no React, no I/O.
 * ------------------------------------------------------------------
 * One RunState per harness run. A thread turn may span several runs: an
 * approval's continuation is a NEW run (P0-4 staged actions), so the UI
 * shows a turn as the concatenation of its runs (see `turnView`).
 *
 * Replay safety: an event whose seq is not above `lastSeq` is dropped, so
 * a reconnect that overlaps what was already applied adds nothing (no
 * duplicate text). Unknown types never reach here (parseEvent drops them)
 * but are ignored anyway.
 *
 * Narration vs answer: the harness tags the final answer
 * `TEXT_MESSAGE_START.phase:"final"` when it knows, and RUN_FINISHED names
 * the answer's `message_id`. Until then the newest text message is shown
 * as the answer-in-progress; once the run ends, every other text message
 * becomes narration in the step timeline.
 */

export const RUN_STATUS = Object.freeze({
  idle: "idle",
  running: "running",
  finished: "finished",
  cancelled: "cancelled",
  error: "error",
});

export function initialRunState(runId = null, extra = {}) {
  return {
    run_id: runId,
    status: RUN_STATUS.running,
    lastSeq: 0,
    thread_id: null,
    lane: null,
    engine: null,
    persist: null,
    driver: null,
    progress: null, // last STEP_PROGRESS / TOOL_CALL_PROGRESS label without a tool
    steps: [], // {step, driver, status:"running"|"done"}
    messages: {}, // id -> {id, phase, text, done, step, parent_id}
    messageOrder: [],
    tools: {}, // id -> {id, tool, label, preview, status, summary, progress, parent_id, card_id, step}
    toolOrder: [],
    timeline: [], // ordered refs: {kind:"tool"|"text"|"subagent"|"progress", id}
    cards: {}, // id -> {card, tool_call_id, seq}
    cardOrder: [],
    approvals: {}, // id -> {approval_id, kind, title, payload, cost_usd, expires_at, status, decision}
    approvalOrder: [],
    plan: null, // {plan_id, steps:[{id, kind, title, depends_on, status, note}]}
    subagents: {}, // id -> {subagent_id, role, title, status}
    notices: {}, // id -> {id, label} (STEP_PROGRESS kind:"fallback", F28)
    stopReason: null, // RUN_FINISHED.stop_reason ("budget" = F29)
    refused: false,
    refusedReason: null, // RUN_FINISHED.refused_reason ("policy" / "child_safety" = hard block, lane.js HARD_REFUSAL_REASONS)
    remaining: [], // RUN_FINISHED.remaining when stopped on budget
    usage: null,
    sandbox: null, // R3 code task (sandbox.js): steps, code, output, files, time and cost
    finalMessageId: null,
    answer: null,
    sources: [],
    error: null, // {code, message, retryable}
    cancelReason: null,
    startedAt: null,
    endedAt: null,
    ...extra,
  };
}

const TERMINAL = new Set(["RUN_FINISHED", "RUN_CANCELLED", "RUN_ERROR"]);

/**
 * `map[id]` only when it is the map's own entry. Ids come off the wire: a
 * plain `map[id]` read "constructor" or "__proto__" as already present (the
 * prototype's), so that message, tool call or card never showed.
 */
const own = (map, id) => (Object.prototype.hasOwnProperty.call(map, id) ? map[id] : undefined);

/** A list of sources, whatever shape the event carried (only objects are kept). */
const sourceList = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);

function addCard(state, card, toolCallId, seq) {
  if (!card || !card.id) return state;
  const exists = Boolean(own(state.cards, card.id));
  return {
    ...state,
    cards: { ...state.cards, [card.id]: { card, tool_call_id: toolCallId || null, seq } },
    cardOrder: exists ? state.cardOrder : [...state.cardOrder, card.id],
  };
}

function patchTool(state, id, patch) {
  const prev = own(state.tools, id);
  if (!prev) return state;
  return { ...state, tools: { ...state.tools, [id]: { ...prev, ...patch } } };
}

function currentStep(state) {
  const last = state.steps[state.steps.length - 1];
  return last ? last.step : null;
}

/**
 * Apply one parsed event.
 * @param {ReturnType<typeof initialRunState>} state
 * @param {object} event a parseEvent() result
 */
export function reduceRun(state, event) {
  if (!event || typeof event !== "object") return state;
  if (typeof event.seq === "number" && event.seq <= state.lastSeq) return state; // replayed
  if (state.run_id && event.run_id && event.run_id !== state.run_id) return state; // another run's line

  let s = { ...state, lastSeq: event.seq ?? state.lastSeq, run_id: state.run_id || event.run_id };
  if (!s.startedAt && event.ts) s.startedAt = event.ts;

  switch (event.type) {
    case "RUN_STARTED":
      s.thread_id = event.thread_id ?? s.thread_id;
      s.lane = event.lane;
      s.engine = event.engine;
      s.persist = event.persist;
      s.status = RUN_STATUS.running;
      break;

    case "STEP_STARTED":
      s.driver = event.driver ?? s.driver;
      s.steps = [...s.steps.filter((x) => x.step !== event.step), { step: event.step, driver: event.driver ?? null, status: "running" }];
      break;

    case "STEP_FINISHED":
      s.steps = s.steps.map((x) => (x.step === event.step ? { ...x, status: "done" } : x));
      break;

    case "STEP_PROGRESS":
      if (event.kind === "fallback") {
        // F28: a user-safe "fell back" line ("Web search is busy, reading pages
        // directly"), kept in the timeline where it happened.
        const id = `fallback_${s.run_id || ""}_${event.seq}`;
        s.notices = { ...s.notices, [id]: { id, label: event.label } };
        s.timeline = [...s.timeline, { kind: "notice", id }];
      } else {
        s.progress = event.label;
      }
      break;

    case "TEXT_MESSAGE_START": {
      const id = event.message_id;
      const prev = own(s.messages, id);
      if (!prev) {
        s.messageOrder = [...s.messageOrder, id];
        s.timeline = [...s.timeline, { kind: "text", id }];
      }
      s.messages = {
        ...s.messages,
        [id]: { id, phase: event.phase, text: prev?.text || "", done: false, step: currentStep(s), parent_id: event.parent_id ?? null },
      };
      if (event.phase === "final") s.finalMessageId = id;
      break;
    }

    case "TEXT_MESSAGE_CONTENT": {
      const id = event.message_id;
      const prev = own(s.messages, id);
      if (!prev) {
        // A delta for a message we never saw start: open it implicitly.
        s.messageOrder = [...s.messageOrder, id];
        s.timeline = [...s.timeline, { kind: "text", id }];
      }
      s.messages = {
        ...s.messages,
        [id]: { ...(prev || { id, phase: "step", done: false, step: currentStep(s), parent_id: event.parent_id ?? null }), text: (prev?.text || "") + event.delta },
      };
      break;
    }

    case "TEXT_MESSAGE_END":
      if (own(s.messages, event.message_id)) {
        s.messages = { ...s.messages, [event.message_id]: { ...s.messages[event.message_id], done: true } };
      }
      break;

    case "TEXT_MESSAGE_RESET":
      if (own(s.messages, event.message_id)) {
        s.messages = { ...s.messages, [event.message_id]: { ...s.messages[event.message_id], text: "" } };
      }
      break;

    case "TOOL_CALL_START": {
      const id = event.tool_call_id;
      if (!own(s.tools, id)) {
        s.toolOrder = [...s.toolOrder, id];
        s.timeline = [...s.timeline, { kind: "tool", id }];
      }
      s.tools = {
        ...s.tools,
        [id]: {
          id,
          tool: event.tool,
          label: event.label,
          preview: event.preview || "",
          status: "running",
          summary: "",
          progress: null,
          parent_id: event.parent_id ?? null,
          card_id: null,
          step: currentStep(s),
        },
      };
      break;
    }

    case "TOOL_CALL_PROGRESS":
      if (event.tool_call_id && own(s.tools, event.tool_call_id)) s = patchTool(s, event.tool_call_id, { progress: event.label });
      else s.progress = event.label;
      break;

    case "TOOL_CALL_END": {
      const id = event.tool_call_id;
      if (!own(s.tools, id)) {
        s.toolOrder = [...s.toolOrder, id];
        s.timeline = [...s.timeline, { kind: "tool", id }];
        s.tools = { ...s.tools, [id]: { id, tool: event.tool, label: event.tool, preview: "", parent_id: event.parent_id ?? null, step: currentStep(s) } };
      }
      s = patchTool(s, id, {
        status: event.status,
        summary: event.summary || "",
        progress: null,
        card_id: event.card?.id || null,
        // F20: the web sources this call found (harness adds them for search tools),
        // else the ones on its sources card.
        sources: sourceList(event.sources).length ? sourceList(event.sources) : event.card?.kind === "sources" ? sourceList(event.card.data?.sources) : [],
      });
      if (event.card) s = addCard(s, event.card, id, event.seq);
      break;
    }

    case "CARD":
      s = addCard(s, event.card, null, event.seq);
      break;

    case "APPROVAL_REQUIRED": {
      const id = event.approval_id;
      if (!own(s.approvals, id)) s.approvalOrder = [...s.approvalOrder, id];
      s.approvals = {
        ...s.approvals,
        [id]: {
          approval_id: id,
          kind: event.kind,
          title: event.title,
          payload: event.payload || {},
          cost_usd: event.cost_usd ?? null,
          expires_at: event.expires_at ?? null,
          status: "pending",
          decision: null,
          seq: event.seq,
        },
      };
      break;
    }

    case "APPROVAL_RESOLVED": {
      const prev = own(s.approvals, event.approval_id);
      const entry = { ...(prev || { approval_id: event.approval_id, kind: "tool", title: "", payload: {} }), status: "resolved", decision: event.decision };
      if (!prev) s.approvalOrder = [...s.approvalOrder, event.approval_id];
      s.approvals = { ...s.approvals, [event.approval_id]: entry };
      break;
    }

    case "PLAN":
      s.plan = {
        plan_id: event.plan_id,
        steps: (Array.isArray(event.steps) ? event.steps : []).filter((st) => st && typeof st === "object").map((st) => ({ ...st, status: "pending", note: null })),
      };
      break;

    case "PLAN_STEP_UPDATE":
      if (s.plan && s.plan.plan_id === event.plan_id) {
        s.plan = {
          ...s.plan,
          steps: s.plan.steps.map((st) => (st.id === event.step_id ? { ...st, status: event.status, note: event.note ?? st.note } : st)),
        };
      }
      break;

    case "SUBAGENT_STARTED":
      if (!own(s.subagents, event.subagent_id)) s.timeline = [...s.timeline, { kind: "subagent", id: event.subagent_id }];
      s.subagents = { ...s.subagents, [event.subagent_id]: { subagent_id: event.subagent_id, role: event.role, title: event.title, status: "running" } };
      break;

    case "SUBAGENT_FINISHED":
      s.subagents = {
        ...s.subagents,
        [event.subagent_id]: { ...(own(s.subagents, event.subagent_id) || { subagent_id: event.subagent_id, role: event.role, title: event.title }), status: "done" },
      };
      break;

    case "USAGE":
      s.usage = {
        steps: event.steps,
        tool_calls: event.tool_calls,
        seconds: event.seconds,
        driver: event.driver ?? null,
        images: event.images,
        videos: event.videos,
        cost_usd: event.cost_usd ?? null,
      };
      break;

    case "HEARTBEAT":
      break;

    case "SANDBOX_STARTED":
    case "SANDBOX_EXEC":
    case "SANDBOX_OUTPUT":
    case "SANDBOX_FILE":
    case "SANDBOX_USAGE":
    case "SANDBOX_STOPPED":
    case "TASK_PROGRESS":
      s.sandbox = reduceSandbox(s.sandbox, event);
      break;

    case "RUN_FINISHED":
      s.status = RUN_STATUS.finished;
      s.answer = typeof event.answer === "string" ? event.answer : null;
      s.sources = sourceList(event.sources);
      s.stopReason = typeof event.stop_reason === "string" ? event.stop_reason : null;
      s.refusedReason = typeof event.refused_reason === "string" && event.refused_reason ? event.refused_reason.slice(0, 40) : null;
      s.refused = event.refused === true || isHardRefusal(s.refusedReason);
      s.remaining = Array.isArray(event.remaining) ? event.remaining.filter((x) => typeof x === "string" && x.trim()).slice(0, 12) : [];
      if (event.message_id) s.finalMessageId = event.message_id;
      break;

    case "RUN_CANCELLED":
      s.status = RUN_STATUS.cancelled;
      s.cancelReason = event.reason;
      break;

    case "RUN_ERROR":
      s.status = RUN_STATUS.error;
      s.error = { code: event.code, message: event.message, retryable: Boolean(event.retryable) };
      break;

    default:
      return state; // unknown: no seq bump either, nothing changed visibly
  }

  if (TERMINAL.has(event.type)) {
    s.endedAt = event.ts || null;
    s.progress = null;
    // Anything still marked running can't progress any more.
    s.steps = s.steps.map((x) => (x.status === "running" ? { ...x, status: "done" } : x));
    const stuck = Object.values(s.tools).filter((t) => t.status === "running");
    if (stuck.length) {
      const tools = { ...s.tools };
      for (const t of stuck) tools[t.id] = { ...t, status: event.type === "RUN_FINISHED" ? "done" : "stopped" };
      s.tools = tools;
    }
  }
  return s;
}

/** Fold many events (e.g. a fixture or a resumed backlog). */
export function reduceEvents(events, state = initialRunState()) {
  return events.reduce(reduceRun, state);
}

export const isRunActive = (run) => Boolean(run) && run.status === RUN_STATUS.running;

/** The id of the message that is (or will become) the run's answer. */
export function answerMessageId(run) {
  if (!run) return null;
  if (run.finalMessageId && run.messages[run.finalMessageId]) return run.finalMessageId;
  // While running (or if the harness never tagged one), the newest message.
  for (let i = run.messageOrder.length - 1; i >= 0; i -= 1) {
    const m = run.messages[run.messageOrder[i]];
    if (m && !m.parent_id && (m.text || !m.done)) return m.id;
  }
  return null;
}

/** The answer text for display: the answer message, else RUN_FINISHED.answer. */
export function answerText(run) {
  if (!run) return "";
  const id = answerMessageId(run);
  const streamed = id ? run.messages[id]?.text || "" : "";
  if (run.status === RUN_STATUS.finished && run.answer && run.answer.trim() && !streamed.trim()) return stripInternalNotes(run.answer);
  return stripInternalNotes(streamed);
}

/**
 * Safety net: the harness's reference notes ("[images in this turn: @img1 =
 * <uuid>]", "[document: <uuid> v2 …]", "[attached to this message: …]") are
 * for the model. If a model copies one into its answer, it is never shown.
 */
// Bounded: a note is one short line. An unbounded `[^\]\n]*` rescanned the
// rest of the line from every "[document" in it (quadratic on model output).
const INTERNAL_NOTE = /\[(?:images in this turn|attached to this message|earlier images in this chat|document|slides|spreadsheet|itinerary|meal plan)\b[^\]\n]{0,2000}\]/gi;

/**
 * Spaces and tabs at the end of every line (the last one too) removed, in one linear pass.
 * (`/[ \t]+\n/g` retried every space of a long run that wasn't followed
 * by a newline: seconds of CPU on a model's 50 000 spaces.)
 */
export function trimLineEnds(text) {
  const s = String(text ?? "");
  if (!s.includes(" ") && !s.includes("\t")) return s;
  let out = "";
  let from = 0;
  for (;;) {
    const nl = s.indexOf("\n", from);
    const end = nl === -1 ? s.length : nl;
    let cut = end;
    while (cut > from && (s.charCodeAt(cut - 1) === 32 || s.charCodeAt(cut - 1) === 9)) cut -= 1;
    out += s.slice(from, cut);
    if (nl === -1) return out;
    out += "\n";
    from = nl + 1;
  }
}

/**
 * A model's reasoning written inline (<think>…</think> or <thinking>…) is
 * never shown: closed blocks are removed, an unclosed one hides everything
 * after it (still thinking), and a lone closing tag hides what came before.
 * One left-to-right pass with indexOf, so it stays linear on any input.
 */
export function stripThinking(text) {
  const s = String(text ?? "");
  if (!s.includes("<")) return s;
  const low = s.toLowerCase();
  if (!low.includes("<think") && !low.includes("</think")) return s;
  const openAt = (from) => {
    let i = low.indexOf("<think", from);
    while (i !== -1) {
      const rest = low.startsWith("ing", i + 6) ? i + 9 : i + 6;
      if (low[rest] === ">") return { at: i, end: rest + 1 };
      i = low.indexOf("<think", i + 1);
    }
    return null;
  };
  const closeAt = (from) => {
    let i = low.indexOf("</think", from);
    while (i !== -1) {
      const rest = low.startsWith("ing", i + 7) ? i + 10 : i + 7;
      if (low[rest] === ">") return { at: i, end: rest + 1 };
      i = low.indexOf("</think", i + 1);
    }
    return null;
  };
  let from = 0;
  const firstOpen = openAt(0);
  const firstClose = closeAt(0);
  // Reasoning with no opening tag: everything up to the first closing tag.
  if (firstClose && (!firstOpen || firstClose.at < firstOpen.at)) from = firstClose.end;
  let out = "";
  for (;;) {
    const open = openAt(from);
    if (!open) return (out + s.slice(from)).replace(/^\s+/, "");
    out += s.slice(from, open.at);
    const close = closeAt(open.end);
    if (!close) return out.replace(/^\s+/, "");
    from = close.end;
  }
}

export function stripInternalNotes(text) {
  if (!text) return "";
  text = stripThinking(text);
  if (!text) return "";
  // Display guard: internal tool names → plain words, credentials → "[hidden]".
  if (!text.includes("[")) return guardText(text);
  return guardText(trimLineEnds(text.replace(INTERNAL_NOTE, "")).replace(/\n{3,}/g, "\n\n").trimEnd());
}

/**
 * The step timeline: tool calls, sub-agents and narration (text messages
 * that are not the answer), in arrival order.
 */
export function timelineItems(run) {
  if (!run) return [];
  const answerId = answerMessageId(run);
  const items = [];
  for (const ref of run.timeline) {
    if (ref.kind === "tool") {
      const t = run.tools[ref.id];
      if (t) items.push({ kind: "tool", ...t });
    } else if (ref.kind === "notice") {
      const n = run.notices?.[ref.id];
      if (n) items.push({ kind: "notice", ...n });
    } else if (ref.kind === "subagent") {
      const a = run.subagents[ref.id];
      if (a) items.push({ kind: "subagent", ...a });
    } else if (ref.kind === "text") {
      const m = run.messages[ref.id];
      if (m && m.id !== answerId && m.text.trim()) items.push({ kind: "narration", ...m });
    }
  }
  return items;
}

/** An approval card for a video (its data is the APPROVAL_REQUIRED event). */
const isVideoApproval = (c) => c?.kind === "approval" && c.data?.kind === "video";

/** A media approval (music, podcast…) whose proposals have their own cards. */
const isMediaApproval = (c) => c?.kind === "approval" && c.data?.kind === "media";
const isQuotedMediaCard = (c) => c?.kind === "media_job" && c.data?.status === "quoted";

/**
 * A video approval is the video_proposal card's own Generate button: when
 * the same turn has a video_proposal card, the generic "Confirm video"
 * approval card is dropped. Used for live runs and for saved chats alike.
 */
export function withoutDuplicateVideoApprovals(cards) {
  let list = Array.isArray(cards) ? cards : [];
  if (list.some((c) => c?.kind === "video_proposal") && list.some(isVideoApproval)) list = list.filter((c) => !isVideoApproval(c));
  // The same for media: each quoted media_job card has its own Start button.
  if (list.some(isQuotedMediaCard) && list.some(isMediaApproval)) list = list.filter((c) => !isMediaApproval(c));
  return list;
}

/** Cards in arrival order, with approvals merged in as approval cards. */
export function runCards(run) {
  if (!run) return [];
  // Every card carries its run: the video card needs it to start the job and
  // to save its state (skipped / started) on the right Studio message.
  // A memory card also carries its run's lane: a note proposed by an Unfiltered run is saved as uncensored.
  const cards = run.cardOrder.map((id) => {
    const card = run.cards[id].card;
    const lane = card?.kind === "memory" && (run.lane === "uncensored" || run.lane === "standard") ? { lane: run.lane } : {};
    return { ...card, run_id: run.run_id, tool_call_id: run.cards[id].tool_call_id, seq: run.cards[id].seq, ...lane };
  });
  for (const id of run.approvalOrder) {
    const a = run.approvals[id];
    cards.push({ kind: "approval", id, data: a, run_id: run.run_id, seq: a.seq ?? Infinity });
  }
  const out = withoutDuplicateVideoApprovals(cards);
  if (run.plan) out.unshift({ kind: "plan", id: run.plan.plan_id, data: run.plan, seq: 0 });
  if (run.error) out.push({ kind: "error", id: `err_${run.run_id}`, data: { ...run.error, run_id: run.run_id } });
  return out.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

/** Web sources dedupe by URL; file sources (§3.3, no URL) by file + location. */
export function sourceKey(src) {
  if (src?.url) return src.url;
  if (src?.kind === "file") return `file:${src.file_id}:${JSON.stringify(src.loc || {})}`;
  return JSON.stringify(src);
}

/**
 * A run that ended by staging a tool approval says only the harness's
 * "needs your approval… approve or cancel it on the card" line. Once a
 * continuation has answered, that line is history, not part of the answer.
 */
function stagedApproval(run) {
  return run.approvalOrder.some((id) => run.approvals[id].kind === "tool" && run.approvals[id].status === "pending");
}

/** Merge a turn's runs (original + approval continuations) into one view. */
export function turnView(runs) {
  const list = (runs || []).filter(Boolean);
  const last = list[list.length - 1] || null;
  const texts = list.map((r) => answerText(r));
  const text = texts
    .filter((t, i) => t.trim() && !(stagedApproval(list[i]) && texts.slice(i + 1).some((later) => later.trim())))
    .join("\n\n");
  // The latest run's sources come first: its answer's "[n]" is the n-th of its own list.
  const sources = [];
  const seen = new Set();
  for (const r of [...list].reverse()) {
    for (const src of r.sources || []) {
      const key = sourceKey(src);
      if (!seen.has(key)) {
        seen.add(key);
        sources.push(src);
      }
    }
  }
  // A resolved approval in a continuation run marks the original's card decided.
  const resolved = {};
  for (const r of list) for (const id of r.approvalOrder) if (r.approvals[id].status === "resolved") resolved[id] = r.approvals[id].decision;
  const cards = list.flatMap((r) =>
    runCards(r).map((c) => (c.kind === "approval" && resolved[c.id] ? { ...c, data: { ...c.data, status: "resolved", decision: resolved[c.id] } } : c)),
  );
  // One card per approval id (the continuation's APPROVAL_RESOLVED re-creates it).
  const dedup = [];
  const ids = new Set();
  for (const c of cards) {
    const key = `${c.kind}:${c.id}`;
    if (ids.has(key)) continue;
    ids.add(key);
    dedup.push(c);
  }
  // A continuation resumes the SAME tool call (same tool_call_id): one row,
  // in its first position, with the latest run's status.
  const timeline = [];
  const at = new Map();
  for (const item of list.flatMap(timelineItems)) {
    const key = `${item.kind}:${item.id || item.subagent_id}`;
    if (at.has(key)) timeline[at.get(key)] = { ...timeline[at.get(key)], ...item };
    else {
      at.set(key, timeline.length);
      timeline.push(item);
    }
  }
  return {
    status: last ? last.status : RUN_STATUS.idle,
    running: list.some(isRunActive),
    text,
    timeline,
    cards: dedup,
    sources,
    usage: last?.usage || null,
    // R3: the code task panel (null when no run in the turn used a sandbox).
    task: taskView(list),
    error: last?.error || null,
    cancelled: last?.status === RUN_STATUS.cancelled,
    // F29: the last run stopped on its step/time budget, with what's left.
    stopReason: last?.status === RUN_STATUS.finished ? last.stopReason || null : null,
    remaining: last?.status === RUN_STATUS.finished && last.stopReason === "budget" ? last.remaining || [] : [],
    refused: last?.status === RUN_STATUS.finished && last.refused === true,
    refusedReason: last?.status === RUN_STATUS.finished && last.refused === true ? last.refusedReason || null : null,
    lastRunId: last?.run_id || null,
    progress: last?.progress || null,
    steps: list.flatMap((r) => r.steps),
    lane: list[0]?.lane || null,
    engine: list[0]?.engine || null,
    startedAt: list[0]?.startedAt || null,
    endedAt: last?.endedAt || null,
  };
}
