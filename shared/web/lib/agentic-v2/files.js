/**
 * Files in a v2 chat (plan §3.3, F10–F14): which uploads are allowed, how
 * big, and what a file chip shows. Pure; shared by the composer and tests.
 * Studio enforces the same limits again at `/files/uploads` and at ingest.
 */

import { friendlyError } from "./friendly-error";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

const MB = 1024 * 1024;

export const FILE_KINDS = {
  document: lazyText({
    maxBytes: 50 * MB,
    mimes: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "text/plain",
      "text/markdown",
      "text/x-markdown",
    ],
    exts: ["pdf", "docx", "pptx", "txt", "md", "markdown"],
    label: msg("agents:lib.files.kind.document", "Document"),
  }),
  spreadsheet: lazyText({
    maxBytes: 20 * MB,
    // application/vnd.ms-excel: what Windows browsers report for a .csv (Studio reads it as CSV too).
    mimes: ["text/csv", "application/csv", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    exts: ["csv", "xlsx"],
    label: msg("agents:lib.files.kind.spreadsheet", "Spreadsheet"),
  }),
  // Before audio: a .webm with a video/* type is a video; plain .webm stays audio.
  video: lazyText({
    maxBytes: 100 * MB,
    mimes: ["video/mp4", "video/quicktime", "video/webm"],
    exts: ["mp4", "m4v", "mov"],
    label: msg("agents:lib.files.kind.video", "Video"),
  }),
  audio: lazyText({
    maxBytes: 25 * MB,
    mimes: ["audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac", "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave", "audio/webm", "audio/ogg", "audio/opus"],
    exts: ["mp3", "m4a", "wav", "webm", "ogg", "oga", "opus"],
    label: msg("agents:lib.files.kind.audio", "Audio"),
  }),
};

export const MAX_FILES_PER_RUN = 10;
export const MAX_FILES_PER_MESSAGE = 5;

/** The composer file input's `accept`. */
export const FILE_ACCEPT = Object.values(FILE_KINDS)
  .flatMap((k) => k.exts.map((e) => `.${e}`))
  .join(",");

/** What the upload screens list as supported (the same list Studio gives). */
export const SUPPORTED_FILES_TEXT = "PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), CSV, TXT, Markdown, MP3, M4A, WAV, OGG, WebM, MP4 and MOV";

/**
 * The file's real extension, lower-case: the part after the LAST dot, only
 * when it looks like an extension. "pdf" (no dot) has none; "a.pdf.exe" is
 * "exe". Only the tail of the name is looked at, however long the name is.
 */
export function fileExt(name) {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(String(name || "").slice(-12));
  return m ? m[1].toLowerCase() : "";
}
const ext = fileExt;

/** Mime for an upload: the browser's when it gave one we know, else from the extension. */
const EXT_MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
};

/** Types a browser gives when it doesn't know: the extension decides. */
const GENERIC_MIMES = new Set(["", "application/octet-stream", "binary/octet-stream"]);

/** {kind, mime} for a File, or null when it isn't a supported document/sheet/audio/video. */
export function classifyFile(file) {
  const e = ext(file?.name);
  const type = String(file?.type || "").split(";")[0].trim().toLowerCase();
  for (const [kind, spec] of Object.entries(FILE_KINDS)) {
    if (type && spec.mimes.includes(type)) {
      // A .csv that Windows calls "vnd.ms-excel" is sent as text/csv (what Studio stores).
      const mime = type === "application/vnd.ms-excel" ? "text/csv" : type;
      return { kind, mime };
    }
  }
  for (const [kind, spec] of Object.entries(FILE_KINDS)) {
    if (spec.exts.includes(e)) {
      // The browser's type is kept only when it is one we know; otherwise the extension's.
      return { kind, mime: EXT_MIME[e] || (GENERIC_MIMES.has(type) ? "application/octet-stream" : type) };
    }
  }
  return null;
}

