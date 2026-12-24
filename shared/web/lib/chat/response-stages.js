/**
 * What a chat turn is doing, while it is doing it.
 * ------------------------------------------------------------------
 * One pure function over the parts a streaming message has accumulated
 * so far, answering "what should the loading line say right now" — plus
 * the trail of what it has already finished.
 *
 *     Routing your request  →  Thinking  →  Searching the web
 *       →  Reading 6 sources  →  Writing the answer  →  (the answer)
 *
 * ⚠️ EVERY STAGE BUT TWO IS DRIVEN BY A REAL EVENT. The two exceptions
 * are the routing dwell and the slow label, and both are marked below.
 * Nothing here invents an activity: "Searching the web" appears only
 * because a search tool call is on the message, and the source count is
 * the number of citations that have actually arrived. The council's
 * waiting state set this rule first — "honest labels, not a fake
 * progress bar" (components/council/council-turn.jsx) — and this is the
 * same rule applied to a single-model turn.
 *
 * ⚠️ NO REACT, NO CLOCK, NO STATE. Both callers — the header line and
 * the step trail — have to agree about one turn at one instant, and the
 * only way two components cannot drift is for them to compute nothing.
 * Elapsed time is passed IN; see useResponseStage.
 *
 * ⚠️ THE COPY LIVES HERE AND ONLY HERE, including the words the council
 * cards use, so the two surfaces cannot describe the same wait in
 * different language.
 */

/**
 * When a wait stops being normal. Shared with the council's member
 * cards, which have said this at eight seconds since they were built —
 * one threshold, so two modes never disagree about what "slow" means.
 */
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";

export const SLOW_AFTER_MS = 8000;

/**
 * ⚠️ A COSMETIC HOLD, AND THE ONLY DELIBERATE DELAY IN THIS FILE.
 *
 * "Routing your request" lasts exactly as long as the server's own prep
 * window, which on a warm path is under a tenth of a second — long
 * enough to paint and far too short to read, so the first word of every
 * answer was a flicker. Held to a readable minimum instead.
 *
 * It holds a LABEL, never data: text parts render the instant they
 * arrive, whatever this says, because the label is dropped the moment
 * there is an answer to show (see `thinking` in assistant-work-header).
 */
const ROUTING_MIN_MS = 350;

/** Every string either surface can show. */
/* The same strings in the reader's language, produced when a stage is
   computed (render time, in the browser). LABEL below stays the English
   for code that imports it directly. */
const SAY = {
  routing: () => tx("chat:stages.routing", "Routing your request"),
  thinking: () => tx("chat:stages.thinking", "Thinking"),
  slow: () => tx("chat:stages.slow", "Still thinking"),
  writing: () => tx("chat:stages.writing", "Writing the answer"),
  searching: () => tx("chat:stages.searching", "Searching the web"),
  searched: () => tx("chat:stages.searched", "Searched the web"),
  waiting: () => tx("chat:stages.waiting", "Waiting…"),
  reasoning: () => tx("chat:stages.reasoning", "Reasoning"),
  image: () => tx("chat:stages.image", "Creating your image…"),
  video: () => tx("chat:stages.video", "Creating your video…"),
};

/* Translatable descriptors for components that render LABEL entries:
   tm(t, LABEL_MSGS.waiting). */
export const LABEL_MSGS = {
  routing: msg("chat:stages.routing", "Routing your request"),
  thinking: msg("chat:stages.thinking", "Thinking"),
  slow: msg("chat:stages.slow", "Still thinking"),
  writing: msg("chat:stages.writing", "Writing the answer"),
  searching: msg("chat:stages.searching", "Searching the web"),
  searched: msg("chat:stages.searched", "Searched the web"),
  waiting: msg("chat:stages.waiting", "Waiting…"),
  reasoning: msg("chat:stages.reasoning", "Reasoning"),
  image: msg("chat:stages.image", "Creating your image…"),
  video: msg("chat:stages.video", "Creating your video…"),
};

