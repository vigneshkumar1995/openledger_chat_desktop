/**
 * Provider layer
 * ------------------------------------------------------------------
 * Chat, image and video all go through the OpenLedger gateway. The
 * apiKey is the caller's own proxyllm key (signed-in user or per-IP guest).
 *
 * SERVER-ONLY — imported by /api/chat, never by client components.
 */

import { platformHeaders } from "@/lib/http/client-platform";
import { imageUrlPlaceholder } from "./image-media";
import { createOpenAI } from "@ai-sdk/openai";
import { GATEWAY_API_URL, gatewayApiKey } from "./gateway";
import { BodyTooLargeError, readStreamCapped } from "@/lib/agentic-v2/server/http";

/**
 * Header that ties a request to its conversation.
 *
 * LiteLLM records this against each spend log, which is how chat history
 * is read back (GET /proxyllm/spendlogs?conversationId=…). Verified
 * 2026-08-10 against the live gateway: this exact name works, while
 * `x-litellm-trace-id`, `x-session-id` and `x-trace-id` are ignored.
 *
 * A header rather than a body field on purpose — it applies identically
 * to chat, image and video endpoints, and needs no interception of the
 * request body (the AI SDK offers no hook for arbitrary body fields).
 */
export const SESSION_HEADER = "x-litellm-session-id";

/**
 * Free-form labels the gateway stores on the spend log (`metadata.tags`).
 * Council mode uses them so a turn that fans out to N models plus a judge
 * can be told apart from N ordinary chats in the same session — cost is
 * still attributed by API key, the tags only annotate.
 */
export const TAGS_HEADER = "x-litellm-tags";

/** Daily cap the proxy attaches when the plan has a numeric limit. */
export const CHAT_QUOTA_LIMIT_HEADER = "x-chat-quota-limit";
export const CHAT_QUOTA_REMAINING_HEADER = "x-chat-quota-remaining";

/**
 * Allowance from a gateway response, or null when this plan has no cap.
 * @param {Headers} headers
 * @returns {{ limit: number, remaining: number }|null}
 */
export function readChatQuotaHeaders(headers) {
  if (!headers || typeof headers.get !== "function") return null;
  /**
   * ⚠️ THE RAW HEADER IS TESTED FIRST, BECAUSE `Number(null)` IS 0 —
   * NOT NaN. A response carrying no quota header means "this plan has
   * no daily cap", which is what this function documents itself as
   * reporting with `null`. It never did: `Number(headers.get(…))`
   * turned the absence into a perfectly finite 0, the isFinite guard
   * below could not fire, and the client was handed
   * {limit: 0, remaining: 0}.
   *
   * Downstream that is not a harmless zero. guest-limit-store reads a
   * zero cap as a SPENT one for guests and Free accounts (paid plans
   * are exempted by zeroMeansUncapped), so one successful send was
   * followed by "Daily text chat limit reached (0/day)" and every
   * later send — the Send button and Enter alike — was refused.
   *
   * `Number("")` is 0 as well, so an empty value has to take the same
   * exit as a missing one.
   */
  const rawLimit = headers.get(CHAT_QUOTA_LIMIT_HEADER);
  if (rawLimit === null || rawLimit === undefined || String(rawLimit).trim() === "") {
    return null;
  }
  const limit = Number(rawLimit);
  if (!Number.isFinite(limit)) return null;
  /* No equivalent guard here on purpose: a missing `remaining` already
     falls to the same 0 the ternary supplies, and a cap that IS
     advertised with no count left is honestly a spent one. */
  const remaining = Number(headers.get(CHAT_QUOTA_REMAINING_HEADER));
  return { limit, remaining: Number.isFinite(remaining) ? remaining : 0 };
}

/**
 * Signed turn for one user send. Studio counts the first gateway call of it
 * as the chat and lets the later tool-loop calls through.
 */
export const TURN_HEADER = "x-agentic-turn";

/**
 * Headers tying a request to `conversationId` (and optional `tags`), or
 * none when untracked. `platform` "mobile" adds x-client-platform, so the
 * gateway applies its mobile routing and moderation. `turn`, when Studio
 * signed one, is sent on every call of this send.
 */

