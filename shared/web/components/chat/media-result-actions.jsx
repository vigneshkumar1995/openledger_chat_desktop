/**
 * Actions ON a generated image or video — in the message's action row,
 * beside the media rather than on top of it.
 * ------------------------------------------------------------------
 *   image   copy · download · external share · share to community
 *   video          download · external share · share to community
 *
 * ⚠️ ALL OF THEM DISAPPEAR WHEN THE MEDIA WILL NOT LOAD (Copy too). Downloading,
 * sharing and publishing all fetch the same bytes the player just failed
 * to fetch, so over a "this video is no longer available" notice they
 * were three buttons that could only fail. Regenerate is left alone — it
 * is the one action that still works, and it is what the reader wants.
 *
 * ⚠️ THIS USED TO BE AN OVERLAY (media-overlay-actions.jsx), and the
 * rename is the point: nothing here is layered on the media any more.
 * Sitting on the picture meant glass pills, a hover-gate for video so the
 * buttons cleared the native controls, and a z-order to reason about —
 * all of it work to avoid obscuring the thing the reader asked for. In
 * the action row a generation is treated like any other answer, and the
 * controls inherit the row's spacing and hover states instead of
 * inventing their own.
 *
 * Copy is image-only on purpose — the clipboard has no meaningful video
 * equivalent, and the point of Copy is pasting back into the composer,
 * which only accepts image attachments.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Loader2, Share } from "lucide-react";
import {
  canShareFile,
  clipboardImageSupported,
  copyImageToClipboard,
  downloadMedia,
  isShareAbort,
  prepareShareFile,
  shareFile,
} from "@/lib/chat/media-transfer";
import { useIsClient } from "@/lib/use-is-client";
import { useMediaUnavailable } from "@/lib/chat/media-availability";
import { ShareToCommunity } from "./share-to-community";
import { useTranslation } from "react-i18next";

const FEEDBACK_MS = 1800;

/**
 * @param {object} props
 * @param {string} props.className - the row's button style, passed down
 *   rather than redefined here so these cannot drift from the text
 *   actions they now sit beside (the same way ResponseMediaActions takes
 *   it).
 */
/**
 * ⚠️ `canShare` IS THREADED, NOT INFERRED HERE. This row is rendered
 * from four places with very different knowledge of what produced the
 * media — a message's metadata, a media job, and the page-wide image
 * viewer which knows only a src. Each decides and passes the answer in;
 * defaulting to false means a caller that says nothing shows no Share.
 */
/**
 * @param {object} p
 * @param {(png: Promise<Blob>) => void} [p.onImageCopying] told about the PNG Copy puts on the clipboard (Agentic image cards)
 */
export function MediaResultActions({ src, kind, className = "", canShare = false, onDownloaded, onImageCopying }) {
  const isVideo = kind === "video";
  /**
   * ⚠️ CLIENT-ONLY, AND THAT IS A CONSEQUENCE OF LEAVING THE OVERLAY.
   *
   * Two of these buttons decide whether to exist by asking the browser
   * what it supports — `ClipboardItem` for Copy, `navigator.share` for
   * the share sheet. Both answer "no" on the server and "yes" in the
   * browser, so the markup differs between the two renders and React
   * throws a hydration mismatch.
   *
   * It never fired before because the overlay was mounted only once the
   * media had `loaded`, which is client state — the components were
   * never server-rendered at all. In the action row they are. Deferring
   * the whole set to after mount keeps them appearing together rather
   * than one button popping in behind the others.
   */
  const isClient = useIsClient();
  // Before the early return — a hook after a conditional return changes
  // hook order between renders.
  const unavailable = useMediaUnavailable(src);
  if (!isClient) return null;

  return (
    <>
      {!unavailable && (
        <>
          {/* Copy fetches the same bytes too, so it goes with the other three. */}
          {!isVideo && <CopyImageButton src={src} className={className} onPng={onImageCopying} />}
          <DownloadButton src={src} kind={kind} className={className} onDownloaded={onDownloaded} />
          <ExternalShareButton src={src} kind={kind} className={className} />
          <ShareToCommunity src={src} kind={kind} inRow canShare={canShare} />
        </>
      )}
    </>
  );
}

