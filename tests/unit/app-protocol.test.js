import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CONTENT_SECURITY_POLICY, bundledPath, createProtocolHandler, returnHeaders, storageTarget } from "../../src/main/app-protocol.js";

let root;
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heyopen-"));
  fs.writeFileSync(path.join(root, "index.html"), "<html>shell</html>");
  fs.mkdirSync(path.join(root, "assets"));
  fs.writeFileSync(path.join(root, "assets/a.js"), "1");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const config = { webOrigin: "https://web.test", studio: "https://studio.test/", base: "https://base.test", reward: "", card: "", mediaHosts: ["*.r2.test", "cdn.test"] };
const setup = (respond = () => new Response("ok")) => {
  const fetchImpl = vi.fn(async (...args) => respond(...args));
  return { fetchImpl, handle: createProtocolHandler({ config, root, fetchImpl }) };
};
const at = (p, init) => new Request(`http://app${p}`, init);

describe("API calls", () => {
  it("go to the web origin with the session, and without browser-only headers", async () => {
    const { fetchImpl, handle } = setup();
    await handle(at("/api/chat?x=1", { method: "POST", body: "{}", headers: { "content-type": "application/json", origin: "heyopen-app://app", referer: "x", cookie: "forged=1", "sec-fetch-site": "cross-site" } }));
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://web.test/api/chat?x=1");
    expect(options.credentials).toBe("include");
    expect(Object.keys(options.headers)).toEqual(["content-type"]);
    expect(options.body.byteLength).toBe(2);
  });
  it("never hand cookies back to the window", async () => {
    const { handle } = setup(() => new Response("{}", { headers: { "set-cookie": "ethos_session=secret", "content-type": "application/json", "content-encoding": "gzip" } }));
    const res = await handle(at("/api/auth/session"));
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("content-encoding")).toBeNull();
    expect(res.headers.get("content-type")).toBe("application/json");
  });
  it("answer 502 with a readable message when offline", async () => {
    const { handle } = setup(() => Promise.reject(new Error("ENOTFOUND")));
    const res = await handle(at("/api/models"));
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("offline");
  });
  it("stop the backend request when the window stops reading", async () => {
    let signal;
    const { handle } = setup((_url, options) => {
      signal = options.signal;
      return new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array([1])) }));
    });
    const reader = (await handle(at("/api/chat", { method: "POST", body: "{}" }))).body.getReader();
    await reader.read();
    await reader.cancel();
    expect(signal.aborted).toBe(true);
  });
  it("refuse a body over the limit before reading it", async () => {
    const { fetchImpl, handle } = setup();
    const res = await handle({ url: "http://app/api/x", method: "POST", headers: new Headers({ "content-length": String(300 * 1024 * 1024) }), arrayBuffer: () => Promise.reject(new Error("read")) });
    expect(res.status).toBe(413);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("signed-out service calls", () => {
  it("never carry the session", async () => {
    const { fetchImpl, handle } = setup();
    await handle(at("/__service/studio/feeds?page=1"));
    expect(fetchImpl.mock.calls[0][0]).toBe("https://studio.test/feeds?page=1");
    expect(fetchImpl.mock.calls[0][1].credentials).toBe("omit");
  });
  it.each(["/__service/reward/x", "/__service/webOrigin/x", "/__service/constructor/x"])("refuse %s", async (p) => {
    const { fetchImpl, handle } = setup();
    expect((await handle(at(p))).status).toBe(503);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("file storage", () => {
  it.each([
    ["https://bucket.r2.test/a?sig=1", true],
    ["https://cdn.test/a", true],
    ["http://cdn.test/a", false],
    ["https://evil.test/a", false],
    ["https://cdn.test.evil.test/a", false],
    ["https://xr2.test/a", false],
    ["https://user@cdn.test/a", false],
    ["https://cdn.test:8443/a", false],
    ["file:///etc/passwd", false],
    [null, false],
  ])("%s allowed: %s", (url, ok) => expect(Boolean(storageTarget(url, config.mediaHosts))).toBe(ok));
  it("only reads and uploads", async () => {
    const { handle } = setup();
    expect((await handle(at(`/__transfer?url=${encodeURIComponent("https://cdn.test/a")}`, { method: "DELETE" }))).status).toBe(403);
  });
});

describe("pages and files", () => {
  it("serve the page, with its security policy, for a screen's address", async () => {
    const { handle } = setup();
    const res = await handle(at("/agentic-chat/123"));
    expect(await res.text()).toContain("shell");
    expect(res.headers.get("content-security-policy")).toBe(CONTENT_SECURITY_POLICY);
  });
  it("serve a bundled file, and 404 a missing one", async () => {
    const { handle } = setup();
    expect((await handle(at("/assets/a.js"))).headers.get("content-type")).toContain("javascript");
    expect((await handle(at("/assets/none.js"))).status).toBe(404);
  });
  it("fetch showcase media from the website without the session", async () => {
    const { fetchImpl, handle } = setup();
    await handle(at("/tools-hub/octo.webp"));
    expect(fetchImpl.mock.calls[0][0]).toBe("https://web.test/tools-hub/octo.webp");
    expect(fetchImpl.mock.calls[0][1].credentials).toBe("omit");
  });
  it.each(["/../secret", "/%2e%2e/%2e%2e/etc/passwd", "/..%5c..%5csecret", "/%00"])("never leave the app folder: %s", (p) => {
    const file = bundledPath(root, p);
    expect(file === null || file.startsWith(root)).toBe(true);
  });
  it("answer nothing on another host", async () => {
    const { handle } = setup();
    expect((await handle(new Request("http://other/api/x"))).status).toBe(404);
  });
  it("policy allows no inline or remote script", () => {
    const script = CONTENT_SECURITY_POLICY.split("; ").find((d) => d.startsWith("script-src"));
    expect(script).toBe("script-src 'self' 'wasm-unsafe-eval'");
  });
});

it("tells a player how long a file is, unless it was compressed on the way", () => {
  const video = returnHeaders(new Headers({ "content-length": "100", "content-range": "bytes 0-99/500", "accept-ranges": "bytes", "set-cookie": "a=b" }));
  expect([video.get("content-length"), video.get("content-range"), video.get("set-cookie")]).toEqual(["100", "bytes 0-99/500", null]);
  expect(returnHeaders(new Headers({ "content-length": "100", "content-encoding": "gzip" })).get("content-length")).toBeNull();
});
