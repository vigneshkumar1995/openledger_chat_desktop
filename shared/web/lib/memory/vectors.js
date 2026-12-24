/**
 * Vector helpers — quantization + similarity.
 * ------------------------------------------------------------------
 * Embeddings arrive as float32. We L2-normalize, then quantize to int8
 * (Venice's trick: ~1.4 KB/record and brute-force cosine over a few
 * dozen records is <5 ms, so no ANN index is needed). The int8 array is
 * stored base64-encoded in IndexedDB.
 *
 * With unit-normalized inputs, cosine similarity == dot product, and the
 * int8 dot product divided by (127*127) approximates it closely enough
 * for ranking.
 */

/** L2-normalize a Float32Array in place, returning it. */
export function normalize(vec) {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
  const norm = Math.sqrt(sum) || 1;
  for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  return vec;
}

/**
 * Quantize a (normalized) float vector to int8.
 * @returns {{ q: Int8Array, scale: number }} scale is unused for cosine
 *          but kept for possible dequant/debugging.
 */
export function quantize(vec) {
  let maxAbs = 0;
  for (let i = 0; i < vec.length; i++) {
    const a = Math.abs(vec[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = maxAbs / 127 || 1;
  const q = new Int8Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    q[i] = Math.max(-127, Math.min(127, Math.round(vec[i] / scale)));
  }
  return { q, scale };
}

/** Cosine-ish similarity between two int8 vectors (both from normalized
 *  floats). Returns a value roughly in [-1, 1]; only the ordering matters. */
export function int8Cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb) || 1;
  return dot / denom;
}

/** Int8Array -> base64 string (for IndexedDB storage). */
export function int8ToBase64(q) {
  const bytes = new Uint8Array(q.buffer, q.byteOffset, q.byteLength);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/** base64 string -> Int8Array. */
export function base64ToInt8(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int8Array(bytes.buffer);
}