/** Save the generation to the reader's device (see downloadMedia for how). */
function DownloadButton({ src, kind, className, onDownloaded }) {
  const { t } = useTranslation("chat");
  const [state, setState] = useState("idle"); // idle | working | error
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onDownload = useCallback(async () => {
    try {
      setState("working");
      const release = await downloadMedia(src, kind === "video" ? "HeyOpen-video" : "HeyOpen-image");
      // Released late: a synchronous revoke can cancel the download just handed to the browser.
      timer.current = setTimeout(release, 60_000);
      setState("idle");
      try {
        onDownloaded?.();
      } catch {
        /* reporting a download never breaks it */
      }
    } catch (err) {
      console.error("[chat] Download failed:", err);
      setState("error");
      timer.current = setTimeout(() => setState("idle"), FEEDBACK_MS);
    }
  }, [src, kind, onDownloaded]);

  return (
    <button
      type="button"
      onClick={onDownload}
      disabled={state === "working"}
      aria-label={kind === "video" ? t("mediaActions.downloadVideo", "Download video") : t("mediaActions.downloadImage", "Download image")}
      title={
        state === "error"
          ? t("mediaActions.downloadFailed", "We couldn\u2019t download this file. Please try again.")
          : kind === "video"
            ? t("mediaActions.downloadVideo", "Download video")
            : t("mediaActions.downloadImage", "Download image")
      }
      className={`${className} ${state === "error" ? "text-danger" : ""}`}
    >
      {state === "working" ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Download className="h-4 w-4" />
      )}
    </button>
  );
}

/** Copy the image so ⌘/Ctrl-V in the composer attaches it. */
function CopyImageButton({ src, className, onPng }) {
  const { t } = useTranslation("chat");
  const [state, setState] = useState("idle"); // idle | copied | error
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(() => {
    // No await before the clipboard call — Safari rejects a ClipboardItem
    // created after one. copyImageToClipboard passes a promise instead.
    copyImageToClipboard(src, { onPng })
      .then(() => setState("copied"))
      .catch((err) => {
        console.error("[chat] Copy image failed:", err);
        setState("error");
      })
      .finally(() => {
        timer.current = setTimeout(() => setState("idle"), FEEDBACK_MS);
      });
  }, [src, onPng]);

  if (!clipboardImageSupported()) return null;

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={state === "copied" ? t("mediaActions.imageCopied", "Image copied") : t("mediaActions.copyImage", "Copy image")}
      title={
        state === "error"
          ? t("mediaActions.copyFailed", "We couldn’t copy this image. Please try again.")
          : state === "copied"
            ? t("mediaActions.copiedHint", "Image copied. Paste it into the message box.")
            : t("mediaActions.copyHint", "Copy image to use in a message")
      }
      className={`${className} ${state === "copied" ? "text-accent" : ""} ${
        state === "error" ? "text-danger" : ""
      }`}
    >
      {state === "copied" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
    </button>
  );
}

/**
 * OS share sheet (WhatsApp, Telegram, X, …).
 *
 * Hidden where the browser cannot share files — most desktops — rather
 * than shown as a button that quietly does nothing.
 */
function ExternalShareButton({ src, kind, className }) {
  const { t } = useTranslation("chat");
  const [state, setState] = useState("idle"); // idle | preparing | error
  const [supported, setSupported] = useState(true);
  const fileRef = useRef(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Fetch ahead of the click where we can: navigator.share must run in
  // the same user gesture, and on iOS an awaited fetch first throws
  // NotAllowedError.
  const prepare = useCallback(async () => {
    if (fileRef.current) return fileRef.current;
    const file = await prepareShareFile(src, kind === "video" ? "video" : "image");
    fileRef.current = file;
    setSupported(canShareFile(file));
    return file;
  }, [src, kind]);

  const onShare = useCallback(async () => {
    try {
      setState("preparing");
      const file = fileRef.current || (await prepare());
      if (!canShareFile(file)) {
        setSupported(false);
        setState("idle");
        return;
      }
      await shareFile(file);
      setState("idle");
    } catch (err) {
      if (isShareAbort(err)) {
        setState("idle"); // user dismissed the sheet — not a failure
        return;
      }
      console.error("[chat] External share failed:", err);
      setState("error");
      timer.current = setTimeout(() => setState("idle"), FEEDBACK_MS);
    }
  }, [prepare]);

  // navigator.share exists on some desktops without file support; the
  // definitive answer needs a real File, so assume yes until proven not.
  if (!supported) return null;
  if (typeof navigator !== "undefined" && !navigator.share) return null;

  return (
    <button
      type="button"
      onMouseEnter={prepare}
      onFocus={prepare}
      onClick={onShare}
      disabled={state === "preparing"}
      aria-label={t("mediaActions.shareExternal", "Share to another app")}
      title={
        state === "error"
          ? t("mediaActions.shareUnavailable", "Sharing isn’t available on this device.")
          : t("mediaActions.shareExternal", "Share to another app")
      }
      // The video hover-gate is gone with the overlay: it existed so the
      // button would not sit permanently over the frame, and outside the
      // media there is nothing to obscure.
      className={`${className} ${state === "error" ? "text-danger" : ""}`}
    >
      {state === "preparing" ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Share className="h-4 w-4" />
      )}
    </button>
  );
}
