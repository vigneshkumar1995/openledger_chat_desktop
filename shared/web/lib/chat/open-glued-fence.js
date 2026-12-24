/**
 * A fence opener that lost the line break before it, put back.
 * ------------------------------------------------------------------
 * Markdown opens a fenced block only when the fence STARTS A LINE. A
 * ```chart glued to the end of the previous sentence is therefore not a
 * block at all, and the failure is not a quiet one — it cascades:
 *
 *     Here's the data:```chart      ← opener is literal text
 *     {"type":"line", …}            ← JSON reflows as a paragraph
 *     ```                           ← the CLOSER starts a line, so it
 *     Key takeaways…                  OPENS a block and swallows the
 *                                     rest of the answer
 *
 * and preprocess-math then scans for code with its own fence rules,
 * disagrees with the parser about where that code is, and escapes the
 * prices inside it — which is how `\$2,685.80` reached the reader.
 *
 * ⚠️ THE GLUE CAME FROM US, NOT FROM THE MODEL. An answer that paused
 * for a tool call arrives as several text parts; `toStored` used to
 * join them with "" and destroy the line break between two blocks. That
 * is fixed at the seam (see textFromParts in chat-runtime-provider), so
 * no NEW message is written this way.
 *
 * This file exists for the ones ALREADY STORED. It is the same choice
 * openInlineFence made in suggestions-from-prose.js: repair at render
 * time, so history heals on its next read rather than needing a
 * migration over everybody's IndexedDB.
 *
 * ⚠️ WIDGET LANGUAGES ONLY, AND DELIBERATELY SO. A rule broad enough to
 * catch ```js would also rewrite a markdown tutorial that legitimately
 * shows a fence inside a code block — and this runs BEFORE anything
 * knows where the code blocks are, which is the whole problem. Matching
 * a known widget language that ends its own line is a shape an inline
 * code span cannot have, because an inline span must close on the line
 * it opened. A glued ```js stays broken; it is a real but separate
 * defect, and not one worth corrupting code samples to fix.
 */

import { SHAPES } from "@/lib/chat/widgets/parse";

/**
 * Every language a widget answers to, from the parser's own table.
 *
 * ⚠️ DERIVED, NOT LISTED. A hand-kept copy is a list that goes stale the
 * first time a widget is added — the new fence would render as text and
 * nothing here would say why.
 */
const WIDGET_LANGUAGES = Object.keys(SHAPES);

/**
 * `<something>` + fence + widget language + end of line.
 *
 * The `[^\n]` is what makes this "glued": a fence already at a line
 * start has a newline there and cannot match. The lookahead is what
 * keeps an inline span safe — "`` `chart x` ``" has its closer on the
 * same line, so the line never ends straight after the language.
 */
const GLUED_FENCE = new RegExp(
  `([^\\n])(\`{3,}|~{3,})(${WIDGET_LANGUAGES.join("|")})[ \\t]*(?=\\r?\\n)`,
  "g",
);

/**
 * @param {string} value raw assistant text
 * @returns {string} the text with glued widget fences opened onto their
 *   own line. Runs on every streaming update, so it bails cheaply.
 */
export function openGluedFence(value) {
  if (typeof value !== "string" || !value) return value;
  if (!value.includes("```") && !value.includes("~~~")) return value;
  return value.replace(
    GLUED_FENCE,
    (_match, before, fence, language) => `${before}\n\n${fence}${language}`,
  );
}
