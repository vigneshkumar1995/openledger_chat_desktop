/**
 * Is HeyOpen reachable? One answer for every window.
 *
 *   online        the last request got an answer
 *   offline       this computer has no network
 *   reconnecting  there is a network, but HeyOpen doesn't answer
 *
 * One failed request proves nothing, so it only starts a check: a small request
 * of our own. While that fails it is repeated, ever more slowly, until it works.
 */
const RETRY_MS = [1000, 2000, 4000, 8000, 15_000, 30_000];
const PROBE_MS = 8000;

export function createConnection({ url, fetchImpl, hasNetwork, publish = () => {}, schedule = setTimeout, unschedule = clearTimeout }) {
  let state = "online";
  let failures = 0;
  let timer = null;
  let checking = null;

  const set = (next) => {
    if (next === state) return;
    state = next;
    publish(state);
  };
  async function answers() {
    if (!hasNetwork()) return false;
    try {
      const res = await fetchImpl(url, { method: "HEAD", cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(PROBE_MS), bypassCustomProtocolHandlers: true });
      await res.body?.cancel();
      return true; // any answer at all: a refusal is still a connection
    } catch {
      return false;
    }
  }
  function reached() {
    unschedule(timer);
    timer = null;
    failures = 0;
    set("online");
  }
  /** Asks now. Resolves to whether HeyOpen answers. Asking twice at once is asking once. */
  function check() {
    checking ??= answers().then((ok) => {
      checking = null;
      if (ok) {
        reached();
        return true;
      }
      set(hasNetwork() ? "reconnecting" : "offline");
      unschedule(timer);
      timer = schedule(check, RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
      timer?.unref?.();
      failures += 1;
      return false;
    });
    return checking;
  }
  return {
    get: () => state,
    check,
    /** A request got an answer, so there is a connection whatever we thought. */
    reached: () => state !== "online" && reached(),
  };
}
