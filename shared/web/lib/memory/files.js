/**
 * Phase 3: turn an uploaded File into plain text, then into overlapping
 * chunks ready to embed.
 * ------------------------------------------------------------------
 * Parsing is 100% client-side (unpdf ships PDF.js without a separate
 * worker asset, so it runs fine in the browser bundle) — no file content
 * ever reaches the server except as individual chunk strings sent to the
 * transient /api/memory/embed endpoint, same as every other memory text.
 */

"use client";

import { getDocumentProxy, extractText } from "unpdf";
import { tx } from "@/lib/i18n/translate";
import {
  ACCEPTED_FILE_EXTENSIONS,
  FILE_CHUNK_SIZE,
  FILE_CHUNK_OVERLAP,
} from "./constants";

const PLAIN_TEXT_EXTENSIONS = new Set(["txt", "md"]);

export function fileExt(name) {
  const match = /\.([a-z0-9]+)$/i.exec(name || "");
  return match ? match[1].toLowerCase() : "";
}

export function isSupportedFile(file) {
  return ACCEPTED_FILE_EXTENSIONS.includes(fileExt(file?.name));
}

/** Extract plain text from a PDF, .txt, or .md File/Blob. */
export async function extractFileText(file) {
  const ext = fileExt(file.name);
  if (ext === "pdf") {
    const buffer = new Uint8Array(await file.arrayBuffer());
    const pdf = await getDocumentProxy(buffer);
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  if (PLAIN_TEXT_EXTENSIONS.has(ext)) {
    return file.text();
  }
  throw new Error(tx("chat:memory.errors.unsupportedFile", "Unsupported file type. Upload a PDF, .txt, or .md file."));
}

/**
 * Split text into overlapping, whitespace-aware chunks.
 * @param {string} text
 * @param {number} [size]
 * @param {number} [overlap]
 * @returns {string[]}
 */
export function chunkText(text, size = FILE_CHUNK_SIZE, overlap = FILE_CHUNK_OVERLAP) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];

  // Snapping `end` back to a word boundary must never erase more than the
  // first half of the chunk, otherwise `end - overlap` can land at or
  // before the previous `start` and the loop stalls. This keeps every
  // step advancing by at least size/2 - overlap characters.
  const minEndOffset = Math.floor(size / 2);
  const safeOverlap = Math.min(overlap, minEndOffset - 1);

  const chunks = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + size, clean.length);
    if (end < clean.length) {
      const lastSpace = clean.lastIndexOf(" ", end);
      if (lastSpace > start + minEndOffset) end = lastSpace;
    }
    const chunk = clean.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= clean.length) break;
    start = end - safeOverlap;
  }
  return chunks;
}
