/**
 * A tool call written out as the answer text instead of being made.
 * ------------------------------------------------------------------
 * Some deployments, handed tools, reply with the call as prose: bare JSON
 * (`{"name":"webSearch","arguments":{…}}`, `[{"rewritten_query":…}]`), a
 * ```json fence, Hermes `<tool_call>` tags, Qwen `<function=…>` XML,
 * DeepSeek / Kimi special-token sections or harmony `to=functions.x`. The
 * reader gets machine syntax and no answer. Ported from the agentic
 * harness (agentic-chat/answer_text.py), where every one of these shapes
 * was seen live.
 *
 * Pure and dependency-free: the chat route uses it to retry such a turn,
 * and the markdown renderer (client) uses it to hide one already stored.
 *
 * It only ever fires when the WHOLE message is the call. An answer that
 * contains JSON, a code block or an example of tool syntax is left alone.
 */

export const DEFAULT_TOOL_NAMES = Object.freeze([
  "calculator",
  "getCurrentTime",
  "webSearch",
  "search_web",
  "google_search",
  "browser.search",
]);

/* Fake calls are short; anything longer is an answer, and JSON.parse on it
   is wasted work. */
const MAX_FAKE_CALL_CHARS = 4000;
const MAX_ARRAY_CALLS = 8;

const NAME_KEYS = ["name", "tool", "tool_name", "function", "action", "recipient_name"];
const ARG_KEYS = ["arguments", "args", "parameters", "input"];
const ENVELOPE_KEYS = new Set([...NAME_KEYS, ...ARG_KEYS, "id", "type", "index", "call_id"]);
/* Keys only a search call carries (seen live from the harness); a plain `query` is ordinary data. */
const STRONG_SEARCH_KEYS = ["rewritten_query", "search_query", "num_results_requested"];
const SEARCH_FIELDS = new Set([
  ...STRONG_SEARCH_KEYS,
  "queries",
  "recency",
  "query",
  "num_results",
  "max_results",
  "freshness",
  "domains",
  "site",
  "sites",
  "language",
  "country",
  "search_type",
  "top_k",
]);
const INLINE_ARG_FIELDS = new Set([...SEARCH_FIELDS, "expression", "timezone", "timeZone"]);
const CALL_FENCE_LABELS = new Set(["", "json", "jsonc", "tool", "tool_call", "tool_code", "function_call"]);

const B = "[|｜]";
const S = "[▁_]";
const tok = (name) => `<${B}${name.replace(/_/g, S)}${B}>`;

const DEEPSEEK = new RegExp(
  `^(?:${tok("tool_calls_begin")})?\\s*${tok("tool_call_begin")}\\s*(?:function\\s*${tok("tool_sep")}\\s*)?` +
    `([\\w.\\-]+)\\s*(?:${tok("tool_sep")}|\\n)([\\s\\S]*?)` +
    `(?:${tok("tool_call_end")}(?:\\s*${tok("tool_call_begin")}[\\s\\S]*?${tok("tool_call_end")})*` +
    `\\s*(?:${tok("tool_calls_end")})?)?\\s*$`,
  "i",
);
const KIMI =
  /^(?:<\|tool_calls_section_begin\|>)?\s*<\|tool_call_begin\|>\s*(?:functions\.)?([\w.-]+?)(?::\d+)?\s*<\|tool_call_argument_begin\|>([\s\S]*?)(?:<\|tool_call_end\|>(?:\s*<\|tool_call_begin\|>[\s\S]*?<\|tool_call_end\|>)*\s*(?:<\|tool_calls_section_end\|>)?)?\s*$/i;
const HARMONY =
  /^(?:<\|start\|>\s*assistant\s*)?(?:<\|channel\|>\s*)?(?:commentary|analysis)?\s*to=(?:functions\.)?([\w.-]+)\s*(?:<\|channel\|>\s*(?:commentary|analysis))?\s*(?:<\|constrain\|>\s*)?(?:json)?\s*(?:<\|message\|>\s*)?(\{[\s\S]*\})\s*(?:<\|call\|>|<\|end\|>)?$/i;
