/**
 * A trailing OFFER list, rewritten into the `suggestions` fence.
 * ------------------------------------------------------------------
 * Models end answers with "Want me to fetch something specific? Like:"
 * and four bullets. The system prompt asks for those in a ```suggestions
 * fence instead, so they render as rows the reader can click — but
 * compliance is partial. Measured against the live Auto model on
 * 2026-09-11: of the answers that offered follow-ups, some used the
 * fence, one wrote the bullets as prose, and one wrote BOTH — printing
 * the same four questions twice, once unclickable.
 *
 * So the prose form is normalised here, at render time. Two consequences
 * that make this the right seam rather than a second parser:
 *
 *   - it runs on the STORED text, so answers written before the fence
 *     existed become clickable on reload too; and
 *   - it is the same `preprocess` hook the math escaping already uses,
 *     so there is one text pipeline, not two.
 *
 * ⚠️ THE LEAD-IN IS THE WHOLE SAFEGUARD, NOT DECORATION.
 *
 * "Turn a trailing bullet list into buttons" is the obvious rule and it
 * is wrong: an answer's last list is just as often content — the
 * features of Bitcoin, the things the assistant can help with — and
 * rendering FINDINGS as clickable prompts invites the reader to "ask"
 * something the model was stating. Probing the live model, every content
 * list arrived with no offer lead-in and every offer list had one. That
 * phrase is the difference between a list of answers and a list of
 * questions, so nothing converts without it.
 *
 * What is deliberately left alone: the lead-in sentence itself and any
 * short closing line ("Just say the word!"). They are prose the model
 * wrote, they read correctly above and below the rows, and rewriting an
 * answer's words is a bigger liberty than restyling its list.
 */

import { SHAPES } from "@/lib/chat/widgets/parse";

/**
 * Every language a widget answers to, from the parser's own table —
 * derived rather than listed, so adding a widget cannot leave the
 * one-line repair below behind.
 */
const WIDGET_LANGUAGES = Object.keys(SHAPES);

/** Matches the phrase that marks a list as an OFFER rather than content. */
const OFFER_LEAD_IN =
  /\b(would you like|want me to|do you want|shall i|should i|i can also|i could also|let me know if|just say the word|anything else|need me to|would you prefer|can i (also )?help)\b/i;

/** A markdown bullet or numbered item, with its text captured. */
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(.*\S)[ \t]*$/;

/**
 * A closing line allowed to sit AFTER the list without breaking the
 * match — "Just say the word!".
 *
 * ⚠️ IT MUST READ AS AN INVITATION, NOT MERELY BE SHORT. Length alone
 * let an ordinary sentence through: "In any case, the underlying
 * mechanism is a consensus protocol that validates each block." is 87
 * characters, so a 90-character ceiling accepted it as a closer and
 * converted a list the answer was still talking past. A closer invites
 * the reader to choose; a continuation explains something.
 */
