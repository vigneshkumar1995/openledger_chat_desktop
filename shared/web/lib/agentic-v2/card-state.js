/**
 * Save a card's state (skipped / approved / done) on its Studio message, so a
 * reload or a second device shows the card as acted on instead of offering it
 * again — for a video that would mean a second "Generate" (and a second bill).
 * ------------------------------------------------------------------
 * The PATCH needs the assistant message id. A turn loaded from history has
 * it; a live turn doesn't until the harness has saved it, so we look the
 * message up by the card's run id. Card ids repeat across runs (`vid_1`),
 * so a match always checks the run when the card carries one.
 *
 * Best effort: the card already shows its new state; a failure here only
 * means another device may still see it offered (Studio also refuses a
 * backwards transition, so it can never be re-approved after a skip).
 */

const holdsCard = (turn, card) =>
  Boolean(turn?.messageId) &&
  (!card.run_id || !turn.assistantRunId || turn.assistantRunId === card.run_id) &&
  (turn.stored?.cards || []).some((c) => c?.id === card.id);

/** @returns {string|null} the message id, from turns already in memory */
export function messageIdFor(turns, card) {
  if (!card?.id) return null;
  const turn = (turns || []).find((t) => holdsCard(t, card) || (card.run_id && t.messageId && t.assistantRunId === card.run_id));
  return turn?.messageId || null;
}

export async function saveCardState({ repo, threadId, turns, card, next }) {
  if (!repo?.setCardState || !card?.id || !next) return null;
  try {
    let messageId = messageIdFor(turns, card);
    if (!messageId && card.run_id && threadId && repo.loadThread) {
      const page = await repo.loadThread(threadId);
      messageId = messageIdFor(page?.turns, card);
    }
    if (!messageId) {
      // On-device chat whose turn isn't saved yet: saved with the turn instead.
      if (card.run_id && repo.setPendingCardState) repo.setPendingCardState(card.run_id, card.id, next);
      return null;
    }
    return await repo.setCardState(messageId, card.id, next);
  } catch {
    return null;
  }
}