export const LABEL = {
  routing: "Routing your request",
  thinking: "Thinking",
  /**
   * REPLACES the live label when a wait runs long, in Classic and in a
   * Council card alike. The card used to add a second line beneath its
   * label instead ("Taking longer than usual…"), which said the same
   * thing in different words in a narrower space.
   */
  slow: "Still thinking",
  writing: "Writing the answer",
  searching: "Searching the web",
  /** Past tense: the council card ADDS this line rather than replacing. */
  searched: "Searched the web",
  /** A council member that has not been dispatched yet. */
  waiting: "Waiting…",
  reasoning: "Reasoning",
  /**
   * A picture and a paragraph are not the same wait, so a model that
   * draws says so. Shared with the Classic header's WORKING_LABEL and
   * with a Council member whose model is an image or video one — those
   * stream nothing at all while they work, and "Thinking" over a
   * thirty-second render describes the wrong activity.
   */
  image: "Creating your image…",
  video: "Creating your video…",
};

/**
 * Tools worth naming. Anything else — every MCP tool — gets the generic
 * form, which is the same fallback work-trace.jsx uses for the finished
 * trace, so one tool reads the same live as it does afterwards.
 */
const TOOL_LABEL = {
  webSearch: SAY.searching,
  calculator: () => tx("chat:stages.tool.calculating", "Calculating"),
  getCurrentTime: () => tx("chat:stages.tool.checkingTime", "Checking the time"),
};

/** What a tool call says while it is still running. */
export function toolLabel(name) {
  return TOOL_LABEL[name] ? TOOL_LABEL[name]() : tx("chat:stages.tool.using", "Using {{name}}", { name });
}

/** "Reading 6 sources" — the citations that have landed so far. */
export function sourcesLabel(n) {
  return tx("chat:stages.reading", {
    count: n,
    defaultValue_one: "Reading {{count}} source",
    defaultValue_other: "Reading {{count}} sources",
  });
}

/**
 * What a FINISHED tool call says in the trail — past tense, and with the
 * argument when the argument is the interesting part.
 *
 * Deliberately parallel to `describe` in work-trace.jsx: the live trail
 * and the collapsible trace shown after the run are the same list, so a
 * step must not change its wording when the run ends.
 */
function describeDone(part, sources) {
  const name = part.toolName;
  const args = part.args || {};
  if (name === "webSearch") {
    const query = typeof args.query === "string" ? args.query.trim() : "";
    return {
      label: query ? tx("chat:stages.searchedFor", "Searched for \"{{query}}\"", { query }) : SAY.searched(),
      // Only the pages this turn actually cited, never a guess.
      detail: sources > 0 ? sourceCount(sources) : null,
    };
  }
  if (name === "calculator") {
    const expression = typeof args.expression === "string" ? args.expression.trim() : "";
    return {
      label: expression
        ? tx("chat:stages.calculatedExpr", "Calculated {{expression}}", { expression })
        : tx("chat:stages.calculated", "Calculated"),
      detail: null,
    };
  }
  if (name === "getCurrentTime") return { label: tx("chat:stages.checkedTime", "Checked the time"), detail: null };
  return { label: tx("chat:stages.used", "Used {{name}}", { name }), detail: null };
}

/**
 * One pass over the parts.
 *
 * ⚠️ TWO PART TYPES ARE NOT THE STRING YOU WOULD GUESS, and both have
 * already cost this codebase a bug.
 *
 *   - A citation is `{ type: "source", sourceType: "url" }`. The wire
 *     frame is `source-url`; assistant-ui splits it before it reaches
 *     the message, so matching on "source-url" never fires. Same
 *     normalisation that once put two media progress cards on screen
 *     (see MEDIA_PROGRESS_PART).
 *   - A tool call is `{ type: "tool-call" }` from the first moment its
 *     ARGUMENTS begin streaming, long before it has run. `result` is
 *     what separates the two: undefined while executing, set once the
 *     output (or the error) lands. That is the whole basis for showing
 *     "Searching the web" while the search is actually happening.
 */
