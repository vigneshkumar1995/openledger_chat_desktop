/**
 * Tool calls that leaked into prose, removed before the answer is drawn.
 * ------------------------------------------------------------------
 * A model asked to call a tool is supposed to return a STRUCTURED call,
 * which the runtime executes and never shows anyone. Some deployments
 * inject the tool definitions into the prompt and then fail to parse
 * the model's reply back — so the call arrives as ordinary assistant
 * text, `finish_reason: "stop"`, and the reader sees
 *
 *     <tool_call> {"name": "webSearch", "arguments": {…}} </tool_call>
 *
 * as the entire answer. Measured on the gateway's `auto-model`
 * deployment on 2026-11-07; see AUTO_PARSES_TOOL_CALLS in
 * lib/ai/auto-model.js, which is the actual fix for that one.
 *
 * ⚠️ THIS IS A NET, NOT THE FIX, and it must stay that way. It cannot
 * make the tool run — the call is already lost by the time any of this
 * is reachable, and the turn is wasted either way. Its only job is that
 * a reader never gets machine syntax where an answer should be. Do not
 * grow it into a parser-and-executor: a tool call recovered from free
 * text is a tool call anyone who can get text into a transcript can
 * trigger.
 *
 * ⚠️ IT RUNS ON STORED MESSAGES TOO. It is wired into the markdown
 * renderer's `preprocess`, so it covers history written before the
 * route-level fix as well as anything that leaks in future.
 */

import { detectFakeToolCall } from "@/lib/ai/fake-tool-call";

/**
 * Paired tag forms, longest-lived first.
 *
 * `<tool_call>…</tool_call>` is the Hermes/Qwen convention; the
 * `<|tool_call|>` pipe form is the same idea with special tokens that
 * survived detokenisation, and the DeepSeek and Kimi sections are their
 * vendors' equivalents. Matched case-insensitively because nothing
 * guarantees the model's casing.
 */
const PAIRED = [
  /<tool_call>[\s\S]*?<\/tool_call>/gi,
  /<\|tool_call\|>[\s\S]*?<\|\/tool_call\|>/gi,
  /<[|｜]tool[▁_]calls[▁_]begin[|｜]>[\s\S]*?<[|｜]tool[▁_]calls[▁_]end[|｜]>/gi,
  /<\|tool_calls_section_begin\|>[\s\S]*?<\|tool_calls_section_end\|>/gi,
];

/**
 * The same openers with no closer yet.
 *
 * ⚠️ NEEDED FOR STREAMING, not for tidiness. Text arrives a token at a
 * time, so for most of the lifetime of a leaked call the closing tag has
 * not been written — without this the reader watches the raw JSON type
 * itself out and only sees it vanish at the end, which is worse than
 * showing it steadily.
 */
const UNTERMINATED = [
  /<tool_call>[\s\S]*$/i,
  /<\|tool_call\|>[\s\S]*$/i,
  /<[|｜]tool[▁_]calls[▁_]begin[|｜]>[\s\S]*$/i,
  /<\|tool_calls_section_begin\|>[\s\S]*$/i,
];

const TAGGED = /<\|?tool_call|<[|｜]tool[▁_]calls[▁_]begin|<\|tool_calls_section_begin/i;

/* Every shape detectFakeToolCall knows opens with one of these. */
const MAY_BE_WHOLE_CALL = /^\s*(?:[{[<`~]|(?:commentary|analysis)?\s*to=)/i;

/**
 * Fenced and inline code, which must survive untouched.
 *
 * ⚠️ WITHOUT THIS THE GUARD BECOMES A CENSOR. "How do I format a tool
 * call?" is a reasonable question, and the answer legitimately contains
 * the very tag this file removes. Stripping it from a code block would
 * delete the answer to the question that was asked — a failure mode
 * strictly worse than the leak, because it looks like the model being
 * evasive rather than like a bug.
 */
const CODE_SPAN = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/g;

/** Remove leaked tool-call tags from one run of non-code text. */
function scrubProse(text) {
  let out = text;
  for (const re of PAIRED) out = out.replace(re, "");
  for (const re of UNTERMINATED) out = out.replace(re, "");
  return out;
}

/**
 * Strip leaked tool-call syntax from assistant text.
 *
 * Tagged sections are removed wherever they sit in prose. Untagged shapes
 * (bare or fenced JSON, `<function=…>`, harmony `to=functions.x`) are
 * removed only when they are the WHOLE message, per detectFakeToolCall:
 * models do write `[{"rewritten_query":…}]` or `{"name":"webSearch",…}` as
 * their entire answer (seen live in the agentic harness), while an answer
 * that merely contains JSON or a code example is left alone.
 *
 * @param {string} value  raw assistant text
 * @returns {string} the text with leaked calls removed
 */
export function stripLeakedToolCalls(value) {
  if (typeof value !== "string" || !value) return value;
  if (MAY_BE_WHOLE_CALL.test(value) && detectFakeToolCall(value)) return "";
  /* Cheap bail-out: the overwhelming majority of messages contain no
     tag at all, and this runs on every token of every answer. */
  if (!TAGGED.test(value)) return value;

  /* Split on code spans so the scrub only ever sees prose. split() with
     a capturing group keeps the delimiters, so odd indices are the code
     runs and are passed through verbatim. */
  const parts = String(value).split(CODE_SPAN);
  const scrubbed = parts
    .map((part, i) => (i % 2 === 1 ? part : scrubProse(part)))
    .join("");

  /* A message that was ONLY a leaked call collapses to whitespace.
     Returning "" lets the renderer show nothing rather than a blank
     block with a caret parked in it. */
  return scrubbed.trim() ? scrubbed : "";
}
