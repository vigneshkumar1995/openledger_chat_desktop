const EXT = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/webm": "webm",
});

/** A safe file extension for a MIME type. */
export const extensionFor = (mime, fallback = "bin") => EXT[mime] ?? (String(mime || "").split("/")[1] || fallback).replace(/[^a-z0-9]/gi, "");