const CLOSER =
  /\b(just say the word|let me know|tell me which|take your pick|pick one|your call|happy to help|i'?m here|up to you)\b/i;
const MAX_CLOSER_LENGTH = 90;

/** Offers, not an index. More than this and the model wrote a menu. */
const MAX_ITEMS = 6;
/** Long enough for a real question, short enough to stay a row. */
const MAX_ITEM_LENGTH = 160;
/** One bullet is a remark; two is a choice. */
const MIN_ITEMS = 2;

/**
 * Leading decoration a model puts on an offer — "🌤️ Chennai's weather"
 * — which is noise once the line is a row with its own arrow.
 *
 * Written as "strip symbol-ish leading characters" rather than an emoji
 * range, so variation selectors and skin-tone modifiers go too.
 */
const LEADING_DECORATION =
  /^[\s\p{Extended_Pictographic}\p{Emoji_Component}\u200D\uFE0F]+/u;

/** Bold/italic wrappers a model sometimes adds around the whole offer. */
const clean = (raw) =>
  raw
    .replace(LEADING_DECORATION, "")
    .replace(/^\*\*(.*)\*\*$/, "$1")
    .replace(/^\*(.*)\*$/, "$1")
    .trim();

/**
 * A fence written ENTIRELY ON ONE LINE, opened back onto three.
 *
 * ⚠️ THIS IS THE FAILURE THAT MADE THE FEATURE LOOK DEAD. Markdown only
 * opens a fenced block when the info string ends its line, so
 * "```suggestions [\"a\",\"b\"]```" is INLINE CODE — the widget renderer
 * never sees it and the reader gets the raw array as literal text.
 * Measured against the live model: every answer that used the fence used
 * it this way, so the renderable rate was zero.
 *
 * The model was copying the system prompt, which showed the one-line
 * form; that example is now three lines. This stays because the prompt
 * is a request, not a guarantee — and because answers ALREADY STORED in
 * the one-line form become clickable the next time they are rendered.
 *
 * ⚠️ IT COVERS EVERY WIDGET LANGUAGE, NOT JUST suggestions. The rule
 * is a property of MARKDOWN, so it was never specific to this fence —
 * it was only ever noticed here. A one-line ```chart fails in exactly
 * the same way and reached the reader as raw JSON for as long as this
 * repair named one language. The payload is no longer required to be a
 * JSON array either: a chart's is an object, and a table's may be CSV.
 */
const INLINE_FENCE = new RegExp(
  `(^|\\n)[ \\t]*\`\`\`(${WIDGET_LANGUAGES.join("|")})[ \\t]+([^\\n]*?)[ \\t]*\`\`\`[ \\t]*(?=\\n|$)`,
  "g",
);

function openInlineFence(text) {
  return text.replace(
    INLINE_FENCE,
    (_match, before, language, payload) =>
      `${before}\`\`\`${language}\n${payload}\n\`\`\``,
  );
}

/**
 * @param {string} text - the whole message so far. Called on every
 *   streaming update, so it must be cheap and must tolerate a fragment.
 * @returns {string} the text, with a trailing offer list replaced by a
 *   ```suggestions fence (or removed, if one is already present).
 */
export function suggestionsFromProse(input) {
  if (typeof input !== "string" || input.length === 0) return input;

  // Runs first: a one-line fence has to become a real block before
  // anything below decides whether the message already has one.
  const text = openInlineFence(input);
  // Cheap early-out: no list markers at all, nothing to do. Runs on every
  // token of every answer, and most answers have no bullets.
  if (!/(^|\n)[ \t]*(?:[-*+]|\d+[.)])[ \t]+/.test(text)) return text;

  const alreadyFenced = /```suggestions\b/.test(text);

  const lines = text.split("\n");
  /**
   * ⚠️ WHICH LINES ARE CODE, NOT JUST WHETHER A FENCE IS OPEN.
   *
   * A parity check on ``` markers catches the mid-stream case (a block
   * still being written) but NOT a closed one: an answer that
   * demonstrates markdown — "```md … Would you like: - A? - B? … ```" —
   * ends with a list that has a lead-in and is inside a code block, and
   * rewriting it would edit the example the answer was showing.
   *
   * The fence line itself counts as code, so a block's closing ``` can
   * never be mistaken for the closing line of an offer.
   */
  const inCode = [];
  let open = false;
  for (const line of lines) {
    const isFence = /^[ \t]*```/.test(line);
    if (isFence) open = !open;
    inCode.push(open || isFence);
  }

  let end = lines.length - 1;

  // Trailing blank lines.
  while (end >= 0 && lines[end].trim() === "") end -= 1;
  /**
   * A trailing ```suggestions block, skipped whole.
   *
   * This is the DUPLICATE case: the model emitted the fence AND wrote
   * the same offers as prose above it. The prose copy is what has to go,
   * and it sits before the block — so the block is stepped over first,
   * or the scan stops on its closing fence and never sees the list.
   */
  if (alreadyFenced && end >= 0 && /^[ \t]*```/.test(lines[end])) {
    end -= 1;
    while (end >= 0 && !/^[ \t]*```/.test(lines[end])) end -= 1;
    end -= 1; // step past the opening fence
    while (end >= 0 && lines[end].trim() === "") end -= 1;
  }

  // One short closing line, if present.
  if (
    end >= 0 &&
    !LIST_ITEM.test(lines[end]) &&
    lines[end].trim().length > 0 &&
    lines[end].trim().length <= MAX_CLOSER_LENGTH &&
    CLOSER.test(lines[end])
  ) {
    const closerAt = end;
    end -= 1;
    while (end >= 0 && lines[end].trim() === "") end -= 1;
    // The closer only earns its place if a list really precedes it.
    if (end < 0 || !LIST_ITEM.test(lines[end])) end = closerAt;
  }
  if (end < 0 || !LIST_ITEM.test(lines[end]) || inCode[end]) return text;

  // Walk back over the contiguous list.
  const items = [];
  let first = end;
  while (first >= 0) {
    if (inCode[first]) break;
    const match = LIST_ITEM.exec(lines[first]);
    if (!match) break;
    const label = clean(match[1]);
    // A single over-long or empty bullet disqualifies the block rather
    // than being silently dropped: a half-converted list is worse than
    // an unconverted one.
    if (!label || label.length > MAX_ITEM_LENGTH) return text;
    items.unshift(label);
    first -= 1;
  }
  if (items.length < MIN_ITEMS || items.length > MAX_ITEMS) return text;

  // The lead-in must be ADJACENT — the sentence introducing this list,
  // not the word "shall" somewhere earlier in the answer.
  let leadIn = first;
  while (leadIn >= 0 && lines[leadIn].trim() === "") leadIn -= 1;
  if (leadIn < 0 || inCode[leadIn] || !OFFER_LEAD_IN.test(lines[leadIn])) return text;

  const deduped = [];
  const seen = new Set();
  for (const item of items) {
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }

  /**
   * Already fenced above: the model wrote the offers twice, so the prose
   * copy simply goes. Otherwise the list becomes the fence in place,
   * keeping the lead-in above it and any closer below.
   */
  const replacement = alreadyFenced
    ? []
    : ["```suggestions", JSON.stringify(deduped), "```"];

  return [...lines.slice(0, first + 1), ...replacement, ...lines.slice(end + 1)].join("\n");
}
