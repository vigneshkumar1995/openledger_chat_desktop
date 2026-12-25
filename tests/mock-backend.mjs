/**
 * A local stand-in for everything the desktop app talks to: the web app's API,
 * Studio, the account API, Clerk's native API and file storage.
 *
 * It enforces the web app's REAL rules by importing them from shared/web: the
 * cross-site request guard and the upstream allow-list. So a passing test
 * means the desktop client satisfies those, not an imitation of them.
 *
 *   node tests/mock-backend.mjs 4010
 */
import http from "node:http";
import { apiRequestGuard } from "../shared/web/lib/http/api-request-guard.js";
import { COMPARE_MODELS, answerFeature, featureState } from "./mock-features.mjs";
import { upstreamRouteAllowed } from "../shared/web/lib/auth/upstream-routes.js";

const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
export const TOKEN = `${b64({ alg: "HS256" })}.${b64({ email: "test@example.com" })}.c2lnbmF0dXJl`;
export const CLERK_JWT = `${b64({ alg: "RS256" })}.${b64({ sub: "user_1" })}.Y2xlcms5`;
export const CODE = "424242";
const MARKER = "0123456789abcdef0123456789abcdef";
const RUN_ID = "11111111-1111-4111-8111-111111111111";
const THREAD_ID = "22222222-2222-4222-8222-222222222222";

