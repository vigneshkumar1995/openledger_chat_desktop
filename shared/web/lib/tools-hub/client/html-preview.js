/**
 * Generated HTML runs in its own document, never under this page's policy.
 * ------------------------------------------------------------------
 * A srcdoc frame inherits the page's CSP, so its scripts only ran when
 * stamped with the page's nonce, which handed that nonce to model-written
 * code. Instead the frame loads PREVIEW_FRAME_URL (public/html-preview-frame.html),
 * a static shell with its own policy: inline scripts and styles, data:/blob:
 * images and media, and no network at all (connect-src 'none', no remote
 * scripts, styles, fonts or frames, no form posts). The page posts the
 * generated document to it and the shell writes it in place, so the policy
 * stays in force. The frame is sandboxed to an opaque origin (allow-scripts,
 * never allow-same-origin), and the shell refuses to render anywhere else.
 */

export const PREVIEW_FRAME_URL = "/html-preview-frame.html";

export const PREVIEW_READY = "heyopen-html-preview-ready";
export const PREVIEW_HTML = "heyopen-html-preview";

/** Kept identical to the meta tag in public/html-preview-frame.html (a test checks it). */
export const PREVIEW_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; " +
  "media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";

/** The generated document with the preview policy as the first thing in its head. */
export function withPreviewPolicy(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const meta = doc.createElement("meta");
  meta.setAttribute("http-equiv", "Content-Security-Policy");
  meta.setAttribute("content", PREVIEW_CSP);
  doc.head.prepend(meta);
  const doctype = doc.doctype ? `<!DOCTYPE ${doc.doctype.name}>` : "";
  return `${doctype}${doc.documentElement.outerHTML}`;
}
