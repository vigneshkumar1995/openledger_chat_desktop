/**
 * The mock backend's data for Compare, Souls, Library, Community Feed, Scheduled,
 * Meeting notes, Photo styles, Team chats and Invite. Off until a test sets `state.features`.
 * Shapes follow lib/agentic-v2/agentic-api.js, lib/feed and lib/council in the web app.
 */
import fs from "node:fs";
import { crc32, deflateSync } from "node:zlib";

/** A real picture: `n` decides its shape and colour, so a page of them looks like one. */
const SHAPES = [[960, 640], [640, 960], [800, 800], [1280, 720], [720, 1080]];
function picture(n) {
  const [w, h] = SHAPES[n % SHAPES.length];
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const at = y * (w * 3 + 1) + 1 + x * 3;
    const ring = Math.hypot(x - w * 0.6, y - h * 0.4) < Math.min(w, h) * 0.22;
    rows[at] = ring ? 245 : (60 + n * 47 + (x * 90) / w) % 230;
    rows[at + 1] = ring ? 225 : (90 + n * 29 + (y * 110) / h) % 210;
    rows[at + 2] = ring ? 200 : (130 + n * 61) % 220;
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
const pictures = new Map();
const pictureOf = (n) => pictures.get(n % 40) ?? pictures.set(n % 40, picture(n % 40)).get(n % 40);
const CLIP = fs.readFileSync(new URL("./fixtures/clip.webm", import.meta.url));
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const uuid = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const SOUL_ID = uuid(1);
export const NOTE_ID = uuid(300);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const compareModel = (id, label, kind = "chat") => ({ id, label, provider: label.split(" ")[0], external: true, kind, transport: "gateway", providerModel: id, brand: null, vision: false, tools: true, webSearch: true, capabilities: kind === "image" ? ["text-to-image"] : [], maxInputTokens: 128000, subscriptionTier: "PRO", visibility: "private", modes: ["lazy", "mid", "boost"], ready: true, inputCostPerToken: 1e-7, outputCostPerToken: 1e-7 });
export const COMPARE_MODELS = [compareModel("claude-opus-5", "Claude Opus 5"), compareModel("gemini-2.5-pro", "Gemini 2.5 Pro"), compareModel("grok-4.6", "Grok 4.6"), compareModel("mock-paint", "Mock Paint", "image"), compareModel("mock-draw", "Mock Draw", "image")];

const soul = (n, slug, name, role, category, available = true) => ({ id: uuid(n), slug, name, role, category, available, trial: false, description: `${name} is here to talk.`, bio: `${name} is here to talk.`, image_url: null, starters: [`Hello ${name}`], traits: ["Kind"], good_for: ["Company"], sample_chat: ["Hi", "Hello"], opening_message: `Hi, I'm ${name}.`, abilities: [] });
const SOULS = [soul(1, "emma-english-teacher", "Emma", "English teacher", "Study"), soul(2, "carlos-spanish-tutor", "Carlos", "Spanish tutor", "Study"), soul(3, "jade-wilson-fitness-coach", "Jade", "Fitness coach", "Wellness"), soul(4, "captain-nova", "Nova", "Storyteller", "Fun", false)];

const asset = (n, kind, title, rest = {}) => ({ id: uuid(100 + n), kind, title, prompt: title, source: "generated", status: "ready", lane: "standard", width: 512, height: 512, bytes: 2048, created_at: new Date().toISOString(), ...rest });
/* Website media, which the app serves to itself: a plain http address would be refused, as it should be. */
const feedItem = (_, i) => ({ id: 500 + i, media: i === 1 ? "video" : "image", media_url: `/images/cdn/${i}.${i === 1 ? "mp4" : "png"}`, created_at: new Date(Date.now() - i * 3.6e6).toISOString(), user_id: 1 });

export function featureState() {
  return {
    features: false,
    failFeed: 0,
    failMember: null, // a model id whose answer fails
    assets: [asset(1, "image", "A red fox"), asset(2, "document", "Quarterly plan"), asset(3, "video", "Waves at dusk"), asset(4, "audio", "Theme tune"), asset(5, "image", "Uploaded photo", { source: "upload" })],
    tasks: [{ id: uuid(201), kind: "reminder", title: "Call mum", schedule: { type: "daily", time: "18:00" }, timezone: "UTC", status: "active", next_run_at: new Date(Date.now() + 3.6e6).toISOString() }],
    rooms: [],
    roomMessages: [],
    files: 0,
    shares: [],
    credits: [],
  };
}

/** Answers a request for one of these features, or returns false. */
export async function answerFeature({ req, res, url, path, data, state, origin, signedIn, json }) {
  const { method } = req;
  const ok = (body) => (json(200, body), true);
  const image = (n) => (res.writeHead(200, { "content-type": "image/png" }), res.end(n === undefined ? PIXEL : pictureOf(n)), true);
  /* Players ask for a part of the file; without an answer in kind they cannot seek. */
  const clip = () => {
    const [, from, to] = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "") ?? [];
    const start = Number(from ?? 0);
    const end = to ? Number(to) : CLIP.length - 1;
    res.writeHead(from ? 206 : 200, { "content-type": "video/webm", "accept-ranges": "bytes", "content-length": end - start + 1, ...(from ? { "content-range": `bytes ${start}-${end}/${CLIP.length}` } : {}) });
    return res.end(CLIP.subarray(start, end + 1)), true;
  };
  const number = Number(/(\d+)(?:\.\w+)?$/.exec(path)?.[1] ?? 0);
  if (path.startsWith("/images/cdn/")) return path.endsWith(".mp4") ? clip() : image(number);

  // Souls are public: the app asks Studio directly, without the session.
  const souls = /^\/studio\/public\/agentic\/souls(?:\/([^/]+))?$/.exec(path);
  if (souls?.[1]) {
    const found = SOULS.find((s) => s.slug === souls[1] || s.id === souls[1]);
    return found ? ok({ soul: found }) : (json(404, {}), true);
  }
  if (souls) {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const category = url.searchParams.get("category");
    return ok({ souls: SOULS.filter((s) => (!category || s.category === category) && `${s.name} ${s.role}`.toLowerCase().includes(q)), next_cursor: null, categories: ["Study", "Wellness", "Fun"], trial: [] });
  }
  /* Signed out, the feed goes straight to Studio; signed in, through the web app. */
  if (/^\/(studio|api\/upstream\/studio)\/feeds\/feeds-storages$/.test(path)) {
    if (state.failFeed > 0) return (state.failFeed -= 1), json(500, { message: "down" }), true;
    const page = Number(url.searchParams.get("page") || 1);
    const all = Array.from({ length: 30 }, feedItem);
    return ok({ data: all.slice((page - 1) * 12, page * 12), pagination: { total: 30, currentPage: page, totalPages: 3, hasNextPage: page < 3 } });
  }
  if (!signedIn) return false;

  if (path === "/api/chat" && data.council === "member") return member({ req, res, model: data.model, question: data.messages.at(-1).parts[0].text, state }), true;
  if (path === "/api/council/judge") return stream(res, [{ type: "text-start", id: "j" }, ...`Verdict on ${data.answers.length} answers by ${data.judgeModel}.`.split(" ").map((w) => ({ type: "text-delta", id: "j", delta: `${w} ` })), { type: "text-end", id: "j" }]), true;
  if (path === "/api/media/estimate") return ok({ known: true, price_usd: 0.02, max_price_usd: 0.02, credits: 16, max_credits: 16 });
  if (path === "/api/media/download") return image();

  const up = path.replace("/api/upstream/studio", "");
  if (up === "/users/referral") return ok({ data: { referral_code: "TEST42" } });
  if (up === "/users/credits/history") return ok({ success: true, data: { items: state.credits } });
  if (up === "/proxyllm/usage-history") return ok({ credits_per_usd: 800, next_cursor: null, entries: [["tool", "tool", "ai-image-generator"], ["tool", "tool", "a-tool-long-gone"], ["agentic", "image", null]].map(([product, kind, title], i) => ({ id: `use-${i}`, at: new Date().toISOString(), product, kind, title, messages: 1, credits: 7.5 })) });
  const sharing = /^\/agentic\/threads\/([^/]+)\/share$/.exec(up);
  if (sharing) {
    await new Promise((r) => setTimeout(r, state.shareDelay ?? 0));
    const id = `share${state.shares.length + 1}`;
    const share = { share_id: id, path: `/share/a/${id}`, thread_id: sharing[1], revoked_at: null };
    state.shares.push(share);
    return ok(share);
  }
  if (up === "/agentic/shares") return ok({ shares: state.shares.filter((s) => s.thread_id === url.searchParams.get("thread_id")) });
  if (up.startsWith("/agentic/shares/") && method === "DELETE") {
    state.shares.find((s) => up.endsWith(`/${s.share_id}`)).revoked_at = new Date().toISOString();
    return ok({ ok: true });
  }
  if (up === "/agentic/assets" && method === "GET") {
    const kind = url.searchParams.get("kind");
    const source = url.searchParams.get("source");
    const q = (url.searchParams.get("q") || "").toLowerCase();
    return ok({ assets: state.assets.filter((a) => (!kind || a.kind === kind) && (!source || a.source === source) && a.title.toLowerCase().includes(q)), next_cursor: null });
  }
  if (up === "/agentic/assets/uploads") return ok({ asset_id: uuid(150), upload_url: `${origin}/api/mock-upload`, url: `${origin}/api/mock-upload`, headers: {} });
  if (/^\/agentic\/assets\/[^/]+\/complete$/.test(up)) return ok({ ok: true });
  const removed = /^\/agentic\/assets\/([^/]+)$/.exec(up);
  if (removed && method === "DELETE") return (state.assets = state.assets.filter((a) => a.id !== removed[1])), ok({ ok: true });
  if (up === "/agentic/documents") return ok({ documents: [{ document_id: NOTE_ID, template: "meeting_notes", title: "Monday standup", version: 1, created_at: new Date().toISOString() }] });

  if (path.startsWith("/api/tools/assets/")) return image(number); // the bytes themselves, for copying

  const v2 = path.replace("/api/agentic/v2", "");
  if (v2 === path) return false;
  if (/^\/assets\/[^/]+\/versions$/.test(v2)) return ok({ versions: [] });
  if (/^\/assets\/[^/]+$/.test(v2) && method === "GET") return state.assets.find((a) => v2.endsWith(a.id))?.kind === "video" ? clip() : image(number);
  if (v2 === "/preferences") return ok({ mature_content: false });

  if (v2 === "/tasks" && method === "GET") return ok({ tasks: state.tasks });
  if (v2 === "/tasks") {
    const task = { id: uuid(202 + state.tasks.length), status: "active", next_run_at: new Date(Date.now() + 7.2e6).toISOString(), ...data };
    state.tasks.push(task);
    return ok({ task });
  }
  const task = /^\/tasks\/([^/]+)(\/run)?$/.exec(v2);
  if (task) {
    const at = state.tasks.findIndex((t) => t.id === task[1]);
    if (at < 0) return json(404, {}), true;
    if (method === "DELETE") return state.tasks.splice(at, 1), ok({ ok: true });
    if (method === "PATCH") Object.assign(state.tasks[at], data);
    return ok({ task: state.tasks[at] });
  }

  if (v2 === "/agent-templates") return ok({ templates: [] });
  if (v2 === "/agent-models") return ok({ models: [] });
  if (v2 === "/rooms" && method === "GET") return ok({ rooms: state.rooms });
  if (v2 === "/rooms") {
    const room = { id: uuid(400 + state.rooms.length), title: data.title || "New team chat", unread: 0, lane: "standard", members: [], updated_at: new Date().toISOString() };
    state.rooms.push(room);
    return ok({ room });
  }
  const room = /^\/rooms\/([^/]+)(?:\/([^/]+))?$/.exec(v2);
  if (room) {
    const found = state.rooms.find((r) => r.id === room[1]);
    if (!found) return json(404, {}), true;
    if (!room[2]) return ok({ room: found });
    if (room[2] === "events") return res.writeHead(200, { "content-type": "text/event-stream" }), res.write(": hello\n\n"), true;
    if (room[2] === "messages" && method === "POST") {
      const message = { id: uuid(900 + state.roomMessages.length), room_id: found.id, seq: state.roomMessages.length + 1, author_type: "user", author_id: "7", text: data.text, status: "complete", created_at: new Date().toISOString() };
      state.roomMessages.push(message);
      return ok({ message, turns: [] });
    }
    if (room[2] === "messages") return ok({ messages: state.roomMessages, next: null });
    return ok({ members: [], tasks: [] });
  }
  return false;
}

