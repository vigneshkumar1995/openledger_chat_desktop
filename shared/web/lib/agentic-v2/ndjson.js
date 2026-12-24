/**
 * Split a byte stream into NDJSON lines. Works on a fetch Response body
 * (browser and Node 18+). A trailing partial line is yielded when the
 * stream ends cleanly (never after an abort: a cut-off line is not an event).
 *
 * Linear in the bytes read: each chunk is searched for newlines once, and
 * a line split over many chunks is kept as parts and joined once, so a
 * multi-megabyte line in small chunks (or a chunk of thousands of lines)
 * never rescans or recopies what came before. CRLF line ends are accepted.
 * A line longer than `maxLineChars` is dropped (the stream goes on);
 * `onDropped` is told, so a caller that groups lines (SSE: lib/stream/sse.js)
 * can drop the whole group rather than pass on a part of it.
 *
 * Blank lines are skipped unless `keepEmpty` — ⚠️ SSE needs them: a blank
 * line is what ends an event there.
 */

export const MAX_LINE_CHARS = 32 * 1024 * 1024;

export async function* readLines(body, { signal, maxLineChars = MAX_LINE_CHARS, keepEmpty = false, onDropped } = {}) {
  if (!body) return;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let parts = []; // the current line's pieces (none holds a newline)
  let partsLen = 0;
  let oversized = false; // the current line went over the cap: skip to its end
  const onAbort = () => reader.cancel().catch(() => {});
  if (signal?.aborted) onAbort();
  else signal?.addEventListener?.("abort", onAbort, { once: true });

  const take = (piece) => {
    if (oversized || !piece) return;
    if (partsLen + piece.length > maxLineChars) {
      oversized = true;
      parts = [];
      partsLen = 0;
      return;
    }
    parts.push(piece);
    partsLen += piece.length;
  };
  const finish = () => {
    const wasOversized = oversized;
    const line = parts.length === 1 ? parts[0] : parts.join("");
    parts = [];
    partsLen = 0;
    oversized = false;
    if (wasOversized) {
      console.warn("[agentic-v2] dropped an oversized stream line");
      onDropped?.();
      return null;
    }
    const out = line.endsWith("\r") ? line.slice(0, -1) : line;
    return keepEmpty || out.trim() ? out : null;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done || signal?.aborted) break;
      const text = decoder.decode(value, { stream: true });
      let from = 0;
      let nl;
      while ((nl = text.indexOf("\n", from)) >= 0) {
        take(text.slice(from, nl));
        from = nl + 1;
        const line = finish();
        if (line !== null) yield line;
      }
      if (from < text.length) take(from === 0 ? text : text.slice(from));
    }
    if (signal?.aborted) return;
    take(decoder.decode());
    const line = finish();
    if (line !== null) yield line;
  } finally {
    signal?.removeEventListener?.("abort", onAbort);
    try {
      reader.releaseLock();
    } catch {
      /* already released */
    }
  }
}

/** A ReadableStream of the given lines (tests, replay). */
export function linesToStream(lines, { delayMs = 0, closeAfter = Infinity } = {}) {
  const encoder = new TextEncoder();
  let i = 0;
  return new ReadableStream({
    async pull(controller) {
      if (i >= lines.length || i >= closeAfter) {
        controller.close();
        return;
      }
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      controller.enqueue(encoder.encode(`${lines[i]}\n`));
      i += 1;
    },
  });
}
