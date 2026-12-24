/**
 * SHA-256 helper shared across the chat layer.
 * ------------------------------------------------------------------
 * Browser-only (Web Crypto). Extracted from lib/chat/share-key.js so the
 * conversation store (content-addressed image blobs) and the share layer
 * (idempotent upload keys) fingerprint bytes the exact same way — a
 * stored image and a shared image must produce the same digest.
 */

"use client";

/**
 * Hex SHA-256 of a Blob or ArrayBuffer, truncated to `length` hex chars.
 *
 * 32 hex chars (~128 bits) is far past any collision risk for the
 * volumes here and stays a tidy id.
 *
 * @param {Blob | ArrayBuffer | ArrayBufferView} input
 * @param {number} [length=32]
 * @returns {Promise<string>}
 */
export async function sha256Hex(input, length = 32) {
  let buffer;
  if (typeof Blob !== "undefined" && input instanceof Blob) {
    // Safari < 14 and jsdom lack Blob.arrayBuffer().
    buffer = typeof input.arrayBuffer === "function"
      ? await input.arrayBuffer()
      : await blobToArrayBuffer(input);
  } else if (ArrayBuffer.isView(input)) {
    buffer = input.buffer.slice(
      input.byteOffset,
      input.byteOffset + input.byteLength,
    );
  } else {
    buffer = input;
  }

  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, length);
}

function blobToArrayBuffer(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}
