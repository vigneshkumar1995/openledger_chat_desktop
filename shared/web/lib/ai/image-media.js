/**
 * Turning what an image model returned into something the thread can show.
 * ------------------------------------------------------------------
 * The AI SDK labels any bytes it can't recognise "image/png", so a vector
 * model's SVG arrived as data:image/png;base64,<svg…> and drew nothing.
 * SVG is sniffed here, cleaned, and delivered as an image/svg+xml data URL,
 * which the thread only ever puts in an <img> (scripts never run there).
 *
 * A picture the gateway answered with a URL we could not download travels
 * through the SDK as a placeholder (it only accepts base64). It is delivered
 * as that URL only when the URL is on one of our media hosts; a vendor's
 * URL is never shown or stored, so the turn reports the picture as failed.
 */

import { isOurMediaUrl } from "@/lib/media/asset-hosts";

const URL_PLACEHOLDER = "heyopen-image-url:";
const SNIFF_BASE64_CHARS = 2732;
const SVG_TAG = /<svg[\s>/]/i;
const NS = "(?:[\\w.-]+:)?";
const DANGEROUS_NAMES = "script|foreignObject|iframe|embed|object|handler|listener";
const DANGEROUS_ELEMENT = new RegExp(`<${NS}(${DANGEROUS_NAMES})\\b[\\s\\S]*?(?:<\\/${NS}\\1\\s*>|\\/>)`, "gi");
const EVENT_ATTRIBUTE = new RegExp(`\\s${NS}on[a-z]+\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)`, "gi");
const LINK_ATTRIBUTE = new RegExp(`\\s(${NS}href)\\s*=\\s*("([^"]*)"|'([^']*)')`, "gi");
const SAFE_LINK = /^(?:#|data:image\/(?:png|jpeg|gif|webp);)/i;
const STILL_UNSAFE = new RegExp(
  [
    `<\\s*${NS}(?:${DANGEROUS_NAMES})\\b`,
    `\\s${NS}on[a-z]+\\s*=`,
    "javascript:",
    "vbscript:",
    "data:text\\/html",
    `attributeName\\s*=\\s*["']?${NS}href\\b`,
    "<!ENTITY",
  ].join("|"),
  "i",
);
const NAMED_ENTITIES = { colon: ":", tab: "\t", newline: "\n", lpar: "(", rpar: ")", sol: "/", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Character references decoded and tabs/newlines dropped (URL parsing ignores them), so an encoded "javascript:" reads as one. */
function decodedForCheck(text) {
  return text
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));?/gi, (all, hex, dec, name) => {
      const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : null;
      if (code !== null) return code <= 0x10ffff ? String.fromCodePoint(code) : "";
      return NAMED_ENTITIES[name.toLowerCase()] ?? all;
    })
    .replace(/[\t\n\r]/g, "");
}

const fromBase64 = (b64) => Buffer.from(String(b64 || ""), "base64").toString("utf8");
const toBase64 = (text) => Buffer.from(text, "utf8").toString("base64");

/** A stand-in for a picture that is only reachable at `url`; the URL is kept only when it is ours. */
export function imageUrlPlaceholder(url) {
  return toBase64(`${URL_PLACEHOLDER}${isOurMediaUrl(url) ? url : ""}`);
}

const isPlaceholder = (base64) => fromBase64(String(base64 || "").slice(0, 24)).startsWith(URL_PLACEHOLDER);

/** The URL a placeholder stands for, or null for real image bytes. */
export function urlFromPlaceholder(base64) {
  const head = fromBase64(String(base64 || "").slice(0, 8));
  if (!head.startsWith(URL_PLACEHOLDER.slice(0, 6))) return null;
  const text = fromBase64(base64);
  if (!text.startsWith(URL_PLACEHOLDER)) return null;
  const url = text.slice(URL_PLACEHOLDER.length);
  return /^https:\/\//i.test(url) ? url : null;
}

/** Does this base64 hold an SVG document? Markup, never raster bytes, with an <svg> tag near the top. */
export function isSvgBase64(base64) {
  const head = fromBase64(String(base64 || "").slice(0, SNIFF_BASE64_CHARS)).replace(/^\uFEFF/, "").trimStart();
  return head.startsWith("<") && SVG_TAG.test(head);
}

/**
 * The SVG without scripts, embedded documents, event handlers or outside
 * links (namespaced forms included); null when anything unsafe is left,
 * checked again with character references decoded, or it declares entities.
 */
export function sanitizeSvg(svg) {
  const text = String(svg || "");
  if (/<!ENTITY/i.test(text)) return null;
  const cleaned = text
    .replace(DANGEROUS_ELEMENT, "")
    .replace(EVENT_ATTRIBUTE, "")
    .replace(LINK_ATTRIBUTE, (all, _name, _quoted, dq, sq) => (SAFE_LINK.test(decodedForCheck((dq ?? sq ?? "").trim())) ? all : ""));
  return STILL_UNSAFE.test(cleaned) || STILL_UNSAFE.test(decodedForCheck(cleaned)) ? null : cleaned;
}

/**
 * One generated image → the file part to write, or null when there is
 * nothing showable. `{ base64, mediaType }` is what the AI SDK hands back.
 * @returns {{url: string, mediaType: string} | null}
 */
export function deliverableImage(img) {
  const base64 = typeof img?.base64 === "string" ? img.base64 : "";
  if (!base64) return null;
  if (isPlaceholder(base64)) {
    const url = urlFromPlaceholder(base64);
    if (!url || !isOurMediaUrl(url)) return null;
    return { url, mediaType: /\.svg(?:$|\?)/i.test(url) ? "image/svg+xml" : img.mediaType || "image/png" };
  }
  if (isSvgBase64(base64)) {
    const svg = sanitizeSvg(fromBase64(base64));
    return svg ? { url: `data:image/svg+xml;base64,${toBase64(svg)}`, mediaType: "image/svg+xml" } : null;
  }
  const mediaType = img.mediaType || "image/png";
  return { url: `data:${mediaType};base64,${base64}`, mediaType };
}