const FUNCTION_XML = /^<function=([\w.-]+)>([\s\S]*?)(?:<\/function>)?$/i;
const XML_PARAMETER = /<parameter=([\w.-]+)>\s*([\s\S]*?)\s*<\/parameter>/gi;
const HERMES_BLOCK = /<(\|?)tool_call\1>([\s\S]*?)(?:<\1\/tool_call\1>|$)/gi;
const FENCE = /^(`{3,}|~{3,})[ \t]*([\w.-]*)[^\n]*\n([\s\S]*?)(?:\n[ \t]*\1[ \t]*)?$/;

/* Openers of the tagged forms, for the streaming prefix check. */
const TAG_OPENERS = [
  "<tool_call>",
  "<|tool_call|>",
  "<function=",
  "<|tool_calls_section_begin|>",
  "<|tool_call_begin|>",
  "<|start|>",
  "<|channel|>",
  ...["<｜", "<|"].flatMap((open) =>
    ["tool▁calls▁begin", "tool▁call▁begin", "tool_calls_begin", "tool_call_begin"].map(
      (name) => `${open}${name}${open === "<｜" ? "｜" : "|"}>`,
    ),
  ),
];
const HARMONY_LEADS = ["to=", "commentary to=", "analysis to="];

const canonical = (name) =>
  String(name).replace(/^functions\./i, "").toLowerCase().replace(/[_\-\s]/g, "");

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function argsFromText(text) {
  const body = String(text || "")
    .trim()
    .replace(/^(`{3,}|~{3,})[\w-]*\s*\n?/, "")
    .replace(/\n?\s*(`{3,}|~{3,})\s*$/, "")
    .trim();
  const parsed = parseJson(body);
  return isPlainObject(parsed) ? parsed : {};
}

function matchTool(name, toolNames) {
  if (typeof name !== "string" || !name) return null;
  const want = canonical(name);
  return toolNames.find((t) => canonical(t) === want) ?? null;
}

function namedTool(body, toolNames) {
  for (const key of NAME_KEYS) {
    const value = body[key];
    const name = isPlainObject(value) ? value.name : value;
    const tool = matchTool(name, toolNames);
    if (tool) return tool;
  }
  return null;
}

function argsOf(body) {
  for (const key of ARG_KEYS) {
    const value = body[key];
    if (isPlainObject(value)) return value;
    if (typeof value === "string") {
      const parsed = parseJson(value);
      if (isPlainObject(parsed)) return parsed;
    }
  }
  if (isPlainObject(body.function) && body.function.arguments !== undefined) {
    return argsOf(body.function);
  }
  return body;
}

function looksLikeSearchArgs(args) {
  return Object.keys(args).some((k) => STRONG_SEARCH_KEYS.includes(k)) || ("queries" in args && "recency" in args);
}

function callFromObject(body, toolNames) {
  if (!isPlainObject(body)) return null;
  const keys = Object.keys(body);
  const tool = namedTool(body, toolNames);
  if (tool) {
    if (!keys.every((k) => ENVELOPE_KEYS.has(k) || INLINE_ARG_FIELDS.has(k))) return null;
    const args = argsOf(body);
    if (args !== body) return { name: tool, args };
    return { name: tool, args: Object.fromEntries(keys.filter((k) => !ENVELOPE_KEYS.has(k)).map((k) => [k, body[k]])) };
  }
  const args = argsOf(body);
  if (args !== body && !keys.every((k) => ENVELOPE_KEYS.has(k))) return null;
  return looksLikeSearchArgs(args) ? { name: "webSearch", args } : null;
}

function callFromJson(value, toolNames) {
  if (Array.isArray(value)) {
    if (value.length === 0 || value.length > MAX_ARRAY_CALLS || !value.every(isPlainObject)) return null;
    return callFromObject(value[0], toolNames);
  }
  return callFromObject(value, toolNames);
}

function hermesCall(raw) {
  const blocks = [...raw.matchAll(HERMES_BLOCK)];
  if (blocks.length === 0 || raw.replace(HERMES_BLOCK, "").trim()) return null;
  const inner = blocks[0][2].trim();
  const xml = FUNCTION_XML.exec(inner);
  if (xml) return functionXmlCall(xml);
  const body = parseJson(inner);
  const target = Array.isArray(body) ? body[0] : body;
  if (!isPlainObject(target)) return { name: "", args: {} };
  const name = NAME_KEYS.map((k) => (isPlainObject(target[k]) ? target[k].name : target[k])).find(
    (v) => typeof v === "string",
  );
  return { name: name ?? "", args: argsOf(target) };
}

function functionXmlCall(match) {
  const body = match[2].trim();
  const params = [...body.matchAll(XML_PARAMETER)];
  const args = params.length
    ? Object.fromEntries(params.map((p) => [p[1], p[2]]))
    : argsFromText(body);
  return { name: match[1], args };
}

function taggedCall(raw) {
  const deepseek = DEEPSEEK.exec(raw);
  if (deepseek) return { name: deepseek[1], args: argsFromText(deepseek[2]) };
  const kimi = KIMI.exec(raw);
  if (kimi) return { name: kimi[1], args: argsFromText(kimi[2]) };
  const harmony = HARMONY.exec(raw);
  if (harmony) {
    const args = parseJson(harmony[2]);
    return isPlainObject(args) ? { name: harmony[1], args } : null;
  }
  const xml = FUNCTION_XML.exec(raw);
  if (xml) return functionXmlCall(xml);
  return hermesCall(raw);
}

function fencedCall(raw, toolNames) {
  const fence = FENCE.exec(raw);
  if (!fence) return null;
  const label = fence[2].toLowerCase();
  const labelTool = matchTool(fence[2], toolNames);
  if (!CALL_FENCE_LABELS.has(label) && !labelTool) return null;
  const inner = fence[3].trim();
  const json = parseJson(inner);
  if (json !== undefined) {
    const bareArgs = isPlainObject(json) && Object.keys(json).every((k) => INLINE_ARG_FIELDS.has(k));
    if (labelTool && bareArgs) return { name: labelTool, args: json };
    return callFromJson(json, toolNames);
  }
  return inner.startsWith("<") || /^(?:commentary|analysis)?\s*to=/i.test(inner) ? taggedCall(inner) : null;
}

/**
 * The tool a message pretends to call, when the whole message is that call.
 *
 * Bare or fenced JSON counts only when it names one of `toolNames` (as a
 * call envelope) or carries search arguments; the tagged forms are tool
 * syntax by construction and count whatever they name.
 *
 * `argsOnly` also counts a reply that is nothing but a few plain arguments
 * for a tool we never offered, e.g. `{"location": "Chennai"}` for "what's
 * the weather?". Turn it on only when the user did not ask for data
 * (see `asksForData`), since then such a reply cannot be the answer.
 *
 * @param {string} text
 * @param {{ toolNames?: readonly string[], argsOnly?: boolean }} [opts]
 * @returns {{ name: string, args: object } | null}
 */
export function detectFakeToolCall(text, { toolNames = DEFAULT_TOOL_NAMES, argsOnly = false } = {}) {
  if (typeof text !== "string") return null;
  const raw = text.trim();
  if (!raw || raw.length > MAX_FAKE_CALL_CHARS) return null;
  const call = namedOrSearchCall(raw, toolNames);
  return call || !argsOnly ? call : (strayEnvelopeCall(raw) ?? unnamedArgsCall(raw));
}

/* `"arguments": {…}}` is the tail a server-side tool parser leaves when it
   swallows `{"name": "<tool we never offered>", ` from a streamed call. */
const ARGS_FRAGMENT = /^"(?:arguments|args|parameters|input)"\s*:/;

/** A call envelope naming a tool we never offered, or the tail of one. */
function strayEnvelopeCall(raw) {
  const fence = FENCE.exec(raw);
  if (fence && !CALL_FENCE_LABELS.has(fence[2].toLowerCase())) return null;
  const inner = fence ? fence[3].trim() : raw;
  const body = parseJson(ARGS_FRAGMENT.test(inner) ? `{${inner}` : inner);
  if (!isPlainObject(body) || !Object.keys(body).every((k) => ENVELOPE_KEYS.has(k))) return null;
  const args = argsOf(body);
  if (args === body) return null;
  const name = NAME_KEYS.map((k) => (isPlainObject(body[k]) ? body[k].name : body[k])).find((v) => typeof v === "string");
  return { name: name ?? "unknown", args };
}

function namedOrSearchCall(raw, toolNames) {
  const first = raw[0];
  if (first === "{" || first === "[") {
    const json = parseJson(raw);
    return json === undefined ? null : callFromJson(json, toolNames);
  }
  if (first === "`" || first === "~") return fencedCall(raw, toolNames);
  if (first === "<" || /^(?:commentary|analysis)?\s*to=/i.test(raw)) return taggedCall(raw);
  return null;
}

const MAX_ARGS_ONLY_CHARS = 300;
const MAX_ARGS_ONLY_KEYS = 4;
const isScalar = (value) => value === null || ["string", "number", "boolean"].includes(typeof value);

function unnamedArgsCall(raw) {
  if (raw.length > MAX_ARGS_ONLY_CHARS) return null;
  const fence = FENCE.exec(raw);
  if (fence && !CALL_FENCE_LABELS.has(fence[2].toLowerCase())) return null;
  const json = parseJson(fence ? fence[3].trim() : raw);
  if (!isPlainObject(json)) return null;
  const values = Object.values(json);
  if (values.length === 0 || values.length > MAX_ARGS_ONLY_KEYS || !values.every(isScalar)) return null;
  return { name: "unknown", args: json };
}

const DATA_REQUEST =
  /\b(?:json|yaml|xml|csv|code|schema|payload|object|api|curl|regex|snippet|script|function|config|format)\b/i;

/** Whether the user's message asks for data or code, so a bare JSON reply may be the answer. */
export function asksForData(userText) {
  return DATA_REQUEST.test(String(userText || ""));
}

/** Index just past the top-level JSON value `text` opens with, or -1 while it is still open. */
function jsonValueEnd(text) {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function fenceMayBeCall(text, toolNames) {
  const header = /^(`{3,}|~{3,})([^\n]*)(\n?)/.exec(text);
  if (!header) return /^(?:`{1,2}|~{1,2})$/.test(text);
  const label = header[2].trim().toLowerCase();
  const labels = [...CALL_FENCE_LABELS, ...toolNames.map((t) => t.toLowerCase())];
  if (!header[3]) return label.length <= 40 && labels.some((l) => l.startsWith(label));
  if (!CALL_FENCE_LABELS.has(label) && !matchTool(header[2].trim(), toolNames)) return false;
  const rest = text.slice(header[0].length);
  const close = new RegExp(`(^|\\n)[ \\t]*${header[1]}[ \\t]*(?=\\n|$)`).exec(rest);
  return !close || !rest.slice(close.index + close[0].length).trim();
}

/**
 * Could a reply that has streamed this far still turn out to be a fake call?
 * False as soon as it cannot, so a normal answer is never held back.
 *
 * @param {string} text  the reply so far
 * @param {{ toolNames?: readonly string[] }} [opts]
 */
export function mayBecomeFakeToolCall(text, { toolNames = DEFAULT_TOOL_NAMES } = {}) {
  const t = String(text || "").trimStart();
  if (!t) return true;
  if (t.length > MAX_FAKE_CALL_CHARS) return false;
  const first = t[0];
  if (first === "{" || first === "[") {
    const end = jsonValueEnd(t);
    return end < 0 || !t.slice(end).trim();
  }
  if (first === "`" || first === "~") return fenceMayBeCall(t, toolNames);
  if (first === '"') return ARGS_FRAGMENT.test(t) || ARG_KEYS.some((k) => `"${k}"`.startsWith(t));
  const lower = t.toLowerCase();
  const leads = first === "<" ? TAG_OPENERS : HARMONY_LEADS;
  return leads.some((lead) => lead.toLowerCase().startsWith(lower.slice(0, lead.length)));
}