export function sessionHeaders(conversationId, tags, platform, turn) {
  return {
    ...(conversationId ? { [SESSION_HEADER]: conversationId } : {}),
    ...(Array.isArray(tags) && tags.length ? { [TAGS_HEADER]: tags.join(",") } : {}),
    ...platformHeaders(platform),
    ...(typeof turn === "string" && turn ? { [TURN_HEADER]: turn } : {}),
  };
}

/** Only the Images endpoints — chat, video and audio are never touched. */
function isImagesEndpoint(url) {
  const href = typeof url === "string" ? url : url?.url ?? String(url ?? "");
  return /\/images\/(generations|edits|variations)\b/.test(href);
}

/**
 * Turn an Images response the SDK cannot read into one it can.
 * ------------------------------------------------------------------
 *
 * ⚠️ WHY THIS EXISTS AT ALL — THE SDK DECIDES BY MODEL-ID PREFIX.
 * @ai-sdk/openai keeps a list (`defaultResponseFormatPrefixes`:
 * chatgpt-image-, gpt-image-1, gpt-image-1.5, gpt-image-1-mini,
 * gpt-image-2) of models it believes ALWAYS return base64, and for
 * those it deliberately omits `response_format` from the request.
 * Against OpenAI that is right — their gpt-image-* endpoint returns
 * b64_json and rejects the parameter. We do not call OpenAI: we call
 * LiteLLM, which forwards to whichever provider serves that id, and a
 * provider answering in the Images API's DEFAULT shape sends
 * `data: [{ url }]`. The SDK's schema then rejects it, because
 * `b64_json` is required, not optional:
 *
 *     data: z.array(z.object({ b64_json: z.string(), … }))
 *
 * The throw happens AFTER the picture was generated — measured at ~42s
 * on the reporter's gateway — so the image exists and the reader is
 * shown an error. Worse, the thrown error carries no status code and
 * no recognisable keyword, so lib/chat/provider-error.js cannot
 * classify it and falls through to the generic "couldn't complete this
 * request" sentence.
 *
 * ⚠️ THE REQUEST IS NOT TOUCHED, AND THAT IS THE SAFETY PROPERTY.
 * Forcing `response_format: "b64_json"` would be one line, but it is
 * exactly the parameter OpenAI's own gpt-image-* API rejects — it could
 * turn a slow success into an immediate 400. Rewriting only the
 * RESPONSE cannot change what any model is asked for, so no other
 * image model's behaviour can move.
 *
 * ⚠️ IT IS A NO-OP FOR EVERYTHING ELSE. Non-image endpoints return
 * untouched. An images response that already carries `b64_json` returns
 * untouched. A body that will not parse returns untouched, so the SDK
 * still sees whatever the gateway really sent.
 *
 * ⚠️ NO TIMEOUT ON THE DOWNLOAD, by instruction: how long a host takes
 * is its own affair, and the composer's long-wait notice already
 * explains a silence. If a download fails outright, the ORIGINAL body
 * is returned rather than a substitute — the SDK then raises its own
 * error about the shape, which is the truth, instead of this layer
 * inventing one.
 */
/**
 * The STRUCTURE of an images response, with no content in it.
 *
 * ⚠️ THIS EXISTS BECAUSE THE FAILURE IS OTHERWISE SHAPELESS. A gateway
 * that answers 200 with an image in a field this app does not read
 * produces exactly the same symptom as a model that generated nothing:
 * the SDK parses zero images and throws NoImageGeneratedError ("No
 * image generated."), and every trace of what actually came back is
 * gone. Reported from the field on gemini-2.5-flash-image-edit, where
 * the backend confirmed an image WAS generated.
 *
 * ⚠️ KEYS AND LENGTHS, NEVER A VALUE. An images body carries base64
 * pictures, and some carry signed URLs with credentials in the query
 * string. Printing the body to find a field name would put both in the
 * server log, where they would persist long after the URL expired.
 * Pure and exported so that promise can be tested rather than asserted.
 *
 * @returns {object} a loggable description of the body's shape
 */
