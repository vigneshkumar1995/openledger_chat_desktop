/**
 * Preparing a message for the markdown parser, WITHOUT touching code.
 * ------------------------------------------------------------------
 * assistant-ui's math helpers rewrite the whole string: they turn
 * `\(x\)` into `$x$` so remark-math can see it, and escape a `$`
 * followed by a digit so a price is not eaten as a math delimiter.
 * Both are right for prose and wrong for code.
 *
 * ⚠️ THE BUG THIS EXISTS TO FIX. Applied to the whole message, the
 * currency escape rewrote code too:
 *
 *     {"rows":[["Jul 5","~$1,760"]]}
 *     {"rows":[["Jul 5","~\$1,760"]]}     ← not valid JSON any more
 *
 * `\$` is not a JSON escape, so a `table` widget quoting a price failed
 * to parse, fell through its shape guard and rendered as raw JSON — a
 * table silently demoted to a code block. Plain code blocks fared no
 * better: every `$20` in a shell snippet displayed as `\$20`.
 *
 * So the transform is applied to PROSE ONLY. Fenced blocks and inline
 * code spans are found first and copied through untouched.
 *
 * ⚠️ AN UNTERMINATED FENCE COUNTS AS CODE, all the way to the end of
 * the text. Mid-stream that is the normal state of the last block in a
 * message, and the safe reading: treating it as prose would corrupt the
 * very code that is still arriving, and the cost of being wrong the
 * other way is only that a price in the tail is briefly read as maths.
 */

/** Is this offset the start of a line? */
const atLineStart = (text, i) => i === 0 || text[i - 1] === "\n";

/**
 * The [start, end) ranges of every fenced block and inline code span.
 *
 * One linear scan; ranges never overlap because each match advances the
 * cursor past itself.
 */
function codeRegions(text) {
  const regions = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    // ---- fenced block: ``` or ~~~ (three or more) at a line start ----
    if ((ch === "`" || ch === "~") && atLineStart(text, i)) {
      let run = i;
      while (text[run] === ch) run++;
      const length = run - i;
      if (length >= 3) {
        // The closing fence is the same character, at least as long,
        // alone on its own line.
        const closer = new RegExp(`\\n[ \\t]{0,3}\\${ch}{${length},}[ \\t]*(?=\\n|$)`);
        const rest = text.slice(run);
        const match = closer.exec(rest);
        const end = match ? run + match.index + match[0].length : text.length;
        regions.push([i, end]);
        i = end;
        continue;
      }
    }

    // ---- inline span: a backtick run closed by an equal run ----
    if (ch === "`") {
      let run = i;
      while (text[run] === "`") run++;
      const marker = "`".repeat(run - i);
      const close = text.indexOf(marker, run);
      const end = close === -1 ? text.length : close + marker.length;
      regions.push([i, end]);
      i = end;
      continue;
    }

    i++;
  }

  return regions;
}

/**
 * Apply `transform` to everything that is not code.
 *
 * @param {string} text
 * @param {(prose: string) => string} transform
 * @returns {string}
 */
export function mapProse(text, transform) {
  if (typeof text !== "string" || !text) return text;

  const regions = codeRegions(text);
  if (regions.length === 0) return transform(text);

  let out = "";
  let at = 0;
  for (const [start, end] of regions) {
    if (start > at) out += transform(text.slice(at, start));
    out += text.slice(start, end);
    at = end;
  }
  if (at < text.length) out += transform(text.slice(at));
  return out;
}
