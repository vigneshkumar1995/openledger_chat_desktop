"use client";

const urls = new WeakMap();

/** A stable preview URL for a picked File (one per file, made on first use). */
export function objectUrl(file) {
  if (!file || typeof URL.createObjectURL !== "function") return null;
  if (!urls.has(file)) urls.set(file, URL.createObjectURL(file));
  return urls.get(file);
}

export function releaseObjectUrl(file) {
  const url = file ? urls.get(file) : null;
  if (!url) return;
  URL.revokeObjectURL(url);
  urls.delete(file);
}