/** A file name short enough for one line of a notice. */
export function shortName(name, max = 60) {
  const s = String(name || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim() || tx("agents:lib.files.thatFile", "That file");
  if (s.length <= max) return s;
  const e = ext(s);
  const keep = max - 1 - (e ? e.length + 1 : 0);
  return `${s.slice(0, Math.max(8, keep))}…${e ? `.${e}` : ""}`;
}

/** "12.5" for 12.5 MB (whole numbers without the decimal), as Studio writes it. */
export function formatMb(bytes) {
  const mb = Number(bytes) / MB;
  if (!Number.isFinite(mb) || mb <= 0) return "0";
  if (mb < 0.1) return "0.1";
  return mb >= 10 || Number.isInteger(mb) ? String(Math.round(mb)) : String(Math.round(mb * 10) / 10);
}

/** "<name> is larger than <max> MB, the limit for <kind>s (this one is <size> MB)." — one sentence per kind. */
function tooLargeForKind(kind, values) {
  if (kind === "document") return tx("agents:lib.files.tooLarge.document", "{{name}} is larger than {{max}} MB, the limit for documents (this one is {{size}} MB).", values);
  if (kind === "spreadsheet") return tx("agents:lib.files.tooLarge.spreadsheet", "{{name}} is larger than {{max}} MB, the limit for spreadsheets (this one is {{size}} MB).", values);
  if (kind === "audio") return tx("agents:lib.files.tooLarge.audio", "{{name}} is larger than {{max}} MB, the limit for audio files (this one is {{size}} MB).", values);
  return tx("agents:lib.files.tooLarge.video", "{{name}} is larger than {{max}} MB, the limit for videos (this one is {{size}} MB).", values);
}

const thisFile = () => tx("agents:lib.files.thisFile", "This file");
const isEmpty = (name) => tx("agents:lib.files.empty", "{{name}} is empty.", { name });
/** "<name>: <sentence>" — a sentence about a named file. */
const about = (name, sentence) => tx("agents:lib.files.about", "{{name}}: {{sentence}}", { name, sentence });
const heicMessage = () => tx("agents:lib.files.heic", "HEIC photos (the iPhone format) can't be attached yet. Save it as JPEG or PNG, or set the camera to Most Compatible, and try again.");
const supportedFiles = () => SUPPORTED_FILES_TEXT;

/** Tips for formats people try that can't be read, mirroring Studio's wording. */
const UNSUPPORTED_TIPS = {
  doc: msg("agents:lib.files.unsupportedTip.doc", "Old Word files (.doc) can't be read. Save it as .docx or PDF and upload that."),
  xls: msg("agents:lib.files.unsupportedTip.xls", "Old Excel files (.xls) can't be read. Save it as .xlsx or CSV and upload that."),
  ppt: msg("agents:lib.files.unsupportedTip.ppt", "Old PowerPoint files (.ppt) can't be read. Save it as .pptx or PDF and upload that."),
  key: msg("agents:lib.files.unsupportedTip.key", "Keynote files can't be read. Export it as PDF and upload that."),
  pages: msg("agents:lib.files.unsupportedTip.pages", "Pages files can't be read. Export it as PDF or .docx and upload that."),
  numbers: msg("agents:lib.files.unsupportedTip.numbers", "Numbers files can't be read. Export it as .xlsx or CSV and upload that."),
  rtf: msg("agents:lib.files.unsupportedTip.rtf", "RTF files can't be read. Save it as .docx, PDF or TXT and upload that."),
  zip: msg("agents:lib.files.unsupportedTip.zip", "Zip archives can't be read. Upload the files inside it one by one."),
};

/** Why a file can't be attached, or null when it can. */
export function fileProblem(file, { named = true } = {}) {
  const name = named ? shortName(file?.name) : thisFile();
  const c = classifyFile(file);
  if (!c) {
    const e = ext(file?.name);
    if (UNSUPPORTED_TIPS[e]) {
      const tip = tx(UNSUPPORTED_TIPS[e].key, UNSUPPORTED_TIPS[e].defaultValue);
      return named ? about(name, tip) : tip;
    }
    if (!e && GENERIC_MIMES.has(String(file?.type || ""))) {
      return named
        ? tx("agents:lib.files.unknownKindNamed", "We couldn't tell what kind of file {{name}} is. Supported files: {{supported}}.", { name, supported: supportedFiles() })
        : tx("agents:lib.files.unknownKind", "We couldn't tell what kind of file this is. Supported files: {{supported}}.", { supported: supportedFiles() });
    }
    return tx("agents:lib.files.unsupportedType", "{{name}} isn't a supported type. Supported files: {{supported}}.", { name, supported: supportedFiles() });
  }
  const size = Number(file?.size);
  if (!Number.isFinite(size) || size <= 0) return isEmpty(name);
  const max = FILE_KINDS[c.kind].maxBytes;
  if (size > max) return tooLargeForKind(c.kind, { name, max: formatMb(max), size: formatMb(size) });
  return null;
}

// ── pictures ────────────────────────────────────────────────────────────────

/** The biggest picture a message can carry (the BFF's inline cap allows 6 MB of image). */
export const MAX_IMAGE_BYTES = 6 * MB;
const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "bmp", "tif", "tiff", "svg"]);
/** What every chat can send: the BFF accepts these inline, and Studio stores them. */
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);
/** Studio also stores these, so a synced chat can send them. */
const SYNCED_ONLY_IMAGE_TYPES = new Set(["image/avif", "image/bmp"]);
const HEIC_TYPES = new Set(["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"]);
const EXT_IMAGE_TYPE = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif", bmp: "image/bmp", heic: "image/heic", heif: "image/heif" };

