/**
 * Per-message reads of the whole thread, shaped for useAuiState selectors.
 * ------------------------------------------------------------------
 * ⚠️ PRIMITIVES OUT, NEVER THE MESSAGES ARRAY. useAuiState re-renders a
 * component whenever its selector's result changes identity, and
 * `s.thread.messages` is a NEW ARRAY ON EVERY STREAMED TOKEN. A message
 * component that selected the array therefore re-rendered — and scanned
 * the thread — once per token, for every message on screen: O(N²) work
 * per token on a long chat. Computing the answer inside the selector and
 * returning a string/boolean lets React skip the render when it did not
 * change. The scan still runs, but it is a cheap loop, not a render.
 */

/**
 * Where `id` sits in `list`. `hint` is the runtime's own index for the
 * message when it supplies one — checked, not trusted, so a stale or
 * absent hint falls back to the scan.
 */
export function indexOfMessage(list, id, hint) {
  if (!Array.isArray(list)) return -1;
  if (Number.isInteger(hint) && list[hint]?.id === id) return hint;
  return list.findIndex((m) => m?.id === id);
}

/**
 * The time window JobSlot renders for message `id`, as "from|to", or null
 * when it should render nothing (see JobSlot in components/chat/thread.jsx
 * for why each null case stands down).
 *
 * @param {Array<{id?: string}>} list thread messages
 * @param {string} id this message's id
 * @param {number|undefined} hint runtime index, if any
 * @param {(id: string) => number|null|undefined} stampOf first-seen stamp
 * @returns {string|null}
 */
export function jobWindowKey(list, id, hint, stampOf) {
  const index = indexOfMessage(list, id, hint);
  if (index < 0) return null;
  const at = (m) => stampOf(m?.id) ?? null;
  const to = at(list[index]);
  if (to === null) return null;
  // The first message owns everything before it.
  const from = index === 0 ? -Infinity : at(list[index - 1]);
  if (from === null) return null;
  return `${from}|${to}`;
}

/** Inverse of jobWindowKey's string. */
export function parseJobWindow(key) {
  const [from, to] = String(key).split("|");
  return { from: Number(from), to: Number(to) };
}