function read(parts) {
  let liveTool = null;
  let doneTools = null;
  let sources = 0;
  let reasoning = false;
  for (const part of parts || []) {
    if (!part) continue;
    if (part.type === "source") {
      if (part.sourceType === "url") sources += 1;
      continue;
    }
    if (part.type === "reasoning") {
      if (part.text?.trim()) reasoning = true;
      continue;
    }
    if (part.type !== "tool-call") continue;
    if (part.result === undefined) {
      // LATEST wins: a second search supersedes the first as the thing
      // happening now.
      liveTool = part;
    } else {
      (doneTools ||= []).push(part);
    }
  }
  return { liveTool, doneTools, sources, reasoning };
}

/**
 * The live stage for a running turn.
 *
 * ⚠️ READ FRESH FROM THE LATEST EVIDENCE, NOT A HIGH-WATER MARK. A model
 * that searches, reads, then searches again really has gone back to
 * searching, and a ladder that could only climb would have lied about
 * the second one. The only thing that cannot reverse is the arrival of
 * server metadata, which never un-arrives.
 *
 * @param {object} input
 * @param {boolean} input.hasModelMetadata server metadata has landed —
 *   the ONLY signal for the prep window, because `start` and
 *   `message-metadata` are written after the route's awaits
 *   (getCatalog, memories, resolveAgent, loadMcpTools,
 *   convertToModelMessages), so their absence IS "still getting ready".
 * @param {Array} input.parts `message.content` as it stands
 * @param {number} input.elapsedMs since this run began, 0 when unknown
 * @returns {{id: string, label: string, done: {id: string, label: string,
 *   detail: string|null}[], trail: boolean}}
 */
export function responseStage({ hasModelMetadata, parts, elapsedMs = 0 }) {
  const { liveTool, doneTools, sources, reasoning } = read(parts);

  /**
   * What has already finished, in the order it happened. Routing is a
   * step like any other once it is behind us — without it a one-tool
   * turn shows a trail of exactly one row, which reads as a list that
   * failed to load rather than as progress.
   */
  const done = [];
  if (hasModelMetadata) done.push({ id: "routing", label: SAY.routing(), detail: null });
  for (const part of doneTools || []) {
    done.push({ id: part.toolCallId || part.toolName, ...describeDone(part, sources) });
  }

  /**
   * The trail earns its space only when the turn did something beyond
   * waiting. Most turns call no tool at all, and a rail drawn under
   * every single answer would push the text down to say nothing the
   * header line had not already said.
   */
  const trail = Boolean(liveTool || doneTools || sources > 0);

  const stage = (() => {
    // A search whose citations are already arriving has moved on from
    // asking to reading, and the count is real.
    if (liveTool?.toolName === "webSearch" && sources > 0) {
      return { id: "sources", label: sourcesLabel(sources) };
    }
    if (liveTool) return { id: `tool:${liveTool.toolName}`, label: toolLabel(liveTool.toolName) };
    // A tool has returned and there is still no text: the model is
    // composing from what it got back.
    if (doneTools) return { id: "writing", label: SAY.writing() };
    // Citations with no tool call of our own — the gateway ran the
    // search itself and reported what it read (handover-doc/citations-contract.md).
    if (sources > 0) return { id: "sources", label: sourcesLabel(sources) };
    if (reasoning) return { id: "reasoning", label: SAY.reasoning() };
    // ⚠️ Time-driven, and the only other one that is.
    if (elapsedMs >= SLOW_AFTER_MS) return { id: "slow", label: SAY.slow() };
    return { id: "thinking", label: SAY.thinking() };
  })();

  /**
   * Routing last, so a real event always outranks the dwell. Before
   * metadata there is nothing else it could be; after it, the hold
   * applies only while nothing at all has happened yet.
   */
  if (!hasModelMetadata || (stage.id === "thinking" && elapsedMs < ROUTING_MIN_MS)) {
    return { id: "routing", label: SAY.routing(), done: [], trail };
  }

  return { ...stage, done, trail };
}

/* ------------------------------------------------------------------
 * The other two modes.
 *
 * ⚠️ SIBLINGS, NOT A GENERALISATION OF responseStage. Classic reads
 * assistant-ui message PARTS; a Council member is a plain object the
 * runner mutates, and an Agentic turn is a map of node ids to statuses.
 * Teaching one function all three shapes would have meant rewriting the
 * one that is already measured and verified, to no one's benefit. What
 * is shared is what should be: the WORDS, the eight-second threshold,
 * and the { id, label, done } shape every caller renders.
 * ------------------------------------------------------------------ */

