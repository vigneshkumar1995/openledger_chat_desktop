/**
 * A widget fence written under another name, put back to its own.
 * ------------------------------------------------------------------
 * ⚠️ ONE PLACE, BECAUSE THE LOOKUP THAT USES IT IS EXACT. assistant-ui
 * matches `componentsByLanguage` on the fence language verbatim, so
 * ```Chart and ```chart are two different blocks to it and only one of
 * them is a widget. Rewriting the language HERE — before the markdown is
 * parsed — means the registry only ever sees canonical names and no
 * component has to know that aliases exist.
 *
 * Doing it in the text rather than by registering extra keys is what
 * covers CASE, which is unbounded: ```Chart, ```CHART and ```ChArT
 * cannot all be enumerated in a map, but they all fold here.
 *
 * ⚠️ IT RUNS BEFORE openGluedFence, AND THAT ORDER IS LOAD-BEARING.
 * openGluedFence puts back the line break before a fence that lost one,
 * and it recognises a fence by matching the widget languages from
 * SHAPES — canonical names only. Run the other way round, a glued
 * ```Mermaid would still be glued when this pass renamed it, and the
 * opener would never be put on its own line.
 *
 * ⚠️ WHAT KEEPS THIS SAFE IS canonicalWidgetLanguage RETURNING null.
 * Every fence in the message is examined, but only one that resolves to
 * a widget we actually render is touched, so ```js, ```python and
 * ```sql pass through untouched — this pass cannot change the language
 * of an ordinary code block.
 *
 * ⚠️ KNOWN COST, SHARED WITH openGluedFence: an answer that TEACHES
 * markdown by showing a ```mermaid fence inside a fenced sample has that
 * inner fence renamed too, and the diagram renders instead of its
 * source. This pass runs before anything knows where the code blocks
 * are, which is the same reason openGluedFence accepts the same risk.
 */

import { canonicalWidgetLanguage } from "./widgets/language";
import { isCodeLanguage } from "./code-languages";
import { resolveJsonPayload } from "./widgets/json-dispatch";

/**
 * An INVENTED fence label whose body is JSON, relabelled `json`.
 * ------------------------------------------------------------------
 * ⚠️ THE REPORTED BUG WAS NEVER A PARSE FAILURE. A model answered with
 * ```screenplay and a perfectly good JSON body. `screenplay` is not one
 * of the 35 widget names, so canonicalWidgetLanguage answered null, so
 * the language was not a key in WIDGET_COMPONENTS_BY_LANGUAGE, so
 * assistant-ui drew its default renderer — a code block. Fed to the
 * json dispatcher that same payload resolves cleanly. The label was the
 * only thing wrong.
 *
 * Models will keep inventing labels — recipe, itinerary, report — so
 * the fix is the rule, not an alias per name.
 *
 * ⚠️ THREE GUARDS, AND EACH ONE IS LOAD-BEARING:
 *
 *  1. NOT ALREADY A WIDGET. Handled by the caller: a resolvable name is
 *     rewritten to itself and never reaches here.
 *  2. NOT A LANGUAGE WE CAN HIGHLIGHT (isCodeLanguage). This is what
 *     keeps ```js, ```python and ```sql out — the same promise the
 *     header of this file makes. A real language is left alone whatever
 *     its body says.
 *  3. STRICT JSON.parse, OBJECT OR ARRAY ONLY. Never the YAML-ish
 *     reader: a JS object literal (`{a: 1}`, unquoted keys) is not JSON
 *     and must stay code. And `"hello"` is valid JSON, so a ```text
 *     fence holding a quoted string would otherwise become a viewer.
 *
 * ⚠️ IT NEEDS THE WHOLE BODY, SO IT CANNOT FIRE MID-STREAM. Until the
 * closing fence arrives there is nothing that parses, and the block
 * renders as code — then becomes the widget when the fence closes. One
 * flip at the end. The alternative is guessing from a partial body,
 * which would hijack a real code fence for as long as it looked
 * JSON-ish; a late flip is the cheaper mistake.
 */
const MAX_SNIFF = 200_000;

/**
 * Which widget an invented label's JSON body should become.
 *
 * ⚠️ `tree`, NOT `json`, WHEN NOTHING MORE SPECIFIC FITS — and that is
 * the whole of the second report. Relabelling to `json` fixed the code
 * block but landed on the RAW viewer, so the reader still saw JSON.
 * parse.js says it plainly: "`json` has the same guard and a different
 * fence — the two are one payload seen two ways, raw versus navigable."
 * A model that wrote ```screenplay never asked for raw; it meant "here
 * is structured content", which is the navigable one.
 *
 * ⚠️ AN EXPLICIT ```json FENCE IS NOT TOUCHED BY ANY OF THIS. Writing
 * `json` IS the choice of the raw view, and it is reached through the
 * caller's `canonical` branch, never here.
 *
 * ⚠️ THE DISPATCHER DECIDES EVERYTHING ELSE, so this adds no second
 * copy of the sniffing. A `{"type":"table",…}` envelope, a
 * `{columns,rows}` body and a `{series}` body all keep reaching the
 * widget they already would have through a ```json fence.
 */
