/**
 * Where each feed card goes, decided once and never revisited.
 * ------------------------------------------------------------------
 * The feed is a masonry of mixed portrait / landscape / square media,
 * and it has two hard requirements that pull against each other:
 *
 *   BALANCE   columns should end at roughly the same height, or the
 *             bottom of the grid is a staircase with whole columns
 *             running out pages early.
 *   STABILITY a card already on screen must NEVER change column. The
 *             feed appends pages as you scroll and its images resolve
 *             from a skeleton to their real size constantly, so
 *             anything that re-derives placement from current heights
 *             shuffles the cards you are looking at.
 *
 * ⚠️ THE OLD TWO ANSWERS EACH GAVE UP ONE OF THEM.
 *
 * CSS `columns-*` balances, and therefore re-flows: which column a card
 * lands in depends on the TOTAL height of the grid, so every append and
 * every image load migrated cards. Measured at 1440px: 9 of the first
 * 12 cards changed column on the first append.
 *
 * Round-robin (`index % count`) is perfectly stable and ignores height
 * entirely, so columns drift apart by exactly as much as the media
 * varies — which is what the ragged feed in the report is.
 *
 * ⚠️ HEIGHT-AWARENESS WAS NEVER THE BUG. RE-PACKING WAS. This places a
 * card into the shortest column AT THE MOMENT IT FIRST ARRIVES and then
 * records that decision forever. The list is append-only, so a card's
 * column is a function of the cards BEFORE it — a prefix that can never
 * change — which is the same property that made round-robin safe.
 * Later measurements adjust the running totals, and so steer where the
 * NEXT card goes; they never move a card already placed.
 *
 * Only a change in column COUNT re-packs, because at that point the
 * whole grid is being re-laid anyway.
 */

/**
 * Measured aspect ratios (height / width), keyed by media URL.
 *
 * ⚠️ MODULE-LEVEL ON PURPOSE. The first time a tile is seen its height
 * is a guess; once the media has loaded, the ratio is known for the
 * rest of the session. That is what lets page 2 onward be placed from
 * real proportions instead of from the same flat guess every time —
 * and why scrolling back up and onward again stays balanced.
 */
const ratios = new Map();

/** A tile with no measurement yet. Slightly tall, matching the feed's mix. */
const DEFAULT_RATIO = 1.1;

/** Remember what a tile's real proportions turned out to be. */
export function rememberRatio(url, width, height) {
  if (!url || !(width > 0) || !(height > 0)) return;
  ratios.set(url, height / width);
}

/** The best ratio we have for a tile: measured if known, else the default. */
export function ratioFor(url) {
  const known = ratios.get(url);
  return known > 0 ? known : DEFAULT_RATIO;
}

/** Testing seam: forget every measurement. */
export function resetRatios() {
  ratios.clear();
}

/**
 * Create a placement that remembers its decisions.
 *
 * Kept as a closure rather than a pure function BECAUSE the memory is
 * the point: a pure `f(items, count, heights)` would be recomputed
 * whenever a height changed, which is precisely the re-pack this file
 * exists to prevent.
 */
export function createPlacement() {
  let count = 0;
  /** itemId -> column index. The record that makes placement permanent. */
  let column = new Map();
  /** Running total height per column, in estimated or measured pixels. */
  let totals = [];
  /** itemId -> the height currently counted for it, so a measurement can
   *  replace its estimate without double-counting. */
  let counted = new Map();

  function reset(nextCount) {
    count = nextCount;
    column = new Map();
    totals = Array.from({ length: nextCount }, () => 0);
    counted = new Map();
  }

  function shortest() {
    let best = 0;
    for (let i = 1; i < totals.length; i += 1) {
      if (totals[i] < totals[best]) best = i;
    }
    return best;
  }

  return {
    /**
     * Group `items` into `nextCount` columns, placing any it has not
     * seen before. Returns an array of arrays, in reading order within
     * each column.
     */
    place(items, nextCount, columnWidth) {
      if (nextCount !== count) reset(nextCount);

      for (const item of items) {
        if (column.has(item.id)) continue;
        const target = shortest();
        column.set(item.id, target);
        const estimate = Math.max(1, (columnWidth || 300) * ratioFor(item.url));
        counted.set(item.id, estimate);
        totals[target] += estimate;
      }

      const out = Array.from({ length: nextCount }, () => []);
      for (const item of items) {
        const target = column.get(item.id);
        if (target !== undefined && out[target]) out[target].push(item);
      }
      return out;
    },

    /**
     * A card reports what it actually came out as.
     *
     * ⚠️ ADJUSTS THE TOTAL, NEVER THE COLUMN. This is the line that
     * would re-introduce the migration bug if it ever reassigned.
     */
    measure(id, height) {
      const target = column.get(id);
      if (target === undefined || !(height > 0)) return;
      const previous = counted.get(id) || 0;
      totals[target] += height - previous;
      counted.set(id, height);
    },

    /** Testing seam: the current column totals. */
    totals: () => [...totals],
    /** Testing seam: where a given id was placed. */
    columnOf: (id) => column.get(id),
  };
}