/** A picture by its type, or (when the browser gave none, as with HEIC on some phones) by its name. */
export const isImageFile = (file) => {
  const type = String(file?.type || "").toLowerCase();
  if (type.startsWith("image/")) return true;
  return GENERIC_MIMES.has(type) && IMAGE_EXTS.has(ext(file?.name));
};

/** The picture's type: the browser's, else from the extension. */
export function imageType(file) {
  const type = String(file?.type || "").split(";")[0].trim().toLowerCase();
  if (type.startsWith("image/")) return type === "image/jpg" ? "image/jpeg" : type;
  return EXT_IMAGE_TYPE[ext(file?.name)] || "";
}

/** The English (reference); what is shown goes through heicMessage(). */
export const HEIC_MESSAGE = "HEIC photos (the iPhone format) can't be attached yet. Save it as JPEG or PNG, or set the camera to Most Compatible, and try again.";
/** HEIC_MESSAGE about a named picture, in the reader's language. */
export const heicProblem = (name) => about(name, heicMessage());

/** Why a picture can't be attached, or null. `synced`: Studio stores it (AVIF and BMP are fine there). */
export function imageProblem(file, { synced = false, maxBytes = MAX_IMAGE_BYTES } = {}) {
  const name = shortName(file?.name, 60);
  const type = imageType(file);
  const size = Number(file?.size);
  if (HEIC_TYPES.has(type)) return heicProblem(name);
  if (type === "image/svg+xml" || ext(file?.name) === "svg") return about(name, tx("agents:lib.files.svg", "SVG pictures can't be attached. Use a PNG or JPEG."));
  if (!IMAGE_TYPES.has(type) && !(synced && SYNCED_ONLY_IMAGE_TYPES.has(type))) return tx("agents:lib.files.notPicture", "{{name}} isn't a picture we can use. Attach a JPEG, PNG, WebP or GIF.", { name });
  if (!Number.isFinite(size) || size <= 0) return isEmpty(name);
  if (size > maxBytes) return tx("agents:lib.files.tooLarge.picture", "{{name}} is larger than {{max}} MB, the limit for pictures (this one is {{size}} MB).", { name, max: formatMb(maxBytes), size: formatMb(size) });
  return null;
}

// ── content sniffing (first bytes only) ────────────────────────────────────

