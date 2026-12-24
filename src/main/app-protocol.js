/**
 * heyopen-app://app — the only origin the window ever loads.
 *
 *   /api/…                the web app's own API (session cookie added here)
 *   /__service/<name>/…   a signed-out call to Studio or an account service
 *   /__transfer           a file to or from an approved storage host
 *   a bundled file        the UI
 *   showcase media        large images that are not bundled, from the website
 *   anything else         index.html: the address is a screen (router.jsx)
 *
 * The UI therefore never talks to another origin and never holds a
 * credential: the session cookie is HttpOnly and stays in this process.
 */
import fs from "node:fs/promises";
import path from "node:path";

export const SCHEME = "heyopen-app";
export const APP_ORIGIN = `${SCHEME}://app`;
export const SCHEME_PRIVILEGES = { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } };

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".wasm": "application/wasm", ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".lottie": "application/zip" };

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "connect-src 'self' data: blob:",
  "frame-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join("; ");

const SERVICES = new Set(["studio", "base", "reward", "card"]);
/** Folders of website media the shared UI shows but the app does not carry. */
const REMOTE_MEDIA = /^\/(tools-hub|tools|models-media|landing|landing-v2|images|xmas|campaign)\/[\w@%+().,~/ -]+\.(png|jpe?g|webp|gif|svg|avif|mp4|webm|mp3|json|lottie)$/i;
/** Never sent on: they describe this window, not the caller, and the backend treats a call without them as a native client. */
const DROPPED_REQUEST_HEADERS = /^(host|origin|referer|cookie|connection|content-length|accept-encoding|sec-.*|proxy-.*|upgrade.*)$/i;
/** Never sent back: cookies stay here, and the body below is already decoded. */
const DROPPED_RESPONSE_HEADERS = /^(set-cookie2?|content-encoding|content-length|transfer-encoding|connection|content-security-policy.*|strict-transport-security|x-frame-options|reporting-endpoints|access-control-.*)$/i;
const BODYLESS = new Set(["GET", "HEAD"]);
export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

const reply = (status, code, message) => Response.json({ code, message }, { status, headers: { "Cache-Control": "no-store" } });

export function forwardHeaders(headers) {
  return Object.fromEntries([...headers].filter(([name]) => !DROPPED_REQUEST_HEADERS.test(name)));
}
export function returnHeaders(headers) {
  const out = new Headers([...headers].filter(([name]) => !DROPPED_RESPONSE_HEADERS.test(name)));
  /* A video can only be skipped through when its length is known. The length of a compressed answer is not that of what we pass on. */
  const length = headers.get("content-length");
  if (length && !headers.get("content-encoding")) out.set("content-length", length);
  return out;
}
/** Is `value` an https address on an approved storage host? */
export function storageTarget(value, hosts) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const ok = hosts.some((h) => (h.startsWith("*.") ? host.endsWith(h.slice(1)) : host === h));
    return url.protocol === "https:" && !url.username && !url.port && ok ? url.href : null;
  } catch {
    return null;
  }
}
/** The bundled file for a path, or null when it would leave `root`. */
export function bundledPath(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const file = path.resolve(root, `.${path.posix.normalize(`/${decoded.replaceAll("\\", "/")}`)}`);
  return file === root || file.startsWith(root + path.sep) ? file : null;
}

/**
 * @param {{ config: object, root: string, fetchImpl: typeof fetch, onError?: Function }} deps
 *   fetchImpl  the app session's fetch, whose cookie jar holds the sign-in
 */
export function createProtocolHandler({ config, root, fetchImpl, onError = () => {} }) {
  async function forward(request, target, { credentials, headers = forwardHeaders(request.headers) }) {
    let body;
    if (!BODYLESS.has(request.method)) {
      if (Number(request.headers.get("content-length") || 0) > MAX_UPLOAD_BYTES) return reply(413, "too_large", "That's too large to send.");
      /* Read in full: the backend refuses a body with no Content-Length. */
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > MAX_UPLOAD_BYTES) return reply(413, "too_large", "That's too large to send.");
      if (bytes.byteLength) body = bytes;
    }
    const abort = new AbortController();
    const stop = () => abort.abort();
    request.signal?.addEventListener("abort", stop, { once: true });
    let upstream;
    try {
      upstream = await fetchImpl(target, { method: request.method, headers, body, credentials, signal: abort.signal, bypassCustomProtocolHandlers: true });
    } catch (err) {
      if (!abort.signal.aborted) onError(err, target);
      return reply(502, "offline", "Could not reach HeyOpen. Check your connection and try again.");
    }
    return new Response(upstream.body && relay(upstream.body, stop), { status: upstream.status, statusText: upstream.statusText, headers: returnHeaders(upstream.headers) });
  }

  async function bundled(pathname) {
    const file = bundledPath(root, pathname);
    if (!file || file === root) return null;
    try {
      const data = await fs.readFile(file);
      const immutable = pathname.startsWith("/assets/");
      return new Response(data, { headers: { "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream", "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache", "X-Content-Type-Options": "nosniff" } });
    } catch {
      return null;
    }
  }
  async function shell() {
    const html = await fs.readFile(path.join(root, "index.html"));
    return new Response(html, { headers: { "Content-Type": MIME[".html"], "Content-Security-Policy": CONTENT_SECURITY_POLICY, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" } });
  }

  return async function handle(request) {
    const url = new URL(request.url);
    if (url.host !== "app") return reply(404, "not_found", "Not found.");
    const { pathname, search } = url;

    if (pathname.startsWith("/api/")) return forward(request, config.webOrigin + pathname + search, { credentials: "include" });

    const service = /^\/__service\/([^/]+)(\/.*)$/.exec(pathname);
    if (service) {
      const base = SERVICES.has(service[1]) ? config[service[1]] : "";
      if (!base) return reply(503, "unconfigured", "This service isn't available right now.");
      return forward(request, base.replace(/\/+$/, "") + service[2] + search, { credentials: "omit" });
    }

    if (pathname === "/__transfer") {
      const target = storageTarget(url.searchParams.get("url"), config.mediaHosts);
      if (!target || !["GET", "PUT"].includes(request.method)) return reply(403, "forbidden", "This address isn't allowed.");
      return forward(request, target, { credentials: "omit" });
    }

    if (!BODYLESS.has(request.method)) return reply(405, "method_not_allowed", "Not allowed.");
    const file = await bundled(pathname);
    if (file && pathname !== "/index.html") return file;
    if (REMOTE_MEDIA.test(decodeURI(pathname)) && !pathname.includes("..")) {
      return forward(request, config.webOrigin + pathname, { credentials: "omit", headers: { accept: "*/*" } });
    }
    /* A missing file must not answer with the page. A screen's address has no extension. */
    if (/\.(js|css|map|woff2?|png|svg|webp|json)$/i.test(pathname)) return reply(404, "not_found", "Not found.");
    return shell();
  };
}

/** Pass a stream through, and stop the backend request when the window stops reading (Stop, a closed chat). */
function relay(body, onCancel) {
  const reader = body.getReader();
  return new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (err) {
        controller.error(err);
      }
    },
    cancel() {
      onCancel();
      return reader.cancel().catch(() => {});
    },
  });
}
