/**
 * Feed card actions — download, copy link, zoom.
 * ------------------------------------------------------------------
 * Shared by the image and video cards so both behave identically.
 *
 * Like and Prompt buttons are deliberately absent: the API returns
 * neither like counts nor prompts, and there is no like endpoint (see
 * lib/feed/adapt.js). They belong here when the data exists.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { AlertCircle, Check, Download, Link2, Maximize2, Volume2, VolumeX } from "lucide-react";

/** How long the "copied"/"saved" tick stays up. */
const FEEDBACK_MS = 1600;

/** Last path segment, minus any query — used as the download filename. */
function filenameFor(url, kind) {
  try {
    const name = new URL(url).pathname.split("/").filter(Boolean).pop();
    if (name && /\.[a-z0-9]{2,5}$/i.test(name)) return name;
    return `${kind}-${Date.now()}.${kind === "video" ? "mp4" : "jpg"}`;
  } catch {
    return `${kind}-${Date.now()}.${kind === "video" ? "mp4" : "jpg"}`;
  }
}

/** Triggers the browser's save flow for an already-fetchable href. */
function clickDownload(href, filename) {
  const a = document.createElement("a");
  a.href = href;
  if (filename) a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Same-origin and data: URLs can be saved directly; everything else cannot. */
function isSameOriginOrData(url) {
  if (url.startsWith("data:") || url.startsWith("blob:")) return true;
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

/** Same-origin proxy URL that returns the media as an attachment. */
function proxyUrl(url, kind) {
  return `/api/media/download?url=${encodeURIComponent(url)}&kind=${
    kind === "video" ? "video" : "image"
  }`;
}

/**
 * Save the media to the user's device.
 *
 * ⚠️ NEVER open the media in a tab. That was the original bug: feed
 * media live on another origin, `<a download>` is ignored cross-origin,
 * and `fetch(url, {mode:"cors"})` fails unless the CDN sets
 * Access-Control-Allow-Origin — which it does not. Every download
 * therefore fell through to `window.open`.
 *
 * ⚠️ AND NEVER `await` BEFORE THE CLICK. The fix for that bug fetched the
 * proxy into a blob and only then clicked the anchor — correct in
 * principle, and it worked once. But an `await` consumes the user
 * gesture, so Chrome classes the save as an AUTOMATIC download: the
 * first is allowed, and every one after that is blocked per-origin,
 * silently, with nothing but a small icon in the address bar. Clicking
 * Download then did visibly nothing while the network tab showed a
 * perfectly good 200 with the bytes.
 *
 * So the anchor is clicked SYNCHRONOUSLY at the proxy URL, inside the
 * gesture. The server's Content-Disposition: attachment is what makes it
 * save, the browser streams it straight to disk (no blob copy — a 10 MB
 * video is no longer buffered twice), and it is never an "automatic"
 * download. Anything added to this function must stay synchronous.
 *
 * Same-origin and data: URLs skip the proxy — they already save.
 */
function downloadMedia(url, kind) {
  const href = isSameOriginOrData(url) ? url : proxyUrl(url, kind);
  clickDownload(href, filenameFor(url, kind));
}

/**
 * @param {{ sound?: { audible: boolean, onToggle: () => void } | null }} props
 *   sound: a feed video's mute/unmute, shown first (components/feed/feed-card.jsx)
 */
export function MediaActions({ url, kind, onZoom, sound = null, className = "" }) {
  const { t } = useTranslation("explore");
  // The proxy requires a session, and 401 is by far the likeliest
  // rejection. Checked here so signing-out says so immediately instead
  // of saving a JSON error the user has to open to understand.
  const authToken = useSelector((s) => s.auth.authToken);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  // A failed save must SAY so. Previously failure meant window.open, so
  // there was always some visible result; now silence would read as a
  // dead button.
  const [failed, setFailed] = useState(false);
  // The server's explanation, surfaced as a tooltip so the short label
  // stays short but the cause is one hover away.
  const [reason, setReason] = useState(null);
  const timers = useRef([]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const flash = useCallback((set) => {
    set(true);
    timers.current.push(setTimeout(() => set(false), FEEDBACK_MS));
  }, []);

  const copyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(url);
      flash(setCopied);
    } catch {
      // clipboard API needs a secure context; fall back to a selection copy.
      const field = document.createElement("textarea");
      field.value = url;
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      try {
        document.execCommand("copy");
        flash(setCopied);
      } catch {
        /* nothing sensible left to try */
      }
      field.remove();
    }
  }, [url, flash]);

  const save = useCallback(() => {
    setFailed(false);
    setReason(null);

    // Cross-origin media needs the proxy, and the proxy needs a session.
    if (!authToken && !isSameOriginOrData(url)) {
      setReason(t("feed.actions.signInToDownload", "Sign in to download media."));
      flash(setFailed);
      return;
    }

    // Synchronous on purpose — see downloadMedia. No await may creep in
    // between the click event and this call.
    downloadMedia(url, kind);
    flash(setSaved);
  }, [url, kind, authToken, flash, t]);

  return (
    <div className={`flex items-center gap-1 ${className}`}>
      {sound ? (
        <ActionButton
          label={sound.audible ? t("feed.video.mute", "Mute video") : t("feed.video.unmute", "Unmute video")}
          onClick={sound.onToggle}
          icon={sound.audible ? Volume2 : VolumeX}
          active={sound.audible}
          pressed={sound.audible}
          testId="feed-mute"
        />
      ) : null}
      <ActionButton
        label={failed ? t("feed.actions.downloadFailed", "Download failed") : saved ? t("feed.actions.saved", "Saved") : t("common:actions.download", "Download")}
        title={failed ? reason || undefined : undefined}
        onClick={save}
        icon={failed ? AlertCircle : saved ? Check : Download}
        active={saved}
      />
      <ActionButton
        label={copied ? t("feed.actions.linkCopied", "Link copied") : t("feed.actions.copyLink", "Copy link")}
        onClick={copyLink}
        icon={copied ? Check : Link2}
        active={copied}
      />
      {/* Omitted inside the lightbox itself, where it has nothing to do. */}
      {onZoom && <ActionButton label={t("feed.actions.viewFullSize", "View full size")} onClick={onZoom} icon={Maximize2} />}
    </div>
  );
}

function ActionButton({ label, onClick, icon: Icon, active = false, title, pressed, testId }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      data-testid={testId}
      // The card itself opens the lightbox on click; without this, every
      // action would also trigger that.
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      aria-label={label}
      // `title` overrides only when a caller has something MORE to say
      // than the label — e.g. why a download failed.
      title={title || label}
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/10 bg-black/50 text-white shadow-sm backdrop-blur-md transition hover:bg-black/70 ${
        active ? "text-accent" : ""
      }`}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}
