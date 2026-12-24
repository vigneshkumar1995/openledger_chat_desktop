/**
 * How many loaders a running media generation should show.
 * ------------------------------------------------------------------
 * ⚠️ ONE CARD USED TO STAND IN FOR ALL OF THEM. Asking for four images
 * showed a single loader, so the wait said nothing about how much was
 * coming and the thread jumped from one box to four the moment they
 * landed.
 *
 * ⚠️ IT LIVES HERE, NOT IN THE COMPONENT, SO IT CAN BE TESTED. Driving
 * the composer onto an image model AND a chosen count in the harness
 * proved brittle — the model picker has kind tabs, opens on "All", its
 * rows are not plain buttons, and the sidebar carries the same words —
 * so the rule kept going unverified behind a fixture that could not
 * reach it. A pure function in lib/ is importable by a Node test; a
 * .jsx component is not.
 */

/**
 * ⚠️ A CAP, BECAUSE THE VALUE COMES FROM A STORE. The picker offers 1,
 * 2 and 4; this stops a stray or persisted option turning into a wall
 * of skeletons if that list ever grows.
 */
export const MAX_MEDIA_PLACEHOLDERS = 4;

/**
 * @param {{n?: unknown}} [options] the generation options (see
 *   lib/ai/generation-options.js — the image count is keyed `n`)
 * @returns {number} between 1 and MAX_MEDIA_PLACEHOLDERS
 */
export function placeholderCountFor(options) {
  const n = Number(options?.n);
  return Number.isFinite(n) && n > 1
    ? Math.min(Math.floor(n), MAX_MEDIA_PLACEHOLDERS)
    : 1;
}
