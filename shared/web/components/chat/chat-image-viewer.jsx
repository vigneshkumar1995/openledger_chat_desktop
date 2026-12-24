/**
 * Full-size viewer for a generated image, at the thread level.
 * ------------------------------------------------------------------
 * ONE instance for the whole conversation, holding whichever image is
 * open (lib/chat/image-viewer-store.js). The pictures themselves are
 * rendered deep inside individual messages and cannot own a dialog
 * between them; a thread of twenty generations would otherwise mount
 * twenty hidden ones.
 *
 * It pages through EVERY image in the conversation, oldest first — so a
 * response that produced two and an earlier one that produced one read
 * as "3 / 3", not as separate sets.
 *
 * The toolbar is the SAME component the message row uses, not a copy:
 * Download, Share and Share to Community keep their behaviour, including
 * hiding themselves when the media will not load.
 */

"use client";

import { useCallback } from "react";
import { Lightbox } from "@/components/media/lightbox";
import {
  closeImageViewer,
  stepImageViewer,
  useImageViewer,
} from "@/lib/chat/image-viewer-store";
import { MediaResultActions } from "./media-result-actions";

/** Light-on-dark: the row's own styling assumes a light surface. */
const VIEWER_BUTTON =
  "grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-black/50 text-white/80 transition hover:bg-black/70 hover:text-white";

export function ChatImageViewer() {
  const view = useImageViewer();
  const src = view ? view.srcs[view.index] : null;
  /* Per-image, not per-viewer: paging with the arrows moves between
     pictures that may have come from different models. */
  const canShare = Boolean(view?.shareOk?.[view.index]);

  const onPrev = useCallback(() => stepImageViewer(-1), []);
  const onNext = useCallback(() => stepImageViewer(1), []);

  /**
   * ⚠️ `url`, NOT `src`. Lightbox reads `item.url` — it was written for
   * the Feed, whose items carry that name. Handing it `{ src }` opened
   * the dialog with an <img> whose source was undefined: a full-screen
   * overlay around nothing, which is worse than not opening at all.
   */
  const item = src ? { url: src, kind: "image" } : null;

  return (
    <Lightbox
      item={item}
      onClose={closeImageViewer}
      onPrev={onPrev}
      onNext={onNext}
      index={view ? view.index + 1 : 0}
      count={view ? view.srcs.length : 0}
      actions={
        src ? (
          /**
           * ⚠️ THE ROW WRAPPER IS NOT DECORATION. MediaResultActions
           * returns a FRAGMENT of buttons, and the dialog lays its
           * children out in a column — so unwrapped, the four controls
           * stacked one per line down the middle of the overlay. The
           * Feed's actions bring their own row; these do not.
           */
          <div className="flex items-center gap-2">
            <MediaResultActions src={src} kind="image" className={VIEWER_BUTTON} canShare={canShare} />
          </div>
        ) : null
      }
    />
  );
}
