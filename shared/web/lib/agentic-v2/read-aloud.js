/**
 * Read aloud (F4): answer markdown → plain speech text → chunks → audio
 * from the BFF (`POST /api/agentic/v2/voice/speak`, gateway TTS with the
 * user's key). Browser only for the player; the text helpers are pure.
 */

import { tx } from "@/lib/i18n/translate";

export const MAX_SPEAK_CHARS = 4000;
export const CHUNK_CHARS = 1200;
/** BUG-104: the first chunk is short so speech starts after one quick TTS call. */
export const FIRST_CHUNK_CHARS = 200;

/** Code and widget fences removed (an unclosed fence runs to the end), in one linear pass. */
export function dropFences(text) {
  const s = String(text || "");
  if (!s.includes("```")) return s;
  let out = "";
  let at = 0;
  for (;;) {
    const open = s.indexOf("```", at);
    if (open === -1) return out + s.slice(at);
    out += `${s.slice(at, open)} `;
    const close = s.indexOf("```", open + 3);
    if (close === -1) return out;
    at = close + 3;
  }
}

/** A table's rule row (|---|:--:|), checked per line without a regex over the whole text. */
const isTableRule = (line) => line.includes("--") && line.includes("|") && /^[ \t|:-]*$/.test(line);

/**
 * Markdown (with widget fences) → what a voice should say.
 * ⚠️ Linear on any input: only the start is read, so the text is cut
 * BEFORE the rules run, and every rule is bounded to one line. The old
 * `\s*`-led rules (`^\s*[-*+]\s+`, the table-rule pattern, `\s*\[\d+\]`)
 * crossed newlines and backtracked: a reply of 50 000 blank lines froze
 * the tab for minutes.
 */
