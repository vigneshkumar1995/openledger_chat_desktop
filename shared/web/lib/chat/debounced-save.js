/**
 * A debounced write that can be flushed.
 * ------------------------------------------------------------------
 * The thread's persistence waits 400ms after the last change so a
 * streaming answer is not written on every token. Teardown used to
 * clearTimeout() and walk away, which dropped whatever changed in that
 * window (RW3-7). `flush()` runs a pending write immediately instead;
 * with nothing pending it does nothing, so it is safe to call on every
 * cleanup.
 *
 * @param {() => void} fn the write
 * @param {number} ms debounce window
 */
export function createDebouncedSave(fn, ms) {
  let timer = null;
  const run = () => {
    timer = null;
    fn();
  };
  return {
    schedule() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, ms);
    },
    flush() {
      if (!timer) return;
      clearTimeout(timer);
      run();
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
    get pending() {
      return timer !== null;
    },
  };
}
