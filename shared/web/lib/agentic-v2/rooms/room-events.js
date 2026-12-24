/**
 * The browser side of a room's live updates (plan §3.6, R9).
 * ------------------------------------------------------------------
 * Reads the BFF's Server-Sent Events with fetch (not EventSource: we pick
 * the resume point, the backoff and the watchdog ourselves, and tests can
 * drive it with a fake fetch). Protocol (lib/agentic-v2/server/room-stream.js):
 *
 *   id/event/data frames   room events; `id` is the Redis stream id
 *   `: hb`                 heartbeat every 15 s
 *   event: resync          the resume point was trimmed: refetch everything
 *   event: ready           caught up (fresh connect or after resync)
 *
 * Resume: every reconnect sends `after=<last id seen>`. A stream that ends
 * cleanly (the server rotates them every few minutes) reconnects at once;
 * a failure backs off 1 s → 30 s. 404 (room gone) and 401 stop for good.
 * No byte for 45 s → the connection is presumed dead and replaced.
 */

import { compareStreamIds } from "./room-state";

export const WATCHDOG_MS = 45_000;
const BACKOFF_START_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;
const CLEAN_RECONNECT_MS = 250;

const defaultSleep = (ms, signal) =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener?.("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

/** Parse complete SSE blocks out of `buffer` → {events, rest}. Comments count as heartbeats. */
export function parseSse(buffer) {
  const events = [];
  const blocks = buffer.split(/\r?\n\r?\n/);
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    if (!block) continue;
    let id = null;
    let event = "message";
    const data = [];
    let comment = false;
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith(":")) {
        comment = true;
        continue;
      }
      const i = line.indexOf(":");
      const field = i === -1 ? line : line.slice(0, i);
      const value = i === -1 ? "" : line.slice(i + 1).replace(/^ /, "");
      if (field === "id") id = value;
      else if (field === "event") event = value;
      else if (field === "data") data.push(value);
    }
    if (!data.length && comment) {
      events.push({ type: "heartbeat" });
      continue;
    }
    if (!data.length && id === null) continue;
    let parsed = {};
    try {
      parsed = data.length ? JSON.parse(data.join("\n")) : {};
    } catch {
      continue;
    }
    events.push({ type: event, id, data: parsed });
  }
  return { events, rest };
}

/**
 * @param {object} opts
 * @param {string} opts.url                    the room's events URL (no query)
 * @param {(ev:{type:string, id:string|null, data:object}) => void} opts.onEvent
 * @param {(status:"connecting"|"live"|"reconnecting"|"gone"|"unauthenticated"|"closed") => void} [opts.onStatus]
 * @param {string|null} [opts.after]           resume point (null = fresh)
 * @param {typeof fetch} [opts.fetch]
 * @param {(ms:number, signal?:AbortSignal) => Promise<void>} [opts.sleep]
 * @param {number} [opts.watchdogMs]
 */
export function createRoomEvents({ url, onEvent, onStatus = () => {}, after = null, fetch: fetchImpl, sleep = defaultSleep, watchdogMs = WATCHDOG_MS, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const doFetch = fetchImpl || ((...a) => globalThis.fetch(...a));
  const stopAll = new AbortController();
  let lastId = after;
  let stopped = false;
  let status = null;
  const setStatus = (s) => {
    if (s === status) return;
    status = s;
    onStatus(s);
  };

  /** Track the newest id seen; replayed turn events are older and never move it back. */
  function remember(id) {
    if (!id) return;
    if (!lastId || compareStreamIds(id, lastId) > 0) lastId = id;
  }

  async function connectOnce() {
    const conn = new AbortController();
    const onStop = () => conn.abort();
    stopAll.signal.addEventListener("abort", onStop, { once: true });
    let timer = null;
    const arm = () => {
      if (timer) clearTimer(timer);
      timer = setTimer(() => conn.abort(), watchdogMs);
    };
    // Fresh connects ignore ids until `ready`: the turn replay that precedes it is older than the resume point.
    let live = lastId !== null;
    try {
      arm();
      const res = await doFetch(lastId ? `${url}?after=${encodeURIComponent(lastId)}` : url, {
        method: "GET",
        headers: { Accept: "text/event-stream" },
        credentials: "include",
        cache: "no-store",
        signal: conn.signal,
      });
      if (res.status === 404) return "gone";
      if (res.status === 401) return "unauthenticated";
      if (!res.ok || !res.body) return "error";
      if (lastId !== null) setStatus("live");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        arm();
        buffer += decoder.decode(value, { stream: true });
        const { events, rest } = parseSse(buffer);
        buffer = rest;
        for (const ev of events) {
          if (ev.type === "heartbeat") continue;
          if (ev.type === "ready" || ev.type === "resync") {
            live = true;
            setStatus("live");
          }
          if (live) remember(ev.id);
          onEvent(ev);
        }
      }
      return "ended";
    } catch {
      return stopped ? "stopped" : "error";
    } finally {
      if (timer) clearTimer(timer);
      stopAll.signal.removeEventListener("abort", onStop);
    }
  }

  async function loop() {
    let delay = BACKOFF_START_MS;
    setStatus("connecting");
    while (!stopped) {
      const outcome = await connectOnce();
      if (stopped) break;
      if (outcome === "gone" || outcome === "unauthenticated") {
        setStatus(outcome);
        return;
      }
      if (outcome === "ended") {
        delay = BACKOFF_START_MS;
        await sleep(CLEAN_RECONNECT_MS, stopAll.signal);
        continue;
      }
      setStatus("reconnecting");
      await sleep(delay, stopAll.signal);
      delay = Math.min(delay * 2, BACKOFF_MAX_MS);
    }
    setStatus("closed");
  }

  const done = loop();

  return {
    /** Stop for good and release the connection. */
    close() {
      if (stopped) return done;
      stopped = true;
      stopAll.abort();
      return done;
    },
    lastId: () => lastId,
    done,
  };
}