export function speakableText(markdown, max = MAX_SPEAK_CHARS) {
  let t = dropFences(markdown);
  const cap = Math.max(2000, max * 5);
  if (t.length > cap) t = t.slice(0, cap);
  t = t.replace(/`([^`\n]{0,500})`/g, "$1");
  t = t.replace(/!\[[^\]\n]{0,500}\]\([^)\n]{0,2000}\)/g, " "); // images
  t = t.replace(/\[([^\]\n]{1,500})\]\([^)\n]{0,2000}\)/g, "$1"); // links → their text
  t = t.replace(/[ \t]?\[\d{1,4}\]/g, ""); // citation markers
  t = t.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "");
  t = t.replace(/^[ \t]{0,3}>[ \t]?/gm, "");
  t = t.replace(/^[ \t]{0,12}[-*+][ \t]+/gm, "");
  t = t.replace(/^[ \t]{0,12}\d{1,9}[.)][ \t]+/gm, "");
  if (t.includes("|")) t = t.split("\n").filter((line) => !isTableRule(line)).join("\n"); // table rules
  t = t.replace(/\|/g, ", ");
  t = t.replace(/(\*\*|__)([^\n]{0,500}?)\1/g, "$2");
  t = t.replace(/(\*|_)(\S(?:[^\n]{0,500}?\S)?)\1/g, "$2");
  t = t.replace(/~~([^\n]{0,500}?)~~/g, "$1");
  t = t.replace(/<[^>\n]{1,200}>/g, " ");
  t = t.replace(/https?:\/\/\S+/g, "");
  t = t.replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"));
  return (end > max * 0.6 ? cut.slice(0, end + 1) : cut).trim();
}

/** Split into chunks of ≤ size chars at sentence (else word) boundaries. */
export function chunkText(text, size = CHUNK_CHARS) {
  const out = [];
  let rest = String(text || "").trim();
  while (rest.length > size) {
    const window = rest.slice(0, size);
    let at = Math.max(window.lastIndexOf(". "), window.lastIndexOf("! "), window.lastIndexOf("? "), window.lastIndexOf("\n"));
    if (at < size * 0.4) at = window.lastIndexOf(" ");
    if (at <= 0) at = size - 1;
    out.push(rest.slice(0, at + 1).trim());
    rest = rest.slice(at + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** The chunks to speak: a short first one (about a sentence), then CHUNK_CHARS each. */
export function speechChunks(text, { first = FIRST_CHUNK_CHARS, size = CHUNK_CHARS } = {}) {
  const all = String(text || "").trim();
  const [head] = chunkText(all, first);
  if (!head) return [];
  return [head, ...chunkText(all.slice(head.length), size)];
}

/**
 * One player for the page: starting a new answer stops the previous one.
 * The next chunk is fetched while the current one plays. `fetchImpl` is
 * injectable for tests.
 */
export function createReadAloudPlayer({ endpoint = "/api/agentic/v2/voice/speak", fetchImpl, AudioImpl } = {}) {
  let session = 0;
  let audio = null;
  let current = null; // key being played
  let settle = null; // ends the chunk that is playing (a superseded one ends quietly)
  let aborter = null;
  const listeners = new Set();
  const emit = () => listeners.forEach((l) => l(current));

  function halt() {
    session += 1;
    aborter?.abort();
    aborter = null;
    // BUG-103: emptying `src` fires the old element's error event; that
    // session is over, so its chunk ends without an error.
    settle?.();
    settle = null;
    if (audio) {
      audio.pause();
      audio.src = "";
      audio = null;
    }
    const was = current;
    current = null;
    return was;
  }
  function stop() {
    if (halt() !== null) emit();
  }

  async function fetchChunk(text, signal) {
    const f = fetchImpl || globalThis.fetch;
    const res = await f(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal });
    if (!res.ok) {
      let message = tx("agents:lib.readAloud.failed", "Could not read this aloud.");
      try {
        message = (await res.json())?.message || message;
      } catch {
        /* not json */
      }
      throw Object.assign(new Error(message), { status: res.status });
    }
    return res.blob();
  }

  function playBlob(blob, mine) {
    if (mine !== session) return Promise.resolve();
    const url = URL.createObjectURL(blob);
    const A = AudioImpl || globalThis.Audio;
    return new Promise((resolve, reject) => {
      let open = true;
      const end = (err) => {
        if (!open) return;
        open = false;
        URL.revokeObjectURL(url);
        if (settle === quiet) settle = null;
        if (err && mine === session) reject(err);
        else resolve();
      };
      const quiet = () => end(null);
      settle = quiet;
      const a = new A(url);
      audio = a;
      a.onended = () => end(null);
      a.onerror = () => end(new Error(tx("agents:lib.readAloud.playFailed", "Could not play the audio.")));
      const p = a.play();
      if (!p?.catch) return;
      p.catch((err) => {
        // BUG-181: the browser cut playback short (paused, or another media took over): the reading stops, without an error.
        if (err?.name === "AbortError") return mine === session ? stop() : end(null);
        end(err instanceof Error ? err : new Error(tx("agents:lib.readAloud.playFailed", "Could not play the audio.")));
      });
    });
  }

  return {
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    playing: () => current,
    stop,
    /** Play `markdown` under `key` (toggle: the same key again stops it). */
    async play(key, markdown) {
      if (current === key) return stop();
      halt();
      const chunks = speechChunks(speakableText(markdown));
      if (!chunks.length) return;
      const mine = session;
      const ac = typeof AbortController === "function" ? new AbortController() : null;
      aborter = ac;
      current = key;
      emit();
      const pending = [];
      const fetchAt = (i) => {
        if (i >= chunks.length) return null;
        if (!pending[i]) {
          pending[i] = fetchChunk(chunks[i], ac?.signal);
          pending[i].catch(() => {});
        }
        return pending[i];
      };
      try {
        for (let i = 0; i < chunks.length; i += 1) {
          if (mine !== session) return;
          let blob;
          try {
            blob = await fetchAt(i);
          } catch (err) {
            if (mine !== session) return;
            throw err;
          }
          if (mine !== session) return;
          fetchAt(i + 1);
          await playBlob(blob, mine);
        }
      } finally {
        if (mine === session) {
          current = null;
          audio = null;
          aborter = null;
          emit();
        }
      }
    },
  };
}
