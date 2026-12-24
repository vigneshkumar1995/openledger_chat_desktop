/**
 * How large a request this application will send.
 * ------------------------------------------------------------------
 * ONE number, read by every layer that can refuse or shrink a request:
 * the browser's resize step (lib/image-resize.js), the reuse of a
 * generated picture (lib/chat/latest-response-media.js) and the server
 * route that forwards to the gateway (app/api/chat/route.js). Three
 * separate constants is how a "50MB limit" becomes a 50MB check in
 * front of a 4MB one.
 *
 * ⚠️ THIS IS OUR CEILING, NOT THE GATEWAY'S, AND THE DIFFERENCE IS THE
 * WHOLE POINT. Measured: a 60MB JSON body reaches /api/chat and parses
 * normally — Next's route handlers impose no limit, next.config sets
 * none, and the repo has no reverse proxy. So the reported
 * "Payload Too Large" did NOT come from here; it came back from the
 * GATEWAY, on the hop our server makes outward (the log line is in
 * formatProviderError, which only ever sees that hop). Raising this
 * number cannot raise the gateway's own cap. What it does is stop us
 * capping quality below what the gateway would accept, and make an
 * over-budget request fail with a sentence instead of a shrug.
 *
 * ⚠️ AND THERE IS A LAYER BELOW THIS REPO. In production the edge
 * forwards /app/* to this app; nginx's default client_max_body_size is
 * 1MB, so a large upload can be refused before our code runs, with an
 * HTML error page rather than anything here. That is an infra change,
 * recorded in the handover doc.
 */

/** 50 MB, per the brief. */
const DEFAULT_MAX_MB = 50;

/**
 * ⚠️ READ AT MODULE LOAD, AND `NEXT_PUBLIC_*` IS INLINED AT BUILD TIME.
 * Changing the env var needs a rebuild, not a restart — the value is
 * baked into the client bundle. Said plainly here because a number that
 * looks configurable and is not is worse than a hard-coded one.
 */
const configured = Number(process.env.NEXT_PUBLIC_MAX_REQUEST_PAYLOAD_MB);

export const MAX_REQUEST_PAYLOAD_MB =
  Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_MAX_MB;

export const MAX_REQUEST_PAYLOAD_BYTES = Math.round(
  MAX_REQUEST_PAYLOAD_MB * 1024 * 1024,
);

/**
 * What base64 costs.
 *
 * ⚠️ A FILE DOES NOT TRAVEL AT ITS FILE SIZE. Every image on the way to
 * /api/chat is a `data:` URL inside JSON, and base64 is 4 bytes per 3 —
 * so a 40MB file is ~53MB on the wire and over a 50MB ceiling that only
 * looked at `file.size`. The budget is enforced in WIRE bytes, and this
 * converts a file size to them.
 */
export const BASE64_OVERHEAD = 4 / 3;

/** Wire bytes a file of this size becomes once base64-encoded. */
export function encodedSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.ceil(n * BASE64_OVERHEAD);
}

/** The largest file that still fits the budget once encoded. */
export function maxFileBytes(budget = MAX_REQUEST_PAYLOAD_BYTES) {
  return Math.floor(budget / BASE64_OVERHEAD);
}

/**
 * ⚠️ TWO HOPS, TWO UNITS, ONE CEILING — and conflating them is the easy
 * mistake here.
 *
 * The browser → /api/chat hop sends every image as a `data:` URL inside
 * JSON, so its cost is the ENCODED size: use `exceedsBudget`, which
 * applies the 4/3. That is the budget the resize step spends.
 *
 * The /api/chat → gateway hop sends the image as RAW bytes in a
 * multipart body (measured: /images/edits arrives with an `image` field
 * holding the PNG itself), so its cost is the decoded size: compare
 * `data.length` to MAX_REQUEST_PAYLOAD_BYTES directly, as
 * oversizedSourceResponse in app/api/chat/route.js does. Running the
 * encoded check there would refuse a 40MB image the outgoing request
 * carries at 40MB, for inflation that hop never pays.
 *
 * Each hop is held to 50MB in the units that hop actually spends.
 */

/** Would a file this size exceed the budget on the wire? */
export function exceedsBudget(bytes, budget = MAX_REQUEST_PAYLOAD_BYTES) {
  return encodedSize(bytes) > budget;
}

/** MB, for a sentence a reader has to understand. */
export function asMb(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "0 MB";
  const mb = n / (1024 * 1024);
  return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`;
}

/**
 * What a reader is told when their file cannot be sent.
 *
 * Names the actual size and the actual ceiling: "too large" alone gives
 * someone no way to know whether to crop, re-export or give up.
 *
 * @param {number} bytes       the file's own size
 * @param {"image"|"video"|"file"} kind
 */
export function oversizedPayloadMessage(bytes, kind = "file") {
  const noun = kind === "image" ? "image" : kind === "video" ? "video" : "file";
  return (
    `That ${noun} is ${asMb(bytes)}, which is over the ${MAX_REQUEST_PAYLOAD_MB} MB ` +
    `limit for a single request. Please use a smaller ${noun}.`
  );
}

/**
 * Decoded byte length of a `data:` URL, read off the text.
 *
 * ⚠️ SO THAT MEASURING ONE COSTS NOTHING. The obvious way to size a
 * data URL is to fetch it and look at the blob — but that decodes the
 * whole picture through the network stack to answer a question the
 * string itself answers: base64 is 4 characters per 3 bytes, minus the
 * padding. A reuse path that fetched every generated image merely to
 * confirm it was small enough would pay that cost on every send.
 *
 * @returns {number} bytes, or 0 if this is not a base64 data URL
 */
export function dataUrlBytes(url) {
  if (typeof url !== "string") return 0;
  const comma = url.indexOf(",");
  if (comma < 0 || !/^data:[^,]*;base64$/i.test(url.slice(0, comma))) return 0;
  const b64 = url.slice(comma + 1);
  if (!b64) return 0;
  let padding = 0;
  if (b64.endsWith("==")) padding = 2;
  else if (b64.endsWith("=")) padding = 1;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}
