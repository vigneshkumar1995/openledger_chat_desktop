import { RunEventSchema } from "../contract";

function parseLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const parsed = RunEventSchema.safeParse(JSON.parse(trimmed));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Splits text chunks into lines and hands each valid RunEvent to `onEvent`;
 * malformed or unknown lines are skipped. Only the new chunk is searched for
 * newlines and a line's pieces are joined once, so a huge data-URL line costs
 * linear time however many chunks it arrives in.
 */
export function createNdjsonParser(onEvent) {
  let pieces = [];
  const emit = (line) => {
    const event = parseLine(line);
    if (event) onEvent(event);
  };
  const flush = () => {
    const line = pieces.join("");
    pieces = [];
    emit(line);
  };
  return {
    push(chunk) {
      let start = 0;
      for (let nl = chunk.indexOf("\n"); nl !== -1; nl = chunk.indexOf("\n", start)) {
        pieces.push(chunk.slice(start, nl));
        flush();
        start = nl + 1;
      }
      if (start < chunk.length) pieces.push(chunk.slice(start));
    },
    end() {
      if (pieces.length) flush();
    },
  };
}

/** Reads an NDJSON response body to the end. Rejects with the reader's error (an abort included). */
export async function readRunEvents(body, onEvent) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = createNdjsonParser(onEvent);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
  parser.push(decoder.decode());
  parser.end();
}
