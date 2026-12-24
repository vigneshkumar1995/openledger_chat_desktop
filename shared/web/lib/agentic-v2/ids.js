/** Id helpers shared by client and server (no secrets). */

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A 26-char ULID-shaped id (time-ordered, random tail). */
export function ulid(now = Date.now()) {
  let time = "";
  let t = now;
  for (let i = 0; i < 10; i += 1) {
    time = CROCKFORD[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let rand = "";
  for (let i = 0; i < 16; i += 1) rand += CROCKFORD[bytes[i] % 32];
  return time + rand;
}

/** Temporary/on-device threads never reach Studio: `tmp_<ulid>` (Studio 400s them). */
export const newTempThreadId = () => `tmp_${ulid()}`;
export const isTempThreadId = (id) => typeof id === "string" && /^tmp_[0-9A-Za-z]{1,60}$/.test(id);

/**
 * A Studio row id (threads, assets, files, documents, projects, assistants,
 * tasks, connectors, rooms). The one copy: lib/agentic-v2/server/path-ids.js
 * checks URL path ids against this same pattern.
 */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === "string" && UUID_RE.test(v);
