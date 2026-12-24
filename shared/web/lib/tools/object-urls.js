/**
 * Blob URLs created by the Tools canvas, and when they are released.
 * ------------------------------------------------------------------
 * Every upload and every recording calls URL.createObjectURL, and each
 * one pins its Blob in memory until it is revoked. Nothing revoked them,
 * so a session spent trying tools held every file it had ever opened.
 *
 * ⚠️ REVOKED ON UNMOUNT, DELIBERATELY NOT ON REPLACE. Revoking the old
 * URL when a new file is picked is the obvious thing and it is wrong
 * here: handleGenerate copies `inputImage` into the generation it
 * appends, so the SAME blob URL is displayed by every past result card
 * that used it. Freeing it on replace would blank those cards. Holding
 * them for the life of the page and releasing the lot on the way out is
 * the version that cannot break what is already on screen.
 *
 * ⚠️ MODULE SCOPE IS PER TAB. That is the right lifetime here — there
 * is one canvas per tab — but it is not a cache: nothing may read this
 * set back, and the only consumer is the unmount cleanup.
 */

const tracked = new Set();

/** createObjectURL, with the result remembered for cleanup. */
export function createTrackedObjectUrl(blob) {
  const url = URL.createObjectURL(blob);
  tracked.add(url);
  return url;
}

/** Release every URL this module handed out. Safe to call twice. */
export function revokeTrackedObjectUrls() {
  for (const url of tracked) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* already gone, or a browser that disagrees — nothing to do */
    }
  }
  tracked.clear();
}
