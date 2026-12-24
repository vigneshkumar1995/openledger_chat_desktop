/** Small response helpers for the v2 BFF routes — SERVER-ONLY. */

import { safeSentence } from "./safe-sentence";

export function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function fail(status, code, message, extra = {}) {
  return json({ code, message, ...extra }, status);
}

/** Read a cookie from a Request (NextRequest has .cookies; a plain Request doesn't). */
export function readCookie(req, name) {
  const viaNext = req.cookies?.get?.(name)?.value;
  if (viaNext) return viaNext;
  const header = req.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

/** Default cap for a JSON body; routes that carry pictures pass their own. */
export const DEFAULT_JSON_MAX_BYTES = 1024 * 1024;

export class BodyTooLargeError extends Error {
  constructor() {
    super("body too large");
    this.name = "BodyTooLargeError";
  }
}

/**
 * A byte stream read whole, never more than `maxBytes` — counted while
 * reading, so a chunked body (or one with a false Content-Length) is cut
 * off and cancelled rather than buffered whole. `declared` is the sender's
 * Content-Length when there is one: over the cap, nothing is read at all.
 * Throws BodyTooLargeError over the cap; a missing stream is empty.
 *
 * The one capped reader for request bodies and upstream responses alike
 * (there were three, and one skipped the Content-Length check).
 */
export async function readStreamCapped(stream, maxBytes, { declared } = {}) {
  const said = Number(declared);
  if (declared != null && declared !== "" && Number.isFinite(said) && said > maxBytes) throw new BodyTooLargeError();
  if (!stream) return new Uint8Array(0);
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      reader.cancel().catch(() => {});
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** The request body as bytes, never more than `maxBytes` (see readStreamCapped). */
export function readBodyCapped(req, maxBytes) {
  return readStreamCapped(req.body, maxBytes, { declared: req.headers.get("content-length") });
}

const isJsonType = (req) => String(req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase() === "application/json";

/**
 * A JSON body → {ok:true, body} (body null when it isn't valid JSON or
 * isn't sent as application/json), or {ok:false, tooLarge:true} over the cap.
 */
export async function readJsonCapped(req, maxBytes = DEFAULT_JSON_MAX_BYTES) {
  if (!isJsonType(req)) return { ok: true, body: null };
  let bytes;
  try {
    bytes = await readBodyCapped(req, maxBytes);
  } catch (err) {
    if (err instanceof BodyTooLargeError) return { ok: false, tooLarge: true };
    return { ok: true, body: null };
  }
  try {
    return { ok: true, body: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: true, body: null };
  }
}

/** A JSON body (≤ 1 MB, application/json only), or null. */
export async function readJson(req, maxBytes = DEFAULT_JSON_MAX_BYTES) {
  const out = await readJsonCapped(req, maxBytes);
  return out.ok ? out.body : null;
}

/**
 * The harness/Studio error body, reduced to {code, message} (never headers or secrets).
 *
 * ⚠️ `message` IS SAFE TO SHOW, OR NULL. Every caller passes it to the
 * browser (`message || "fixed sentence"`), so a harness traceback, a
 * model id or an internal tool name used to reach the reader verbatim.
 * It now goes through safeSentence, the same check as Studio messages;
 * the callers' fixed sentences take over when it fails.
 */
export async function upstreamError(res) {
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  const detail = body?.detail && typeof body.detail === "object" ? body.detail : body;
  const code = typeof detail?.code === "string" ? detail.code : null;
  const raw =
    typeof detail?.message === "string" ? detail.message : typeof body?.detail === "string" ? body.detail : null;
  return { code, message: safeSentence(raw), body: detail };
}