function widgetForJsonBody(body) {
  const resolved = resolveJsonPayload(body, {});
  if (!resolved) return "tree";
  return resolved.language === "json" ? "tree" : resolved.language;
}

function jsonBodyAt(text, from) {
  /* Walk to this fence's closer. The opener's own run of backticks or
     tildes is the only thing that can close it, so a body containing a
     SHORTER run does not end the block early. */
  // (?!`)/(?!~): the run is taken whole, so a 20 000-backtick line without a
  // newline is not retried at every shorter length (quadratic).
  const open = /(`{3,}(?!`)|~{3,}(?!~))([A-Za-z0-9_+.-]*)[^\n]*\n/y;
  open.lastIndex = from;
  const opener = open.exec(text);
  if (!opener) return null;

  const marker = opener[1];
  const bodyStart = open.lastIndex;
  const closer = new RegExp(`^[ \\t]*${marker[0]}{${marker.length},}[ \\t]*$`, "m");
  closer.lastIndex = 0;
  const rest = text.slice(bodyStart);
  const end = rest.search(closer);
  /* ⚠️ NO CLOSER YET = STILL STREAMING. Not "not JSON" — just not
     decidable, so leave the fence alone and let the next update ask
     again. */
  if (end < 0) return null;

  const body = rest.slice(0, end).trim();
  if (!body || body.length > MAX_SNIFF) return null;
  if (body[0] !== "{" && body[0] !== "[") return null;

  try {
    const parsed = JSON.parse(body);
    /* ⚠️ THE BODY COMES BACK, NOT A BOOLEAN — the caller hands it to the
       dispatcher to decide WHICH widget, so re-walking the fence a
       second time would be the only alternative. */
    return parsed !== null && typeof parsed === "object" ? body : null;
  } catch {
    return null;
  }
}

/**
 * A fence opener and its language.
 *
 * The lookahead is the safety rail: the language must be followed by
 * end of line, or by a space and then the rest of the line (the second
 * word of an info string — models write ```chart json). An inline code
 * span cannot have that shape, because "```Chart``` here" puts a
 * backtick straight after the language, which the lookahead rejects.
 */
// The lookarounds make a run of backticks/tildes match only whole, from its
// first character: without them a long run was retried from every position
// and at every length (quadratic, on every streaming update).
const FENCE_LANGUAGE = /((?<!`)`{3,}(?!`)|(?<!~)~{3,}(?!~))([A-Za-z0-9_+.-]+)(?=(?:[ \t][^\n]*)?(?:\r?\n|$))/g;

/**
 * @param {string} value raw assistant text
 * @returns {string} the same text with every widget fence renamed to the
 *   one language the registry knows it by. Runs on every streaming
 *   update, so it bails cheaply.
 */
export function canonicaliseWidgetFences(value) {
  if (typeof value !== "string" || !value) return value;
  if (!value.includes("```") && !value.includes("~~~")) return value;
  return unglueWidgetBodies(renameWidgetFences(value));
}

/* ```weather {"location": "Mumbai"} — the JSON on the opener line is the
   fence's info string to a markdown parser, so the widget gets an empty
   body. Small models write it that way often enough to matter. */
const GLUED_WIDGET_BODY = /((?<!`)`{3,}(?!`)|(?<!~)~{3,}(?!~))([A-Za-z0-9_+.-]+)[ \t]+(?=[{[][^\n`~]*(?:\r?\n|$))/g;

function unglueWidgetBodies(value) {
  return value.replace(GLUED_WIDGET_BODY, (match, fence, language) =>
    canonicalWidgetLanguage(language) === language ? `${fence}${language}\n` : match,
  );
}

function renameWidgetFences(value) {
  return value.replace(FENCE_LANGUAGE, (match, fence, language, offset) => {
    const canonical = canonicalWidgetLanguage(language);
    if (canonical) {
      // identical = nothing to do; the original text is returned rather
      // than a rebuilt copy of it.
      return canonical === language ? match : `${fence}${canonical}`;
    }
    /* Not a widget name. If it is not a language either, and the body
       is JSON, it is an invented label for structured data — see
       jsonBodyAt, and widgetForJsonBody for which widget it becomes.
       Everything else passes through untouched. */
    if (isCodeLanguage(language)) return match;
    const body = jsonBodyAt(value, offset);
    return body ? `${fence}${widgetForJsonBody(body)}` : match;
  });
}