/* The shape of toGatewayModel() in the web app's lib/ai/registry.js. */
const model = (id, label, subscriptionTier = "FREE", kind = "chat") => ({ id, label, provider: "OpenLedger Gateway", external: true, kind, transport: "gateway", providerModel: id, brand: null, vision: false, tools: true, webSearch: false, maxInputTokens: 128000, description: "A model for tests", visibility: null, safetyFilter: null, subscriptionTier, modes: ["lazy", "mid", "boost"], ready: true, inputCostPerToken: 1e-7, outputCostPerToken: 1e-7 });
/* Paid plans don't list free-tier models, so each plan needs one of its own. */
const MODELS = [model("mock-fast", "Mock Fast"), model("mock-pro", "Mock Pro", "PRO"), model("mock-deep", "Mock Deep", "PRO"), model("mock-max", "Mock Max", "ENTERPRISE")];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startMockBackend(port = 0) {
  const seen = []; // every request: { method, path, headers, cookie, bytes }
  const state = { plan: "FREE", offline: false, chatWords: 12, chatDelay: 15, aborted: 0, oauth: "existing", refuseThreads: false, ...featureState() };
  const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
  const thread = (id, title, days, rest = {}) => ({ id, title, last_run_at: ago(days), updated_at: ago(days), pinned: false, archived: false, folder: null, project_id: null, ...rest });
  state.threads = [thread("th-launch", "Launch plan research", 0), thread("th-budget", "Q1 budget comparison", 1, { folder: "Finance" }), thread("th-pinned", "Team offsite ideas", 4, { pinned: true }), thread("th-old", "Competitor notes", 40), thread("th-archived", "Old draft", 60, { archived: true })];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const path = url.pathname;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    seen.push({ method: req.method, path, headers: req.headers, bytes: body.length, body: body.length < 1e5 ? body.toString() : "" });
    const json = (status, data, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(status === 204 ? undefined : JSON.stringify(data));
    };
    const data = () => {
      try {
        return JSON.parse(body.toString() || "{}");
      } catch {
        return {};
      }
    };
    if (state.offline) return req.socket.destroy();
    const signedIn = /(?:^|; )ethos_session=/.test(req.headers.cookie || "");

    // ---- Clerk's native API
    if (path.startsWith("/v1/client")) return clerk({ req, res, url, path, body, json });

    /* Before the generic answers, but never past the guard and allow-list below. */
    const feature = () => state.features && answerFeature({ req, res, url, path, data: data(), state, origin: `http://${req.headers.host}`, signedIn, json });
    if (!path.startsWith("/api/") && (await feature())) return;

    // ---- signed-out calls to Studio and the account API
    if (path === "/studio/proxyllm/guest-session") return json(200, { guest: true, apiKey: "guest-secret", models: MODELS.map((m) => m.id) });
    if (path === "/base/auth/oauth/exchange") return data().id_token === CLERK_JWT ? json(200, { data: { token: TOKEN, user_id: 7, is_new_user: false } }) : json(401, { message: "Unknown identity." });
    if (path.startsWith("/studio/") || path.startsWith("/base/")) return json(200, { data: [] });

    if (!path.startsWith("/api/")) return path.endsWith(".webp") ? (res.writeHead(200, { "content-type": "image/webp" }), res.end("x")) : json(404, {});

    // ---- the web app's API, behind its real guard
    const blocked = apiRequestGuard({ method: req.method, pathname: path, headers: new Headers(req.headers), appOrigins: ["https://www.heyopen.ai"] });
    if (blocked) return json(blocked.status, blocked);

    if (path === "/api/auth/session") {
      if (req.method === "POST") {
        if (data().token !== TOKEN) return json(401, { code: "unauthenticated", message: "Your session has expired. Sign in again." });
        res.setHeader("set-cookie", [`ethos_session=${TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=172800`, `ethos_signed_in=${MARKER}; Path=/; SameSite=Lax; Max-Age=172800`]);
        return json(200, { marker: MARKER });
      }
      if (req.method === "DELETE") {
        res.setHeader("set-cookie", ["ethos_session=; Path=/; HttpOnly; Max-Age=0", "ethos_signed_in=; Path=/; Max-Age=0"]);
        return json(204);
      }
      return json(200, { signedIn, label: signedIn ? "test@example.com" : null });
    }
    if (path === "/api/models") return json(200, { models: state.features ? [...MODELS, ...COMPARE_MODELS] : MODELS, degraded: false });
    if (!path.startsWith("/api/upstream/") && (await feature())) return;
    if (path === "/api/chat") return chat({ req, res });

    const upstream = /^\/api\/upstream\/([a-z]+)(\/.*)$/.exec(path);
    if (upstream) {
      if (!upstreamRouteAllowed(upstream[1], req.method, upstream[2])) return json(404, { code: "not_found" });
      if (!signedIn) return json(401, { code: "unauthenticated", message: "Sign in to continue." });
      if (body.length === 0 && req.headers["transfer-encoding"]) return json(411, { code: "length_required" });
      if (await feature()) return;
      const threads = /^\/agentic\/threads(?:\/([^/]+))?$/.exec(upstream[2]);
      if (threads) return threadsReply({ method: req.method, id: threads[1], url, patch: data(), json });
      return upstreamReply(upstream[2], json);
    }

    if (path === "/api/agentic/v2/config") return json(200, { enabled: true, drivers: { standard: [{ id: "mock-fast", name: "Mock Fast" }], uncensored: [] } });
    if (path === "/api/agentic/v2/allowance") return json(200, { plan: state.plan, images: { used: 0, limit: 10 }, videos: { used: 0, limit: 2 }, chats: { used: 1, limit: 50 }, resets_at: null });
    if (path === "/api/agentic/v2/runs" && req.method === "POST") return json(202, { run_id: RUN_ID, events_url: `/api/agentic/v2/runs/${RUN_ID}/events`, thread_id: THREAD_ID, lane: "standard", engine: "react", persist: true, mode: "synced", harness_version: "mock" });
    if (path === `/api/agentic/v2/runs/${RUN_ID}/events`) return runEvents(res);
    if (path === "/api/agentic/v2/connectors/catalog") return json(200, { connectors: [], kinds: [] });
    if (path === "/api/agentic/v2/notifications/unread") return json(200, { unread: 0 });
    if (path === "/api/agentic/v2/credits-rate") return json(200, { credits_per_usd: 800 });
    if (/^\/api\/tools\/[^/]+\/run$/.test(path)) return toolRun({ res, path });
    if (path === "/api/tools/catalog") return json(200, { total: 0, families: [] });
    return json(200, { data: [], items: [], threads: [], assets: [] });
  });

  function threadsReply({ method, id, url, patch, json }) {
    if (id === "search") {
      const q = (url.searchParams.get("q") || "").toLowerCase();
      return json(200, { results: state.threads.filter((t) => t.title.toLowerCase().includes(q)).map((t) => ({ thread: t, matched: "title", snippet: "" })) });
    }
    if (method === "GET" && !id) return json(200, { threads: state.threads.filter((t) => t.archived === (url.searchParams.get("archived") === "true")), next_cursor: null });
    const at = state.threads.findIndex((t) => t.id === decodeURIComponent(id || ""));
    if (at < 0) return json(404, { code: "not_found" });
    if (method === "GET") return json(200, { thread: state.threads[at], messages: [], turns: [] });
    if (state.refuseThreads) return json(500, { code: "unavailable" });
    if (method === "PATCH") return json(200, { thread: (state.threads[at] = { ...state.threads[at], ...patch }) });
    if (method === "DELETE") return state.threads.splice(at, 1), json(200, { ok: true });
    return json(405, {});
  }
  function upstreamReply(path, json) {
    if (path === "/users/me") return json(200, { data: { id: 7, email: "test@example.com", username: "test" } });
    if (path === "/proxyllm/keys/fetch") return json(200, { key: "server-managed" });
    if (path === "/subscriptions/me") return json(200, { data: { tier: state.plan, is_active: state.plan !== "FREE", name: state.plan } });
    if (path === "/subscriptions/checkout") return json(200, { data: { checkout_url: "https://checkout.stripe.com/c/pay/cs_test_mock" } });
    if (path === "/users/usage") return json(200, { data: { tier: state.plan, spend: 1, max_budget: 500, remaining: 499, credits_per_usd: 800 } });
    if (path === "/feeds/feeds-storages") return json(200, { data: [], total: 0 });
    if (path === "/agentic/souls") return json(200, { souls: [], next_cursor: null, categories: [], trial: [] });
    return json(200, { data: [], items: [], threads: [] });
  }

  /** A tool's answer: lines of JSON. `state.toolDelay` holds it back, to look at a run in progress. */
  async function toolRun({ res, path }) {
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    const send = (event) => res.write(`${JSON.stringify(event)}\n`);
    send({ type: "run", run_id: "run-tool-1" });
    await new Promise((r) => setTimeout(r, state.toolDelay ?? 50));
    if (/image-generator|background-remover/.test(path)) send({ type: "image", url: "/images/cdn/3.png" });
    else for (let i = 0; i < 40; i += 1) send({ type: "delta", text: `Line ${i + 1} of the tool's answer.\n\n` });
    send({ type: "done" });
    return res.end();
  }
  async function chat({ req, res }) {
    res.writeHead(200, { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1", "cache-control": "no-store" });
    let open = true;
    res.on("close", () => {
      if (!res.writableEnded) state.aborted += 1;
      open = false;
    });
    const send = (part) => open && res.write(`data: ${JSON.stringify(part)}\n\n`);
    send({ type: "start", messageId: `answer-${seen.length}` });
    send({ type: "start-step" });
    send({ type: "text-start", id: "t1" });
    for (let i = 1; i <= state.chatWords && open; i += 1) {
      send({ type: "text-delta", id: "t1", delta: `word${i} ` });
      await sleep(state.chatDelay);
    }
    for (const url of state.chatFiles ?? []) send({ type: "file", url, mediaType: url.endsWith(".mp4") ? "video/mp4" : "image/png" });
    for (const part of [{ type: "text-end", id: "t1" }, { type: "finish-step" }, { type: "finish" }]) send(part);
    if (open) {
      res.write("data: [DONE]\n\n");
      res.end();
    }
  }

  async function runEvents(res) {
    res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
    let seq = 0;
    const send = (type, rest = {}) => res.write(`${JSON.stringify({ v: 1, run_id: RUN_ID, seq: ++seq, ts: new Date().toISOString(), type, ...rest })}\n`);
    send("RUN_STARTED", { thread_id: THREAD_ID, lane: "standard", engine: "react", persist: true });
    send("STEP_STARTED", { step: 1 });
    send("TEXT_MESSAGE_START", { message_id: "a1", role: "assistant", phase: "final" });
    for (const word of ["Agent ", "answer ", "from ", "the ", "mock."]) {
      send("TEXT_MESSAGE_CONTENT", { message_id: "a1", delta: word });
      await sleep(state.runDelay ?? 30);
    }
    send("TEXT_MESSAGE_END", { message_id: "a1" });
    send("STEP_FINISHED", { step: 1 });
    send("RUN_FINISHED", { message_id: "a1", answer: "Agent answer from the mock.", sources: [] });
    res.end();
  }

  function clerk({ req, url, path, body, json }) {
    const form = new URLSearchParams(body.toString());
    const native = url.searchParams.get("_is_native") === "1";
    const auth = { authorization: "client-token" };
    const refuse = (code, status = 422) => json(status, { errors: [{ code, message: code }] });
    if (!native || req.headers.origin) return refuse("native_api_required", 400);
    if (path === "/v1/client/sign_ins" && req.method === "POST") {
      if (form.get("strategy")) return json(200, { response: { id: "si_oauth", first_factor_verification: { external_verification_redirect_url: "https://accounts.example.com/authorize" } } }, auth);
      if (form.get("identifier")?.startsWith("new")) return refuse("form_identifier_not_found");
      return json(200, { response: { id: "si_1", supported_first_factors: [{ strategy: "email_code", email_address_id: "idn_1" }] } }, auth);
    }
    if (req.headers.authorization !== "client-token" && path !== "/v1/client/sign_ups") return refuse("signed_out", 401);
    if (path === "/v1/client/sign_ups") return json(200, { response: form.get("transfer") ? { id: "su_1", created_session_id: "sess_1" } : { id: "su_1" } }, auth);
    if (path.endsWith("/prepare_first_factor") || path.endsWith("/prepare_verification")) return json(200, { response: { id: "x" } });
    if (path.endsWith("/attempt_first_factor") || path.endsWith("/attempt_verification")) return form.get("code") === CODE ? json(200, { response: { created_session_id: "sess_1" } }) : refuse("form_code_incorrect");
    if (path === "/v1/client/sign_ins/si_oauth") {
      if (url.searchParams.get("rotating_token_nonce") !== "good-nonce") return refuse("invalid_nonce", 400);
      return json(200, { response: state.oauth === "existing" ? { created_session_id: "sess_1" } : { created_session_id: null, first_factor_verification: { status: "transferable" } } });
    }
    if (path === "/v1/client/sessions/sess_1/tokens") return json(200, { jwt: CLERK_JWT });
    return json(200, { response: {} });
  }

  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  /** The connection breaks: answers under way stop, new requests fail. */
  const cut = () => {
    state.offline = true;
    server.closeAllConnections();
  };
  const restore = () => {
    state.offline = false;
  };
  return { origin, seen, state, cut, restore, close: () => new Promise((r) => (server.closeAllConnections(), server.close(r))) };
}

if (process.argv[1]?.endsWith("mock-backend.mjs")) {
  const { origin } = await startMockBackend(Number(process.argv[2] || 4010));
  console.log(`Mock backend on ${origin}. Sign-in code: ${CODE}`);
}
