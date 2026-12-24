/**
 * Decrypts an E2EE response stream client-side, before assistant-ui's
 * own SSE parser ever sees it.
 * ------------------------------------------------------------------
 * This is the ONLY place the model's reply is ever decrypted — nothing
 * server-side does this, including our own /api/chat route, which only
 * ever relays the ciphertext it got back from the gateway (see
 * handleE2eeCompletion in app/api/chat/route.js).
 *
 * Wired as a `fetch` override on AssistantChatTransport
 * (chat-runtime-provider.jsx) so it only touches E2EE requests — every
 * other model's response passes through this file's `fetch` wrapper
 * unmodified (see isE2eeRequest below).
 */

"use client";

import { decryptIncomingMessage } from "./session";
import { modelStore } from "@/lib/chat/model-store";

function labelFor(id) {
  try {
    return modelStore.getCatalog().find((m) => m.id === id)?.label || id;
  } catch {
    return id;
  }
}

/**
 * UI-message-stream protocol: "data: <json>\n\n" per event, and the
 * chunk shape is {type, id, delta} for a text part — same for every
 * model, encrypted or not. Only the `delta` needs decrypting here.
 * @param {Response} response
 * @param {string} gatewayModelId - which E2EE model's session to decrypt
 *   with (lib/e2ee/session.js is keyed per model, not global).
 */
export function decryptResponseStream(response, gatewayModelId) {
  if (!response.body) return response;

  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  /* ⚠️ THE ANSWER RECORDS ITS E2EE MODEL. The route sends no model
     metadata for an E2EE reply, so the stored answer said nothing about
     where it came from — and Memory could not tell this conversation
     must be skipped (lib/memory/e2ee-guard.js). One metadata chunk,
     before the first text, puts the model on the message. */
  let tagged = false;
  const modelTag = `data: ${JSON.stringify({ type: "message-metadata", messageMetadata: { custom: { model: { id: gatewayModelId, label: labelFor(gatewayModelId) } } } })}\n\n`;

  const transform = new TransformStream({
    async transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      // The last element may be a partial line still arriving — hold it
      // back rather than parse a truncated JSON payload.
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!tagged && /^data: \{.*"type":"text-(start|delta)"/.test(line)) {
          tagged = true;
          controller.enqueue(encoder.encode(modelTag));
        }
        controller.enqueue(encoder.encode(`${await decryptLineIfNeeded(line, gatewayModelId)}\n`));
      }
    },
    flush(controller) {
      if (buffer) controller.enqueue(encoder.encode(buffer));
    },
  });

  return new Response(response.body.pipeThrough(transform), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

export async function decryptLineIfNeeded(line, gatewayModelId) {
  if (!line.startsWith("data: ")) return line;
  const payload = line.slice("data: ".length);
  if (!payload || payload === "[DONE]") return line;

  let parsed;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return line; // not JSON - not ours to touch, pass through as-is
  }

  if (parsed?.type !== "text-delta" || !parsed.delta) return line;
  /* ⚠️ OUR OWN ERROR SENTENCES ARE PLAIN. The route reports failures as
     error chunks now, but a text part it labels as an error (ids ending
     "-error", as it used to send them) is never ciphertext — decrypting
     it turned the real sentence into "[Could not decrypt…]". */
  if (typeof parsed.id === "string" && parsed.id.endsWith("-error")) return line;

  try {
    parsed.delta = await decryptIncomingMessage(gatewayModelId, parsed.delta);
  } catch (err) {
    console.error("[e2ee] Failed to decrypt a response chunk:", err?.message || err);
    parsed.delta = "[Could not decrypt this response.]";
  }
  return `data: ${JSON.stringify(parsed)}`;
}