async function stream(res, parts, delay = 10) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
  for (const part of [{ type: "start" }, ...parts, { type: "finish" }]) {
    if (res.destroyed) return;
    res.write(`data: ${JSON.stringify(part)}\n\n`);
    await sleep(delay);
  }
  res.end("data: [DONE]\n\n");
}
function member({ req, res, model, question, state }) {
  res.on("close", () => res.writableEnded || (state.aborted += 1));
  if (state.failMember === model) return stream(res, [{ type: "error", errorText: "This model is busy." }]);
  if (COMPARE_MODELS.find((m) => m.id === model)?.kind === "image") return stream(res, [{ type: "file", url: `data:image/png;base64,${PIXEL.toString("base64")}`, mediaType: "image/png" }, { type: "text-start", id: "a" }, { type: "text-delta", id: "a", delta: "Here is your picture." }, { type: "text-end", id: "a" }]);
  const words = [...`${model} says yes to: ${question}`.split(" "), ...Array.from({ length: state.memberWords ?? 0 }, (_, i) => `more${i}`)];
  return stream(res, [{ type: "text-start", id: "a" }, ...words.map((w) => ({ type: "text-delta", id: "a", delta: `${w} ` })), { type: "text-end", id: "a" }], state.memberWords ? 25 : 10);
}
