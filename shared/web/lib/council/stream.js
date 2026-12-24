/**
 * Read an AI SDK UI-message stream (what /api/chat and
 * /api/council/judge return) down to its text.
 * ------------------------------------------------------------------
 * The chat surface hands these streams to assistant-ui; Council renders
 * N of them at once in its own columns, so it consumes the SSE directly.
 * Three chunk types matter for a text member: `text-delta` (the answer),
 * `source-url` (a citation — the gateway searched and this is a page it
 * read; see components/chat/source-citations.jsx for where they come
 * from) and `error`. Council members run without client tools, so
 * nothing else in the stream is worth surfacing.
 *
 * IMAGE members add two more: `data-media-progress` (queued → completed,
 * the only feedback during the seconds a model takes to draw) and `file`
 * (the picture itself, a data: URL). Both come from handleImageGeneration
 * in app/api/chat/route.js, which is the same route text members use.
 */

"use client";

import { isContextLimitRefusal } from "@/lib/chat/payload-limit";
import { sseJson } from "@/lib/stream/sse";
import { tx } from "@/lib/i18n/translate";

/**
 * @param {string} url
 * @param {object} body
 * @param {{
 *   signal?: AbortSignal,
 *   onDelta?: (delta: string, text: string) => void,
 *   onSource?: (source: {id: string, url: string, title: string}, sources: object[]) => void,
 *   onFile?: (file: {url: string, mediaType: string}, files: object[]) => void,
 *   onProgress?: (progress: {status: string, progress: number|null}) => void,
 *   onMetadata?: (metadata: object) => void,
 * }} [opts]
 * `errorCode` is the route's `data-error-code` (providerErrorCode), when it sent one.
 * @returns {Promise<{ text: string, error: string|null, errorCode: string|null, sources: {id: string, url: string, title: string}[], files: {url: string, mediaType: string}[] }>}
 */
export async function streamUIText(
  url,
  body,
  { signal, onDelta, onSource, onFile, onProgress, onMetadata } = {},
) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    /**
     * ⚠️ TEXT FIRST, THEN PARSED. `res.json()` discarded the body of
     * every non-JSON failure, which is exactly the shape a proxy sends
     * when it refuses an oversized request: an HTML error page. The
     * reader was left with "Request failed (413)."
     */
    const body = await res.text().catch(() => "");
    let message = "";
    let reason = null;
    try {
      const parsed = JSON.parse(body);
      message = parsed?.error || "";
      reason = typeof parsed?.reason === "string" ? parsed.reason : null;
    } catch {
      /* not JSON — fall through to the status */
    }
    const err = new Error(message || tx("compare:stream.errors.requestFailedStatus", "Request failed ({{status}}).", { status: res.status }));
    /**
     * ⚠️ FLAGGED, NOT ACTED ON, BECAUSE THIS FUNCTION HAS TWO CALLERS.
     * Compare (lib/council/run.js) locks the conversation; the Studio
     * (lib/tools/generation-service.js) has no conversation to lock and
     * reads the message alone, so it is unaffected by this field
     * existing. Deciding here would have changed both.
     */
    err.status = res.status;
    /* The refusal's own `reason` (e.g. a guest's "insufficient" credits),
       so a caller can pick its sentence without matching the prose. */
    err.reason = reason;
    err.contextLimit = isContextLimitRefusal(res.status, body);
    throw err;
  }
  if (!res.body) throw new Error(tx("compare:stream.errors.empty", "Empty response."));

  let text = "";
  let error = null;
  let errorCode = null;
  const sources = [];
  const files = [];
  const seenUrls = new Set();

  const consume = (chunk) => {
    if (chunk?.type === "text-delta" && typeof chunk.delta === "string") {
      text += chunk.delta;
      onDelta?.(chunk.delta, text);
    } else if (chunk?.type === "source-url" && typeof chunk.url === "string" && chunk.url) {
      // One row per page: the gateway emits an annotation per cited
      // sentence, so the same URL can arrive several times.
      if (seenUrls.has(chunk.url)) return;
      seenUrls.add(chunk.url);
      const source = {
        id: chunk.sourceId || chunk.url,
        url: chunk.url,
        title: typeof chunk.title === "string" ? chunk.title.trim() : "",
      };
      sources.push(source);
      onSource?.(source, sources);
    } else if (chunk?.type === "file" && typeof chunk.url === "string" && chunk.url) {
      const file = { url: chunk.url, mediaType: chunk.mediaType || "image/png" };
      files.push(file);
      onFile?.(file, files);
    } else if (chunk?.type === "data-media-progress") {
      const data = chunk.data || {};
      onProgress?.({
        status: data.status || "in_progress",
        progress: typeof data.progress === "number" ? data.progress : null,
      });
    } else if (chunk?.type === "message-metadata" && chunk.messageMetadata && typeof chunk.messageMetadata === "object") {
      // The tool pages' guest preview reads the running guest count from here.
      onMetadata?.(chunk.messageMetadata);
    } else if (chunk?.type === "data-error-code" && typeof chunk.data?.code === "string" && chunk.data.code) {
      /* Written by the route just before the error it classifies; kept on
         the column and its saved row (lib/council/turns.js). */
      errorCode = chunk.data.code;
    } else if (chunk?.type === "error") {
      error = chunk.errorText || tx("compare:stream.errors.incomplete", "The model could not complete this answer.");
    }
  };

  /* No signal passed on purpose: the fetch's own signal already errors
     the body, and that rejection is what tells the caller it was stopped. */
  for await (const chunk of sseJson(res.body)) consume(chunk);

  // No annotations from the provider (OpenAI via OpenRouter sends none):
  // the links the model wrote into its answer are the citations it has.
  // Image members have no prose to scan, so this pass is text-only.
  if (!sources.length && !files.length) {
    for (const link of markdownLinks(text)) {
      if (seenUrls.has(link.url)) continue;
      seenUrls.add(link.url);
      sources.push(link);
      onSource?.(link, sources);
    }
  }

  return { text, error, errorCode, sources, files };
}

const MARKDOWN_LINK = /\[([^\]\n]{1,200})\]\((https?:\/\/[^)\s]+)\)/g;

/** `[title](https://…)` links in markdown, as {id, url, title}, in order. */
export function markdownLinks(markdown) {
  const out = [];
  if (typeof markdown !== "string") return out;
  for (const m of markdown.matchAll(MARKDOWN_LINK)) {
    // A trailing "." or "," inside the parentheses is punctuation, not URL.
    const url = m[2].replace(/[.,;:]+$/, "");
    out.push({ id: url, url, title: m[1].trim() });
  }
  return out;
}
