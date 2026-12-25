import { describe, expect, it, vi } from "vitest";
import { createConnection } from "../../src/main/connection.js";
import { createProtocolHandler } from "../../src/main/app-protocol.js";
import { DROPPED, UNREACHABLE, isConnectionFailure } from "../../src/common/connection.js";

const setup = ({ up = true, network = true } = {}) => {
  const world = { up, network, states: [], timers: [] };
  world.fetch = vi.fn(async () => {
    if (!world.up) throw new Error("net::ERR");
    return new Response(null, { status: 404 });
  });
  world.connection = createConnection({ url: "https://web.test/favicon.ico", fetchImpl: world.fetch, hasNetwork: () => world.network, publish: (s) => world.states.push(s), schedule: (fn, ms) => (world.timers.push({ fn, ms }), world.timers.length), unschedule: () => {} });
  return world;
};

describe("the connection", () => {
  it("stays online when only one request failed", async () => {
    const w = setup();
    expect(await w.connection.check()).toBe(true);
    expect(w.states).toEqual([]);
  });
  it("tells no network from no answer, keeps asking more slowly, and says when it is back", async () => {
    const w = setup({ up: false });
    await w.connection.check();
    for (let i = 0; i < 7; i += 1) await w.timers.at(-1).fn();
    expect(w.states).toEqual(["reconnecting"]);
    expect(w.timers.map((t) => t.ms)).toEqual([1000, 2000, 4000, 8000, 15_000, 30_000, 30_000, 30_000]);
    w.network = false;
    await w.connection.check();
    expect(w.connection.get()).toBe("offline");
    w.network = w.up = true;
    await w.timers.at(-1).fn();
    expect(w.states).toEqual(["reconnecting", "offline", "online"]);
  });
  it("asks once however many requests fail together, and believes any answer", async () => {
    const w = setup({ up: false });
    await Promise.all([w.connection.check(), w.connection.check(), w.connection.check()]);
    expect(w.fetch).toHaveBeenCalledTimes(1);
    w.connection.reached();
    expect(w.connection.get()).toBe("online");
  });
});

describe("requests on a broken connection", () => {
  const config = { webOrigin: "https://web.test", mediaHosts: [] };
  const bytes = (s) => new TextEncoder().encode(s);
  const handle = (fetchImpl, connection, silentMs) => createProtocolHandler({ config, root: "/nowhere", fetchImpl, connection: { check: vi.fn(async () => true), reached: vi.fn(), ...connection }, silentMs });
  const CHAT = { headers: { "x-vercel-ai-ui-message-stream": "v1" } };
  const ask = (path = "/api/chat") => new Request(`http://app${path}`, { method: "POST", body: "{}" });
  /** Sends one word, then breaks (or falls silent until it is given up). */
  const breaking = (headers, silent) => async (_url, { signal }) =>
    new Response(new ReadableStream({
      start(c) {
        c.enqueue(bytes("data: 1\n\n"));
        if (silent) signal.addEventListener("abort", () => c.error(new Error("aborted")));
      },
      pull: (c) => (silent ? new Promise(() => {}) : c.error(new Error("net::ERR_CONNECTION_RESET"))),
    }), headers);

  it("a chat answer that breaks off ends with words, anything else breaks off", async () => {
    const check = vi.fn(async () => false);
    const text = await (await handle(breaking(CHAT), { check })(ask())).text();
    expect(text.startsWith("data: 1\n\n")).toBe(true);
    expect(JSON.parse(text.trim().split("\n\n").at(-1).slice(6))).toEqual({ type: "error", errorText: DROPPED });
    expect(check).toHaveBeenCalled();
    await expect((await handle(breaking({}))(ask("/api/tools/x/run"))).text()).rejects.toThrow();
  });
  it("a silent answer is given up only when HeyOpen doesn't answer either", async () => {
    let up = true;
    const check = vi.fn(async () => up);
    const reading = (await handle(breaking(CHAT, true), { check }, 10)(ask())).text();
    await vi.waitFor(() => expect(check.mock.calls.length).toBeGreaterThan(2));
    up = false;
    expect(await reading).toContain(DROPPED);
  });
  it("a request that is never answered ends too", async () => {
    const never = (_url, { signal }) => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("aborted"))));
    const res = await handle(never, { check: async () => false }, 10)(ask());
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ code: "offline", message: UNREACHABLE, error: UNREACHABLE });
  });
  it("knows its own words again", () => {
    expect(isConnectionFailure(` ${DROPPED} `)).toBe(true);
    expect(isConnectionFailure("Mock Fast is overloaded right now.")).toBe(false);
  });
});