const SNIFF_BYTES = 1024;
const TEXT_SNIFF_BYTES = 4096;
const latin = (b, at, len) => String.fromCharCode(...b.subarray(at, at + len));
const starts = (b, bytes, at = 0) => bytes.every((x, i) => b[at + i] === x);

/** What the first bytes say a file is (magic numbers only), or null. Mirrors Studio's check. */
export function detectContainer(b) {
  if (!b || !b.length) return null;
  const s4 = latin(b, 0, 4);
  if (starts(b, [0x50, 0x4b, 0x03, 0x04]) || starts(b, [0x50, 0x4b, 0x05, 0x06])) return "zip";
  if (starts(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return "cfb";
  if (starts(b, [0x89, 0x50, 0x4e, 0x47])) return "png";
  if (starts(b, [0xff, 0xd8, 0xff])) return "jpeg";
  if (latin(b, 0, Math.min(b.length, SNIFF_BYTES)).includes("%PDF")) return "pdf";
  if (s4 === "GIF8") return "gif";
  if (s4 === "RIFF" && latin(b, 8, 4) === "WEBP") return "webp";
  if (s4 === "RIFF" && latin(b, 8, 4) === "WAVE") return "wav";
  if (latin(b, 4, 4) === "ftyp") {
    const brand = latin(b, 8, 4);
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) return "heic";
    if (brand === "avif" || brand === "avis") return "avif";
    return "isobmff";
  }
  if (["moov", "mdat", "wide", "free"].includes(latin(b, 4, 4))) return "isobmff";
  if (s4 === "OggS") return "ogg";
  if (s4 === "fLaC") return "flac";
  if (starts(b, [0x1a, 0x45, 0xdf, 0xa3])) return "ebml";
  if (latin(b, 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "mp3";
  if (starts(b, [0x42, 0x4d])) return "bmp";
  if (starts(b, [0x4d, 0x5a])) return "exe";
  if (starts(b, [0x1f, 0x8b]) || s4 === "Rar!" || starts(b, [0x37, 0x7a, 0xbc, 0xaf])) return "archive";
  return null;
}

const DETECTED = {
  pdf: msg("agents:lib.files.detected.pdf", "a PDF"),
  zip: msg("agents:lib.files.detected.zip", "a zip archive"),
  cfb: msg("agents:lib.files.detected.cfb", "an old-style or password-protected Office file"),
  png: msg("agents:lib.files.detected.png", "a PNG picture"),
  jpeg: msg("agents:lib.files.detected.jpeg", "a JPEG picture"),
  gif: msg("agents:lib.files.detected.gif", "a GIF picture"),
  webp: msg("agents:lib.files.detected.webp", "a WebP picture"),
  heic: msg("agents:lib.files.detected.heic", "a HEIC photo"),
  avif: msg("agents:lib.files.detected.avif", "an AVIF picture"),
  bmp: msg("agents:lib.files.detected.bmp", "a BMP picture"),
  wav: msg("agents:lib.files.detected.wav", "a WAV file"),
  ogg: msg("agents:lib.files.detected.ogg", "an OGG file"),
  flac: msg("agents:lib.files.detected.flac", "a FLAC file"),
  ebml: msg("agents:lib.files.detected.ebml", "a WebM file"),
  isobmff: msg("agents:lib.files.detected.isobmff", "an MP4, MOV or M4A file"),
  mp3: msg("agents:lib.files.detected.mp3", "an MP3 file"),
  exe: msg("agents:lib.files.detected.exe", "a program"),
  archive: msg("agents:lib.files.detected.archive", "a compressed archive"),
};

/** Which containers each format's bytes may be. Text formats: no NUL bytes instead. */
const FORMAT_CONTAINERS = {
  pdf: ["pdf"],
  docx: ["zip"],
  pptx: ["zip"],
  xlsx: ["zip"],
  mp3: ["mp3"],
  m4a: ["isobmff"],
  wav: ["wav"],
  webm: ["ebml"],
  ogg: ["ogg"],
  oga: ["ogg"],
  opus: ["ogg"],
  mp4: ["isobmff"],
  m4v: ["isobmff"],
  mov: ["isobmff"],
};
/** What the bytes look like, in words ("a PDF"), or null. */
const detectedWords = (found) => (found && DETECTED[found] ? tx(DETECTED[found].key, DETECTED[found].defaultValue) : null);

const TEXT_FORMATS = new Set(["txt", "md", "markdown", "csv"]);
const MIME_FORMAT = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/x-markdown": "md",
  "text/csv": "csv",
  "application/csv": "csv",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "audio/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/aac": "m4a",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/vnd.wave": "wav",
  "audio/ogg": "ogg",
  "audio/opus": "ogg",
};

/**
 * Why the first bytes don't fit what the file says it is, or null. Pure:
 * `bytes` is the start of the file (a Uint8Array), `info` its classifyFile
 * result. Text files only need to be free of NUL bytes.
 */
export function contentProblem(file, info, bytes, { named = true } = {}) {
  if (!bytes || !info) return null;
  const name = named ? shortName(file?.name) : thisFile();
  if (!bytes.length) return isEmpty(name);
  const format = MIME_FORMAT[info.mime] || ext(file?.name);
  if (TEXT_FORMATS.has(format)) {
    if (bytes.includes(0) && !starts(bytes, [0xff, 0xfe]) && !starts(bytes, [0xfe, 0xff])) {
      const what = detectedWords(detectContainer(bytes));
      return what
        ? tx("agents:lib.files.notTextLooksLike", "{{name}} doesn't look like a text file: it looks like {{what}}. It may be damaged or saved in another format.", { name, what })
        : tx("agents:lib.files.notText", "{{name}} doesn't look like a text file. It may be damaged or saved in another format.", { name });
    }
    return null;
  }
  const allowed = FORMAT_CONTAINERS[format];
  if (!allowed) return null;
  const found = detectContainer(bytes);
  if (found && allowed.includes(found)) return null;
  if (found === "cfb" && format === "pptx") {
    return tx("agents:lib.files.oldPowerPoint", "{{name}} is password-protected or saved in the old PowerPoint format (.ppt). Remove the password, or save it as .pptx, and upload it again.", { name });
  }
  if (found === "cfb" && (format === "docx" || format === "xlsx")) {
    return tx("agents:lib.files.oldOffice", "{{name}} is password-protected or saved in an old Office format (.doc / .xls). Remove the password, or save it as .docx / .xlsx, and upload it again.", { name });
  }
  // QuickTime and MP4 sometimes start with a box we don't list; let Studio decide.
  if (!found && (format === "mov" || format === "mp4" || format === "m4v" || format === "m4a")) return null;
  if (found === "heic") return named ? heicProblem(name) : heicMessage();
  if (found && DETECTED[found]) return tx("agents:lib.files.mismatchLooksLike", "{{name}} doesn't match its type: it looks like {{what}}. Save it in a supported format and try again.", { name, what: detectedWords(found) });
  return tx("agents:lib.files.mismatch", "{{name}} doesn't look like the file type its name says. It may be damaged or saved in another format.", { name });
}

/** Why a picture's first bytes aren't a picture we can use, or null. */
export function imageContentProblem(file, bytes, { synced = false } = {}) {
  if (!bytes) return null;
  const name = shortName(file?.name);
  if (!bytes.length) return isEmpty(name);
  const found = detectContainer(bytes);
  if (found === "heic") return heicProblem(name);
  if (found === "png" || found === "jpeg" || found === "gif" || found === "webp") return null;
  if (synced && (found === "avif" || found === "bmp")) return null;
  if (found && DETECTED[found]) return tx("agents:lib.files.notPictureLooksLike", "{{name}} isn't a picture we can use: it looks like {{what}}. Attach a JPEG, PNG, WebP or GIF.", { name, what: detectedWords(found) });
  return tx("agents:lib.files.notPictureDamaged", "{{name}} doesn't look like a picture. It may be damaged. Attach a JPEG, PNG, WebP or GIF.", { name });
}

/**
 * The first bytes of a File (never the whole file: a 100 MB video costs
 * only this slice). Null when the browser can't slice (then Studio's own
 * check at upload decides).
 */
export async function readHead(file, n = SNIFF_BYTES) {
  try {
    if (typeof file?.slice !== "function") return null;
    const part = file.slice(0, n);
    if (typeof part?.arrayBuffer === "function") return new Uint8Array(await part.arrayBuffer());
    if (typeof FileReader !== "undefined") {
      return await new Promise((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(new Uint8Array(r.result));
        r.onerror = () => resolve(null);
        r.readAsArrayBuffer(part);
      });
    }
  } catch {
    /* unreadable: let the server decide */
  }
  return null;
}

/** fileProblem, then a look at the file's first bytes. */
export async function checkFile(file, opts = {}) {
  const problem = fileProblem(file, opts);
  if (problem) return problem;
  const info = classifyFile(file);
  const format = MIME_FORMAT[info.mime] || ext(file?.name);
  const head = await readHead(file, TEXT_FORMATS.has(format) ? TEXT_SNIFF_BYTES : SNIFF_BYTES);
  return contentProblem(file, info, head, opts);
}

/** imageProblem, then a look at the picture's first bytes (a .jpg that is really HEIC). */
export async function checkImage(file, opts = {}) {
  const problem = imageProblem(file, opts);
  if (problem) return problem;
  return imageContentProblem(file, await readHead(file), opts);
}

/** Same name, size and date: the same file picked twice. */
export const fileKey = (file) => `${String(file?.name || "")}\u0000${Number(file?.size) || 0}\u0000${Number(file?.lastModified) || 0}`;

// ── upload failures ─────────────────────────────────────────────────────────

/** Studio's codes for an upload it refused, whose message is written for the user (kept when it reads as one). */
const PLAIN_UPLOAD_CODES = new Set([
  "unsupported_file",
  "unsupported_image",
  "unsupported_video",
  "file_type_mismatch",
  "password_protected",
  "empty_file",
  "size_mismatch",
  "upload_missing",
  "file_too_large",
  "asset_too_large",
  "file_unreadable",
  "upload_quota",
  "body_too_large",
]);

const looksPlain = (t) => {
  const s = String(t || "").trim();
  return s.length >= 3 && s.length <= 300 && /^[A-Z"'“]/.test(s) && !/[{}<>=`[\]\\|]|\b[45]\d\d\b|_[a-z]/.test(s) && /[.!?]$/.test(s);
};

/**
 * Any upload failure (presign, PUT, complete; image or file) → one plain
 * sentence. `err` may carry {status, code, message, limit_bytes} (an
 * UploadError from the repository) or be a fetch TypeError / AbortError.
 * `named` (default): the sentence names the file; false for a file chip,
 * which shows the name itself.
 */
export function uploadErrorText(err, { name, kind, maxBytes, named = true } = {}) {
  const who = named ? shortName(name) : kind === "image" ? tx("agents:lib.files.thisPicture", "This picture") : thisFile();
  const lead = (sentence) => (named ? about(who, sentence) : sentence);
  const status = typeof err?.status === "number" ? err.status : null;
  const code = typeof err?.code === "string" ? err.code : null;
  const message = typeof err?.message === "string" ? err.message.trim() : "";
  const offline = typeof navigator !== "undefined" && navigator && navigator.onLine === false;
  if (code === "timeout" || err?.name === "TimeoutError") return tx("agents:lib.files.upload.timeout", "{{name}} took too long to upload and was stopped. Check your connection and try again.", { name: who });
  if (err?.name === "AbortError" || code === "aborted") return named ? tx("agents:lib.files.upload.cancelledNamed", "The upload of {{name}} was cancelled.", { name: who }) : tx("agents:lib.files.upload.cancelled", "The upload was cancelled.");
  if (offline || code === "network" || (err?.name === "TypeError" && !status) || status === 0) return tx("agents:lib.files.upload.offline", "{{name}} didn't finish uploading. Check your connection and try again.", { name: who });
  if (PLAIN_UPLOAD_CODES.has(code) && looksPlain(message)) return lead(message);
  if (code === "file_too_large" || code === "asset_too_large" || code === "body_too_large" || status === 413) {
    const limit = Number(err?.limit_bytes) > 0 ? Number(err.limit_bytes) : null;
    const max = limit || maxBytes || (kind && FILE_KINDS[kind]?.maxBytes) || null;
    return max
      ? tx("agents:lib.files.upload.largerThan", "{{name}} is larger than {{max}} MB.", { name: who, max: formatMb(max) })
      : tx("agents:lib.files.upload.tooLarge", "{{name}} is too large to upload.", { name: who });
  }
  if (code === "empty_file") return isEmpty(who);
  if (code === "unsupported_image" || (status === 415 && kind === "image")) return lead(tx("agents:lib.files.upload.unsupportedImage", "This kind of picture isn't supported. Use a JPEG or PNG."));
  if (code === "unsupported_video") return lead(tx("agents:lib.files.upload.unsupportedVideo", "This isn't a video we can use. Upload an MP4, MOV or WebM video."));
  if (code === "file_type_mismatch") return lead(tx("agents:lib.files.upload.typeMismatch", "The contents don't match the file type. It may be damaged or saved in another format."));
  if (code === "password_protected") return lead(tx("agents:lib.files.upload.passwordProtected", "This file is password-protected. Remove the password and upload it again."));
  if (code === "size_mismatch" || code === "upload_missing") return tx("agents:lib.files.upload.incomplete", "{{name}} didn't upload completely. Try again.", { name: who });
  if (code === "file_unreadable") return lead(tx("agents:lib.files.upload.unreadable", "This file couldn't be read."));
  if (code === "unsupported_file" || status === 415) return lead(tx("agents:lib.files.upload.unsupportedFile", "This type of file isn't supported. Supported files: {{supported}}.", { supported: supportedFiles() }));
  if (code === "upload_quota" || status === 429) {
    if (/daily|tomorrow|today/i.test(message)) return tx("agents:lib.files.upload.dailyLimit", "You've reached today's upload limit. Try again tomorrow.");
    if (/unfinished|pending|wait/i.test(message)) return tx("agents:lib.files.upload.pending", "Wait for your other uploads to finish, then try again.");
    return tx("agents:lib.files.upload.busy", "You're uploading a lot right now. Wait a moment and try again.");
  }
  if (status === 401) return tx("agents:lib.files.upload.signedOut", "Sign in again to upload files.");
  if (status === 402) return tx("agents:lib.friendlyError.limit", "You've reached your limit for now. Check your plan or try again later.");
  if (status === 403 && code === "upload_failed") return tx("agents:lib.files.upload.linkExpired", "{{name}} couldn't be uploaded because the upload link expired. Try again.", { name: who });
  if (status === 400 && kind === "image") return lead(tx("agents:lib.files.upload.notPicture", "This isn't a picture we can use. Attach a JPEG, PNG, WebP or GIF."));
  if (status === 400 && looksPlain(message)) return lead(message);
  if (status !== null && status >= 500) return tx("agents:lib.files.upload.serverError", "{{name}} couldn't be uploaded because of a problem on our side. Try again in a moment.", { name: who });
  return named
    ? tx("agents:lib.files.upload.failedNamed", "Could not upload {{name}}. Try again.", { name: who })
    : tx("agents:lib.files.upload.failed", "Could not upload this file. Try again.");
}

export const isFileSettled = (status) => status === "ready" || status === "failed" || status === "deleted";

/** Studio's read warnings (`ocr_failed_pages:3`, `truncated`, …) → one short sentence, or null. */
export function fileWarningText(warnings) {
  const list = Array.isArray(warnings) ? warnings.filter((w) => typeof w === "string") : [];
  const parts = [];
  if (list.some((w) => w.startsWith("ocr_"))) parts.push(tx("agents:lib.files.warning.ocr", "Some pages or pictures couldn't be read."));
  if (list.includes("truncated")) parts.push(tx("agents:lib.files.warning.truncated", "Only the first part was read."));
  return parts.length ? parts.join(" ") : null;
}

export function fileStatusText(f) {
  if (f.status === "uploading") return tx("agents:lib.files.status.uploading", "Uploading…");
  if (f.status === "processing") {
    if (f.kind === "audio") return tx("agents:lib.files.status.transcribing", "Transcribing…");
    return f.kind === "video" ? tx("agents:lib.files.status.watching", "Watching…") : tx("agents:lib.files.status.reading", "Reading…");
  }
  // A chip the composer failed itself already holds a plain sentence.
  if (f.status === "failed" && f.local && f.error) return f.error;
  // Studio's reason is written for people; anything technical becomes the plain fallback.
  if (f.status === "failed") return friendlyError(typeof f.error === "string" ? f.error.slice(0, 300) : f.error, tx("agents:lib.files.status.failed", "Could not read this file."));
  if (f.status === "ready") {
    if (f.kind === "audio" && f.duration_s) return tx("agents:lib.files.status.minutes", "{{count}} min", { count: Math.max(1, Math.round(f.duration_s / 60)) });
    if (f.pages) return tx("agents:lib.files.status.pages", { count: f.pages, defaultValue_one: "{{count}} page", defaultValue_other: "{{count}} pages" });
    return tx("agents:lib.files.status.ready", "Ready");
  }
  return "";
}

export const SLOW_FILE_MESSAGE = "This file is taking too long to read. Remove it and upload it again.";
const slowFileMessage = () => tx("agents:lib.files.slow", "This file is taking too long to read. Remove it and upload it again.");

/**
 * Poll a file until it settles. `getFile(id)` → public file shape.
 * Resolves with the last file seen; `onUpdate` sees every change.
 * Every `intervalMs` at first, then every `slowIntervalMs` after
 * `slowAfterMs` (a long video takes minutes); past `timeoutMs` the chip is
 * failed locally with a plain reason, so it never spins forever.
 */
export async function pollFile(id, getFile, { onUpdate, intervalMs = 2000, slowIntervalMs = 15_000, slowAfterMs = 5 * 60_000, timeoutMs = 45 * 60_000, signal, sleep } = {}) {
  const wait = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const started = Date.now();
  const deadline = started + timeoutMs;
  let last = null;
  for (;;) {
    if (signal?.aborted) return last;
    try {
      const file = await getFile(id);
      if (file && (!last || file.status !== last.status || file.error !== last.error)) onUpdate?.(file);
      last = file || last;
      if (file && isFileSettled(file.status)) return file;
    } catch (err) {
      if (err?.status === 404) {
        const gone = { ...(last || { id }), status: "deleted", error: tx("agents:lib.files.gone", "This file is gone.") };
        onUpdate?.(gone);
        return gone;
      }
      /* transient: keep polling */
    }
    if (Date.now() > deadline) {
      if (signal?.aborted) return last;
      const stuck = { ...(last || { id }), status: "failed", local: true, error: slowFileMessage() };
      onUpdate?.(stuck);
      return stuck;
    }
    await wait(Date.now() - started > slowAfterMs ? slowIntervalMs : intervalMs);
  }
}

/** A run source of kind "file" → a citation row (no URL to open). */
export function fileSourceLabel(src) {
  const loc = src?.loc || {};
  const where =
    loc.page != null
      ? tx("agents:lib.files.source.page", "p.{{page}}", { page: loc.page })
      : loc.sheet
        ? loc.row_from != null
          ? tx("agents:lib.files.source.rows", "{{sheet}} rows {{from}}–{{to}}", { sheet: loc.sheet, from: loc.row_from, to: loc.row_to ?? loc.row_from })
          : loc.sheet
        : loc.t_start != null
          ? mmss(loc.t_start)
          : "";
  return { name: src?.title || src?.name || tx("agents:lib.files.source.file", "File"), where };
}

export function mmss(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}
