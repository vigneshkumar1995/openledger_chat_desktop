"use client";

import { Copy, Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import { tx } from "@/lib/i18n/translate";

export async function copyText(text, toast) {
  try {
    await navigator.clipboard.writeText(text);
    toast?.(tx("common:actions.copied", "Copied"));
  } catch {
    toast?.(tx("tools:result.copyBlocked", "Copying is blocked in this browser. Select the text and copy it instead."));
  }
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export { extensionFor } from "@/lib/tools-hub/client/mime";

export function CopyButton({ text, toast, label, className = "ws-btn ws-btn-sm" }) {
  const { t } = useTranslation("tools");
  return (
    <button type="button" className={className} onClick={() => copyText(text, toast)} disabled={!text}>
      <Copy className="h-4 w-4" aria-hidden /> {label ?? t("common:actions.copy", "Copy")}
    </button>
  );
}

export function DownloadTextButton({ text, name, mime = "text/plain", label }) {
  const { t } = useTranslation("tools");
  return (
    <button type="button" className="ws-btn ws-btn-sm" onClick={() => downloadBlob(new Blob([text], { type: `${mime};charset=utf-8` }), name)} disabled={!text}>
      <Download className="h-4 w-4" aria-hidden /> {label ?? t("common:actions.download", "Download")}
    </button>
  );
}

const ASSET_LINK = /^\/api\/agentic\/v2\/assets\/[^/?#]+$/;

/**
 * A result kept on R2 (`/api/agentic/v2/assets/<id>`) is saved through `?download=1`:
 * the link redirects to R2, and a cross-origin redirect drops the `download` name, so
 * without it the file opened in a tab. With it the signed URL says "attachment".
 * Null for any other link.
 */
export const assetDownloadHref = (url) => (typeof url === "string" && ASSET_LINK.test(url) ? `${url}?download=1` : null);

/** A link to a result file. Other cross-origin files ignore `download`, so they open in a new tab instead. */
export function DownloadLink({ url, name, label: own }) {
  const { t } = useTranslation("tools");
  const label = own ?? t("common:actions.download", "Download");
  const asset = assetDownloadHref(url);
  return asset ? (
    <a className="ws-btn ws-btn-sm" href={asset} download={name}>
      <Download className="h-4 w-4" aria-hidden /> {label}
    </a>
  ) : (
    <a className="ws-btn ws-btn-sm" href={url} download={name} target="_blank" rel="noopener noreferrer">
      <Download className="h-4 w-4" aria-hidden /> {label}
    </a>
  );
}