/** "3 sources" / "1 source" — the detail line under a finished step. */
function sourceCount(n) {
  return tx("chat:stages.sourceCount", {
    count: n,
    defaultValue_one: "{{count}} source",
    defaultValue_other: "{{count}} sources",
  });
}

/**
 * One Council member's wait.
 *
 * ⚠️ A MEMBER HAS NO ROUTING STEP AND NO TOOLS. The reader picked the
 * model themselves, so nothing is being routed, and a council member is
 * dispatched with tools disabled (see isCouncilMember in
 * app/api/chat/route.js). The only things that can happen before its
 * text arrives are: it has not started yet, the gateway searched for
 * it, or it is simply slow. So the ladder is shorter than Classic's by
 * construction, and says only what this surface can actually know.
 *
 * @param {object} input
 * @param {string} input.status "pending" | "streaming" | …
 * @param {"image"|"video"|string} [input.kind]
 * @param {number} [input.sources] citations that have landed so far
 * @param {number} [input.elapsedMs] since this member was dispatched
 * @returns {{id: string, label: string, done: {id: string, label: string,
 *   detail: string|null}[]}}
 */
export function councilStage({ status, kind, sources = 0, elapsedMs = 0 }) {
  // Not dispatched yet: nothing has been asked of this model, so there
  // is nothing to describe but the queue.
  if (status === "pending") return { id: "waiting", label: SAY.waiting(), done: [] };

  const done =
    sources > 0
      ? [{ id: "searched", label: SAY.searched(), detail: sourceCount(sources) }]
      : [];

  // A drawing model emits no text at all, so neither "Thinking" nor the
  // slow line describes it — the whole job IS the wait.
  if (kind === "image" || kind === "video") {
    return { id: kind, label: SAY[kind](), done };
  }

  if (sources > 0) return { id: "sources", label: sourcesLabel(sources), done };
  if (elapsedMs >= SLOW_AFTER_MS) return { id: "slow", label: SAY.slow(), done };
  return { id: "thinking", label: SAY.thinking(), done };
}

/**
 * The Agentic turn's wait, read off the orchestration graph.
 *
 * ⚠️ IT RETURNS A LINE, AND DELIBERATELY NOT A TRAIL. The graph above
 * the answer (GraphView) already draws every node and its state — that
 * IS the step list, and a richer one than a rail could be. What was
 * missing underneath it was any word at all: between "synthesizer
 * running" and the first delta the answer slot was four grey bars. So
 * this names the step the graph is already showing, in Classic's
 * vocabulary, and adds nothing the graph does not already say.
 *
 * ⚠️ THE NODE LABELS ARE PASSED IN rather than imported. They live in
 * lib/agentic-chat/constants.js, and a chat module reaching into an
 * agentic one to fetch copy is a dependency pointing the wrong way.
 *
 * @param {object} input
 * @param {{id: string, label: string}[]} input.nodes AGENTIC_CHAT_NODES
 * @param {Record<string, string>} input.statuses node id → status
 * @param {number} [input.elapsedMs]
 * @returns {{id: string, label: string, done: []}}
 */
export function agenticStage({ nodes, statuses, elapsedMs = 0 }) {
  const state = statuses || {};
  // LAST running node wins: the graph runs router → specialists →
  // synthesizer in that order, so the furthest-along one is the thing
  // happening now.
  let live = null;
  for (const node of nodes || []) {
    if (state[node.id] === "running") live = node;
  }
  /* A node label may be a msg() descriptor (AGENTIC_CHAT_NODES). */
  const liveLabel =
    live && live.label && typeof live.label === "object"
      ? tx(live.label.key, live.label.defaultValue)
      : live?.label;
  if (live) return { id: `node:${live.id}`, label: liveLabel, done: [] };
  if (elapsedMs >= SLOW_AFTER_MS) return { id: "slow", label: SAY.slow(), done: [] };
  return { id: "thinking", label: SAY.thinking(), done: [] };
}
