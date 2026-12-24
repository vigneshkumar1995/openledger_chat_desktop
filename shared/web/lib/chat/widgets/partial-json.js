/**
 * Reading a widget payload that has not finished arriving.
 * ------------------------------------------------------------------
 * A widget's body streams in one token at a time, so for most of an
 * answer it is a JSON fragment:
 *
 *     {"title":"Crypto tax","columns":["Country","Rate"],"rows":[["US
 *
 * `JSON.parse` rejects every one of those, which is why a table used to
 * sit as raw JSON for the whole run and become a table in a single frame
 * at the end. That swap was the flash.
 *
 * ⚠️ THE RULE THAT MAKES THIS SAFE: ONLY COMPLETE ELEMENTS ARE KEPT.
 * The fragment is cut back to the end of the last element that finished,
 * and the containers still open are closed. A half-written string is
 * DROPPED rather than closed, so no cell ever shows "Unite" and then
 * rewrites itself to "United States" — text only ever appends, which is
 * what stops progressive rendering from looking like a glitch.
 *
 * So the example above yields {"title":"Crypto tax","columns":["Country",
 * "Rate"]} — not yet a table, because `rows` has no COMPLETE row in it.
 * The table appears with its first finished row and grows a row at a
 * time from there, which is the only way the header can be right from
 * the first frame it is seen in.
 *
 * Nothing here throws: every caller is in a render path, and a parser
 * that threw on a fragment would take the message down with it.
 */

/** Containers we can close, and what closes them. */
const CLOSERS = { "{": "}", "[": "]" };

/**
 * Where a fragment could be cut so that what remains is whole.
 *
 * Walks once, tracking string state and the stack of open containers,
 * and remembers the last offset at which the text was whole.
 *
 * Only a comma or a CLOSING bracket marks such a point — never an
 * opening one. A value is therefore counted only once the punctuation
 * after it has arrived, which is one element more conservative than it
 * could be and, unlike tracking each value's own end, cannot be fooled
 * by an object key: `{"rows":` has no complete pair in it, and marking
 * the key's closing quote would build `{"rows"}`.
 *
 * @returns {{ cut: number, stack: string[] } | null}
 */
function findCut(text) {
  const stack = [];
  let inString = false;
  let escaped = false;
  // The last safe point seen AT EACH DEPTH. Depth matters because the
  // element still being written lives inside the innermost container
  // that is still open — see the choice made at the end.
  const marksByDepth = [];
  let last = null;

  const mark = (index) => {
    const at = { cut: index, stack: [...stack] };
    marksByDepth[stack.length] = at;
    last = at;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }

    switch (ch) {
      case '"':
        inString = true;
        break;
      case "{":
      case "[":
        // ⚠️ DELIBERATELY NOT A SAFE POINT. Marking here made a
        // half-arrived row readable as an EMPTY one: `"rows":[["Unit`
        // cut back to `"rows":[[]]`, so a blank row appeared and then
        // filled in cell by cell. A container counts only once it
        // CLOSES, below.
        stack.push(ch);
        break;
      case "}":
      case "]": {
        const open = stack.pop();
        // Mismatched bracket — not JSON we understand; render the code
        // block rather than guess.
        if (!open || CLOSERS[open] !== ch) return null;
        mark(i + 1);
        break;
      }
      case ",":
        // Only meaningful inside a container, and it says the element
        // before it finished.
        if (stack.length === 0) return null;
        mark(i + 1);
        break;
      default:
        break;
    }
  }

  if (!last) return null;

  /**
   * ⚠️ ALWAYS THE LAST SAFE POINT — DO NOT "IMPROVE" THIS BY STEPPING
   * OUT OF THE CONTAINER STILL BEING WRITTEN.
   *
   * That was tried, to keep a half-arrived row out of the table. It made
   * things worse: whether an element is "in progress" flips as each
   * character lands, so a row appeared at `…["United Kingdom",` and
   * VANISHED on the next token, then came back. A row that disappears is
   * a far worse artefact than one that fills in.
   *
   * Taking the last safe point unconditionally is monotone: the value
   * only ever grows, and no text already on screen is rewritten. A row
   * gains cells as they arrive, which is what streaming should look
   * like. (Verified across every prefix of a real payload.)
   */
  return last;
}

/**
 * Parse as much of a JSON fragment as is complete.
 *
 * @param {string} text - the fence body so far
 * @returns {unknown} the value, or null when nothing whole can be read
 */
export function parsePartialJson(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  try {
    // The completed case is the common one once a run ends.
    return JSON.parse(trimmed);
  } catch {
    /* still arriving — fall through */
  }

  try {
    const found = findCut(trimmed);
    if (!found) return null;

    let head = trimmed.slice(0, found.cut);
    // A trailing comma is legal to leave behind only if we drop it: the
    // element it was separating never arrived.
    head = head.replace(/,\s*$/, "");
    if (!head) return null;

    // Close what is still open, innermost first.
    const tail = found.stack
      .slice()
      .reverse()
      .map((open) => CLOSERS[open])
      .join("");

    return JSON.parse(head + tail);
  } catch {
    return null;
  }
}