export function imageResponseShape(url, body) {
  const shape = {
    endpoint: String(url || "").replace(/^https?:\/\/[^/]+/, "").split("?")[0],
    keys: body && typeof body === "object" ? Object.keys(body).slice(0, 12) : typeof body,
  };

  const describe = (v) => {
    if (Array.isArray(v)) {
      const first = v.find((x) => x && typeof x === "object");
      return `array(${v.length})${first ? ` of {${Object.keys(first).slice(0, 8).join(",")}}` : ""}`;
    }
    if (v && typeof v === "object") return `{${Object.keys(v).slice(0, 8).join(",")}}`;
    return typeof v;
  };

  const data = body?.data;
  if (Array.isArray(data)) {
    shape.dataLength = data.length;
    const first = data.find((x) => x && typeof x === "object");
    if (first) shape.firstItemKeys = Object.keys(first).slice(0, 12);
  }

  /* A sibling of `data` is where a non-standard shape usually hides. */
  for (const key of ["images", "image", "output", "result", "artifacts", "candidates", "error"]) {
    if (body?.[key] == null) continue;
    shape[key] = describe(body[key]);
  }
  return shape;
}

/** Log that shape, and never be the thing that breaks a request. */
function reportUnreadableImageBody(url, body) {
  try {
    console.warn(
      "[gateway] images response carried no readable image. Shape:",
      JSON.stringify(imageResponseShape(url, body)),
    );
  } catch {
    /* diagnostics are never worth a failure */
  }
}

const IMAGE_DOWNLOAD_TIMEOUT_MS = 30_000;
const IMAGE_DOWNLOAD_ATTEMPTS = 2;
/* A generated picture is a few MB (a 4K PNG ~25 MB). Read through the shared
   capped reader: arrayBuffer() buffered whatever the URL sent, all of it, in
   this server's memory (then again as base64). */
export const IMAGE_DOWNLOAD_MAX_BYTES = 32 * 1024 * 1024;

/** The image's bytes, trying twice with a timeout each; null when it can't be fetched or is too large. */
export async function downloadImage(url) {
  for (let attempt = 0; attempt < IMAGE_DOWNLOAD_ATTEMPTS; attempt += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(IMAGE_DOWNLOAD_TIMEOUT_MS) });
      if (!res.ok) {
        res.body?.cancel().catch(() => {});
        continue;
      }
      const bytes = await readStreamCapped(res.body, IMAGE_DOWNLOAD_MAX_BYTES, { declared: res.headers.get("content-length") });
      return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    } catch (err) {
      // Too large is final: a second try would read it all again.
      if (err instanceof BodyTooLargeError) return null;
      /* a timeout or network failure: one more try */
    }
  }
  return null;
}

