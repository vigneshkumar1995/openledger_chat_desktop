/**
 * Copy a request the reader sent.
 * ------------------------------------------------------------------
 * The mirror of CopyAnswer (answer-actions.jsx) for the other side of
 * the conversation, and it borrows that file's ACTION_BUTTON and
 * FEEDBACK_MS rather than restating them — one gesture should not end
 * up with two designs or two timings.
 *
 * ⚠️ ALWAYS VISIBLE, NOT HOVER-REVEALED. The assistant's action row
 * made this decision already and wrote down why: hover-only
 * (`opacity-0 group-hover:opacity-100`) hides a control ENTIRELY on
 * touch, where there is no hover to reveal it with. A request's copy
 * button is reachable the same way the answer's is.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ACTION_BUTTON, FEEDBACK_MS } from "./answer-actions";
import { copyableRequest } from "@/lib/chat/copyable-request";

/**
 * Can this browser put a picture on the clipboard?
 *
 * ⚠️ FEATURE-DETECTED, NOT ASSUMED. `navigator.clipboard.write` and
 * `ClipboardItem` are a different capability from `writeText` and are
 * missing or restricted in browsers that have had writeText for years.
 * A button offered where the write cannot happen is worse than no
 * button: it gives the same silent non-result as a failed copy.
 */
function canCopyImages() {
  return (
    typeof window !== "undefined" &&
    typeof window.ClipboardItem === "function" &&
    typeof navigator?.clipboard?.write === "function"
  );
}

/**
 * Put an image on the clipboard.
 *
 * ⚠️ PNG, WHATEVER ARRIVED. Chrome accepts only `image/png` in a
 * ClipboardItem — hand it a JPEG blob and the write fails, silently,
 * exactly like a copy that did nothing. A non-PNG is therefore
 * re-encoded through a canvas first. (A data: URL is same-origin and
 * needs no network for this.)
 */
async function copyImageToClipboard(url) {
  const blob = await (await fetch(url)).blob();
  const png = blob.type === "image/png" ? blob : await toPngBlob(blob);
  if (!png) return false;
  await navigator.clipboard.write([new window.ClipboardItem({ "image/png": png })]);
  return true;
}

function toPngBlob(blob) {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        canvas.getContext("2d").drawImage(img, 0, 0);
        canvas.toBlob((out) => {
          URL.revokeObjectURL(objectUrl);
          resolve(out || null);
        }, "image/png");
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

/**
 * @param {object} props
 * @param {string} [props.text]          the request's words
 * @param {Array<object>} [props.attachments] whatever was sent with it
 * @param {string} [props.className]     extra classes on the row
 */
export function CopyRequest({ text, attachments, className = "" }) {
  const { t } = useTranslation("chat");
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const payload = copyableRequest({ text, attachments });
  const kind = payload?.kind ?? null;
  const value = payload?.kind === "text" ? payload.text : payload?.url ?? null;

  const copy = useCallback(() => {
    if (!value) return;
    const done = () => {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), FEEDBACK_MS);
    };
    const write =
      kind === "text"
        ? navigator.clipboard.writeText(value)
        : copyImageToClipboard(value);

    Promise.resolve(write)
      .then((ok) => {
        /* copyImageToClipboard resolves false when the re-encode failed;
           writeText resolves undefined, which is success. */
        if (ok !== false) done();
      })
      .catch(() => {
        /* Denied clipboard, or a browser that refused the image. The
           request is still on screen and still selectable; claiming
           "Copied" here would be a lie the reader acts on. */
      });
  }, [kind, value]);

  /* Nothing to copy, or a browser that cannot take the only thing there
     is — see canCopyImages. */
  if (!payload) return null;
  if (payload.kind === "image" && !canCopyImages()) return null;

  const label = copied
    ? t("common:actions.copied", "Copied")
    : payload.kind === "image"
      ? t("request.copyImage", "Copy image")
      : t("request.copyRequest", "Copy request");

  return (
    <div className={`flex items-center justify-end text-muted ${className}`}>
      <button
        type="button"
        onClick={copy}
        aria-label={label}
        title={label}
        data-copy-request="true"
        className={ACTION_BUTTON}
      >
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      </button>
    </div>
  );
}
