/**
 * A picture the READER sent, opened in the same viewer as the answers.
 * ------------------------------------------------------------------
 * The thread-level viewer (components/chat/chat-image-viewer.jsx) finds
 * its pictures by scanning the document for `CHAT_IMAGE_ATTR`, so
 * carrying that mark is the whole of joining it — paging, counting and
 * the toolbar all follow. A request image that was not marked simply
 * did not exist to the viewer: clicking it did nothing, and arrowing
 * through a conversation skipped straight past it.
 *
 * ⚠️ NO SHARE MARK, AND THAT OMISSION IS THE POINT. `shareOkAttrs` is
 * opt-IN precisely so that a surface which has not been taught about
 * publishing is NOT offered it (see lib/chat/image-viewer-store.js).
 * An upload is the reader's own photograph; offering "Share to
 * Community" on it would put a private picture one click from a public
 * feed. Copy, Download and external Share are unaffected and still
 * appear, because those act on the reader's own device.
 *
 * ⚠️ ONE COMPONENT RATHER THAN THE SAME TWENTY LINES IN THREE PLACES.
 * Request images render in a sent message and twice on a generation
 * card; a hand-copied role/tabIndex/Enter-Space block is how two of
 * them end up keyboard-reachable and the third does not.
 */

"use client";

import { useState } from "react";

import { CHAT_IMAGE_ATTR, openImageViewerFrom } from "@/lib/chat/image-viewer-store";
import { useTranslation } from "react-i18next";

/**
 * @param {object} props
 * @param {string} props.src        the picture, usually a data: URL
 * @param {string} [props.alt]
 * @param {string} [props.className]
 */
export function RequestImage({ src, alt: altProp, className = "" }) {
  const { t } = useTranslation("chat");
  /* Same semantics as the old `alt = "attachment"` default: only an
     omitted (undefined) alt falls back. */
  const alt = altProp === undefined ? t("request.attachmentAlt", "attachment") : altProp;
  /**
   * ⚠️ ONLY ONCE IT HAS LOADED. Offering to enlarge a frame that is
   * still blank opens a full-screen overlay around nothing, which is
   * worse than not opening at all — the same rule the answer's images
   * follow.
   */
  const [loaded, setLoaded] = useState(false);

  const open = (e) => openImageViewerFrom(e.currentTarget);

  return (
    // eslint-disable-next-line @next/next/no-img-element -- a local data: URL
    <img
      src={src}
      alt={alt}
      className={className}
      {...{ [CHAT_IMAGE_ATTR]: "" }}
      /* A BUTTON ROLE, NOT JUST AN onClick: the picture is the only way
         into the viewer, so it has to be reachable without a mouse. */
      role={loaded ? "button" : undefined}
      tabIndex={loaded ? 0 : undefined}
      aria-label={loaded ? t("thread.media.viewFullSize", "View full size") : undefined}
      onClick={loaded ? open : undefined}
      onKeyDown={
        loaded
          ? (e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            open(e);
          }
          : undefined
      }
      onLoad={() => setLoaded(true)}
    />
  );
}

/**
 * A clip the reader sent.
 *
 * ⚠️ NOT AN <img>, WHICH IS WHAT IT USED TO BE. The generation card
 * rendered every attachment carrying a `url` as an image, so a
 * video-to-video upload came out as a broken-image glyph followed by
 * its own filename — the browser falling back to `alt`. Measured:
 * "1787328135307_generation.mp4" beside a torn-picture icon.
 *
 * ⚠️ AND IT IS NOT IN THE IMAGE VIEWER. CHAT_IMAGE_ATTR is deliberately
 * absent: that viewer collects `img` elements and pages through them as
 * pictures. `controls` is the preview — the clip plays in place.
 */
export function RequestVideo({ src, className = "" }) {
  return (
    <video
      src={src}
      controls
      playsInline
      preload="metadata"
      className={className}
    />
  );
}

/** Whichever of the two this attachment is. */
export function RequestMedia({ src, mediaType, alt, className = "" }) {
  if (!src) return null;
  /* The data URL cannot be wrong about itself; a declared type can. */
  const declared = /^data:([^;,]+)[;,]/.exec(src)?.[1] || mediaType || "";
  if (String(declared).startsWith("video/")) {
    return <RequestVideo src={src} className={className} />;
  }
  return <RequestImage src={src} alt={alt} className={className} />;
}
