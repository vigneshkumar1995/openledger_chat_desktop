/**
 * The `data` of each Server-Sent Event in a byte stream.
 * ------------------------------------------------------------------
 * One parser for the SSE streams we read with fetch (the gateway's
 * OpenAI-style completions, the AI SDK UI-message streams of /api/chat and
 * /api/council/judge, the media relay). There used to be six, and they had
 * drifted: one split only on "\n\n", so a CRLF stream never parsed and its
 * buffer grew without limit; one required "data: " with the space; most
 * had no cap on a line.
 *
 * Built on readLines (lib/agentic-v2/ndjson.js), so it is linear in the
 * bytes read, accepts LF and CRLF, and drops a line over `maxLineChars`.
 * Per the SSE spec: `data:` with or without one leading space; an event's
 * data lines are joined with "\n" and the event ends at a blank line;
 * comments (`:`) and other fields (event, id, retry) are ignored — a caller
 * that needs them (room events: lib/agentic-v2/rooms/room-events.js) parses
 * its own. Events with no data are not yielded.
 *
 * ⚠️ AN EVENT THAT LOST A LINE IS DROPPED WHOLE. A JSON payload missing a
 * line would only fail to parse later, or worse, parse as something else.
 * An event whose data adds up past `maxLineChars` is dropped the same way,
 * so many short lines can't add up to an unbounded buffer either.
 *
 * ⚠️ NOT THE SPEC AT THE END: data still pending when the stream ends
 * cleanly is yielded (the spec discards it). Every reader this replaced
 * handled a last `data:` line with no blank line after it, and a relay
 * that closes right after its last frame is common. Never after an abort.
 */

import { MAX_LINE_CHARS, readLines } from "@/lib/agentic-v2/ndjson";

/**
 * @param {ReadableStream<Uint8Array>|null|undefined} body
 * @param {{signal?: AbortSignal, maxLineChars?: number}} [opts]
 *   `signal` aborting cancels the body and ends the loop quietly.
 * @returns {AsyncGenerator<string>} each event's data (may be "[DONE]";
 *   callers skip it)
 */
export async function* sseData(body, { signal, maxLineChars = MAX_LINE_CHARS } = {}) {
  let data = [];
  let size = 0;
  let broken = false;
  const reset = () => {
    data = [];
    size = 0;
    broken = false;
  };
  const lines = readLines(body, {
    signal,
    maxLineChars,
    keepEmpty: true,
    onDropped: () => {
      broken = true;
    },
  });
  for await (const line of lines) {
    if (line === "") {
      if (data.length && !broken) {
        const out = data.length === 1 ? data[0] : data.join("\n");
        reset();
        yield out;
      } else {
        reset();
      }
      continue;
    }
    if (broken || line.startsWith(":")) continue;
    const i = line.indexOf(":");
    const field = i === -1 ? line : line.slice(0, i);
    if (field !== "data") continue;
    let value = i === -1 ? "" : line.slice(i + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    size += value.length + (data.length ? 1 : 0);
    if (size > maxLineChars) {
      console.warn("[stream] dropped an oversized event");
      broken = true;
      data = [];
      continue;
    }
    data.push(value);
  }
  if (!signal?.aborted && data.length && !broken) yield data.length === 1 ? data[0] : data.join("\n");
}

/** `sseData`'s payloads parsed as JSON; "[DONE]", blanks and non-JSON are skipped. */
export async function* sseJson(body, opts) {
  for await (const payload of sseData(body, opts)) {
    const text = payload.trim();
    if (!text || text === "[DONE]") continue;
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      continue; // not a chunk we understand
    }
    yield value;
  }
}
