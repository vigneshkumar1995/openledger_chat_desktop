/**
 * When a turn first appeared — the one key everything orders by.
 * ------------------------------------------------------------------
 * A conversation can hold two kinds of turn. Ordinary messages live in
 * the chat runtime; media generations run outside it (lib/chat/media-jobs.js)
 * and carry their own `startedAt`. Putting the two in one sequence needs
 * a comparable number on the message side, and this is it.
 *
 * ⚠️ `createdAt` IS NOT THAT NUMBER, WHICH IS THE WHOLE REASON THIS
 * MODULE EXISTS. The runtime re-stamps every message on every update,
 * so it reads as "when the list was last rebuilt", not "when this
 * message was created". Measured, after a second turn:
 *
 *     turn 1:  alpha …370189   answer …370189
 *     turn 2:  alpha …372998   answer …372998   beta …372998   answer …372998
 *
 * All four identical, the first two having moved. Sorting on that put
 * every message at one instant, so a generation — which has a real
 * start time — could not be placed among them, and ties fell back to
 * array index: the picture jumped out of its place, on screen and in
 * storage alike.
 *
 * ⚠️ FIRST SEEN, NOT CREATED, AND THAT IS ENOUGH. Ordering needs only
 * monotonicity, not accuracy: a message observed earlier than another
 * sorts earlier. Assigning on first sight gives exactly that, and
 * assigning ONCE is what keeps a turn from drifting up the conversation
 * each time the row is rewritten.
 *
 * ⚠️ IT IS ASSIGNED IN AN EFFECT, NEVER DURING RENDER. Writing to this
 * map is a side effect; doing it while rendering would make the order
 * depend on how often React chose to render. The runtime provider
 * stamps on every thread change (see stampAll's caller) and every
 * reader here is pure.
 */

"use client";

/**
 * The last stamp handed out.
 *
 * ⚠️ STRICTLY INCREASING, NOT JUST Date.now(). Several messages are
 * observed in the same millisecond constantly — a user turn and the
 * assistant turn that answers it, or a whole restored conversation in
 * one pass — and equal stamps are exactly the tie that started this.
 * The counter steps past a repeated clock reading so no two turns ever
 * share a value.
 *
 * It is deliberately NOT reset by forgetStamps: conversations are only
 * ever sorted against themselves, and never going backwards costs
 * nothing while removing a whole class of collision.
 */
let last = 0;

/** id -> first-seen stamp. */
const stamps = new Map();

function nextStamp() {
  const now = Date.now();
  last = now > last ? now : last + 1;
  return last;
}

/**
 * Stamp every message not seen before, in the order given.
 *
 * ⚠️ ARRAY ORDER IS THE INPUT, and that is what makes a RESTORED
 * conversation safe. Its rows arrive already in the right order with
 * ids of the form `restored-0…N`, so stamping them in one pass hands
 * out increasing values that reproduce exactly the order they were
 * saved in — no reliance on whatever timestamps those rows carry.
 *
 * @param {Array<{id?: string}>} messages
 */
export function stampAll(messages) {
  for (const m of messages || []) {
    const id = m?.id;
    if (!id || stamps.has(id)) continue;
    stamps.set(id, nextStamp());
  }
}

/**
 * Record the stamp a message was SAVED with.
 *
 * ⚠️ WITHOUT THIS, OPENING A CHAT REWROTE IT. The map is cleared
 * when a conversation is opened, so a restored turn had no stamp and
 * the next tick minted a fresh one from the clock. Every row then
 * differed from the row in storage by its `at` alone, which defeated
 * the "nothing changed, do not write" guard in persistMessages — the
 * conversation was re-saved, `updatedAt` moved, and simply LOOKING at a
 * chat sent it to the top of Recent Chats.
 *
 * ⚠️ IT MUST NOT DRAG THE COUNTER BACKWARDS. These values are
 * older than anything this session will mint, and `last` exists so two
 * turns never share a number; lowering it could hand a NEW turn a stamp
 * that an old one already has.
 *
 * @param {string} id
 * @param {number} at the stored stamp
 */
export function seedStamp(id, at) {
  if (!id || !Number.isFinite(at)) return;
  if (stamps.has(id)) return; // first writer wins, as elsewhere here
  stamps.set(id, at);
  if (at > last) last = at;
}

/**
 * This message's stamp, or undefined if it has not been seen yet.
 *
 * Pure: a caller that finds nothing should stand down rather than
 * invent a position — see JobSlot in components/chat/thread.jsx.
 */
export function peekStamp(id) {
  return id ? stamps.get(id) : undefined;
}

/**
 * Like peekStamp, but guarantees an answer — for the save path, where
 * every row must carry an `at` even if persistence somehow runs before
 * the thread has been stamped.
 */
export function stampFor(id) {
  if (!id) return nextStamp();
  const existing = stamps.get(id);
  if (existing) return existing;
  const assigned = nextStamp();
  stamps.set(id, assigned);
  return assigned;
}

/** Opening another conversation makes the old ids irrelevant. */
export function forgetStamps() {
  stamps.clear();
}

/**
 * Adopt the stamps a conversation was SAVED with, discarding whatever
 * the previous one left behind.
 *
 * ⚠️ CLEARING AND SEEDING MUST BE ONE STEP. Done separately they
 * raced: the restored messages are built during render and the clear
 * ran in an effect afterwards, so every seed was wiped a moment after
 * it was made. The rows then saved with fresh stamps, which made them
 * differ from storage by `at` alone — enough to defeat the "nothing
 * changed, do not write" guard, and so a conversation climbed to the
 * top of Recent Chats just for being opened.
 *
 * ⚠️ KEYED THE WAY THE RESTORE KEYS THEM. toUIMessages gives row
 * i the id `restored-${i}`; this has to agree with that or it seeds ids
 * nothing will ever ask for.
 *
 * @param {Array<{at?: number}>} rows the stored conversation, in order
 */
export function resetStampsTo(rows) {
  stamps.clear();
  if (!Array.isArray(rows)) return;
  rows.forEach((row, i) => {
    const at = row?.at;
    if (!Number.isFinite(at)) return;
    stamps.set(`restored-${i}`, at);
    if (at > last) last = at;
  });
}