export async function normaliseImageResponse(url, res) {
  if (!isImagesEndpoint(url) || !res.ok) return res;

  let body;
  try {
    body = await res.clone().json();
  } catch {
    return res; // not JSON; leave it exactly as it came
  }

  const data = body?.data;
  if (!Array.isArray(data) || data.length === 0) {
    reportUnreadableImageBody(url, body);
    return res;
  }
  // Nothing to do when the provider already answered in base64.
  const needsWork = data.some((item) => item && !item.b64_json && typeof item.url === "string");
  const usable = data.some(
    (item) => item && (item.b64_json || typeof item.url === "string"),
  );
  if (!usable) reportUnreadableImageBody(url, body);
  if (!needsWork) return res;

  try {
    const filled = await Promise.all(
      data.map(async (item) => {
        if (!item || item.b64_json || typeof item.url !== "string") return item;
        const bytes = await downloadImage(item.url);
        if (bytes) return { ...item, b64_json: bytes.toString("base64") };
        /* Billed and made, just not fetchable from here. A placeholder keeps the
           SDK going; image-media.js delivers it only from our own hosts and
           otherwise reports a failed picture, so a vendor URL never reaches the reader. */
        console.error("[gateway] could not download a generated image");
        const { url: _vendorUrl, ...rest } = item;
        return { ...rest, b64_json: imageUrlPlaceholder(item.url) };
      }),
    );
    if (filled.some((item) => item && !item.b64_json)) return res;

    console.warn(
      `[gateway] images response had url instead of b64_json; normalised ${filled.length} image(s)`,
    );
    return new Response(JSON.stringify({ ...body, data: filled }), {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  } catch (err) {
    console.error("[gateway] could not normalise image response:", err?.message || err);
    return res;
  }
}

function createGatewayClient(apiKey, conversationId, tags, { allowFallback = true, onChatQuota, platform, turn } = {}) {
  /**
   * ⚠️ ALWAYS INSTALLED NOW, not only when a quota callback is passed.
   * normaliseImageResponse below has to see every image response, and
   * it used to be possible for the hook to be absent entirely.
   */
  const fetchImpl = async (url, init) => {
    const res = await fetch(url, init);
    if (typeof onChatQuota === "function") {
      const quota = readChatQuotaHeaders(res.headers);
      if (quota) onChatQuota(quota);
    }
    return normaliseImageResponse(url, res);
  };
  return createOpenAI({
    baseURL: GATEWAY_API_URL,
    apiKey: gatewayApiKey(apiKey, { allowFallback }),
    headers: sessionHeaders(conversationId, tags, platform, turn),
    fetch: fetchImpl,
  });
}

/**
 * Model ids that require the Responses API instead of Chat Completions.
 *
 * ⚠️ EMPTY SINCE 2026-09-22, ON PURPOSE. The gpt-5.6-* family used to be
 * listed: routed to OpenAI directly, Chat Completions rejected function
 * tools together with reasoning_effort ("use /v1/responses"). Those
 * models now go through OpenRouter (proxy_server_config.yaml), where the
 * Chat Completions path accepts tools + reasoning (verified: tool_calls
 * returned for gpt-5.6-luna / -terra), and the Responses path had a real
 * cost: the gateway's OpenRouter cost passthrough reads `usage.cost` from
 * the Chat Completions stream only, so every gpt-5.6 answer was billed
 * at token price and the ~$0.01 web-search fee was silently dropped.
 * Kept as a list so a future direct-routed model can be added back.
 */
const RESPONSES_API_MODEL_PREFIXES = [];

function needsResponsesApi(modelId) {
  return RESPONSES_API_MODEL_PREFIXES.some((prefix) => modelId.startsWith(prefix));
}

/**
 * Gateway model id -> AI SDK language model.
 * Built per request so each user uses their own proxyllm key.
 * @param {string} modelId
 * @param {string} [apiKey]
 * @param {string} [conversationId] - tags the call for history retrieval
 * @param {{ tags?: string[], platform?: "mobile"|"web", turn?: string }} [opts] - spend-log labels (see TAGS_HEADER), the caller's platform, and the signed turn for this send
 */
export function resolveModel(modelId, apiKey, conversationId, { tags, onChatQuota, platform, turn } = {}) {
  if (typeof modelId !== "string" || !modelId) {
    throw new Error(`Invalid model id "${modelId}".`);
  }
  const client = createGatewayClient(apiKey, conversationId, tags, { onChatQuota, platform, turn });
  return needsResponsesApi(modelId) ? client.responses(modelId) : client.chat(modelId);
}

/**
 * Upstream image model -> AI SDK image model, via the gateway.
 * @param {string} modelName - bare model id (e.g. "gpt-image-2")
 * @param {{ apiKey?: string, conversationId?: string }} [opts]
 */
export function resolveImageModel(modelName, opts = {}) {
  /**
   * ⚠️ THE THIRD ARGUMENT USED TO BE DROPPED HERE. createGatewayClient
   * takes `tags` and puts them in the outbound x-litellm-tags header,
   * but this call passed only two — so a performance mode reached the
   * route, survived every check, and then evaporated one line before
   * the header was built. The picker appeared to work and every image
   * still came from the default vendor.
   */
  // Image calls must use the caller's key. The admin master key skips hasaccess.
  const client = createGatewayClient(opts.apiKey, opts.conversationId, opts.tags, {
    allowFallback: false,
    onChatQuota: opts.onChatQuota,
    platform: opts.platform,
  });
  if (typeof client.image !== "function") {
    throw new Error("Gateway image models are unavailable in this SDK build.");
  }
  return client.image(modelName);
}
