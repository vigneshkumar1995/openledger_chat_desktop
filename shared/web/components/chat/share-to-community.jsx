/**
 * "Share to Community Feed" — publishing a generation to the feed.
 * ------------------------------------------------------------------
 * Still the primary action of a generation, but it no longer sits ON the
 * media. In the message's action row it keeps its label — the one control
 * there that names itself — while dropping the gradient slab and halo
 * that made sense floating over a photograph and would shout beside
 * ghost icon buttons.
 *
 * ⚠️ THE LABEL COLLAPSES, THE BUTTON DOES NOT. Below `sm` only the icon
 * shows, so a narrow row does not wrap; the accessible name stays on the
 * button either way, so nothing is lost to a screen reader.
 *
 * Once published, the CTA is replaced by a "Shared to Community" badge
 * FOR THIS SESSION.
 *
 * ⚠️ It is not persisted, deliberately: the API cannot answer "has this
 * been shared?" — there is no lookup by request_id and no per-item
 * endpoint — and remembering it per device would claim a cross-device
 * guarantee we cannot keep. So a reload re-offers the button on media
 * that is already in the feed.
 *
 * What closes this properly, both on the backend:
 *   1. a unique index on (user_id, request_id) so a repeat upload
 *      returns the existing row instead of publishing twice, and
 *   2. a lookup (ideally batched) to resolve shared state on load.
 *
 * The request_id we send is already the stable key from
 * lib/chat/share-key.js — derived from the media itself, not from the
 * message id, which is regenerated on every load — so both land without
 * changing what the client sends.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2, Sparkles, TriangleAlert } from "lucide-react";
import { shareToCommunity, shareErrorMessage } from "@/lib/feed/share";
import { mediaShareKey } from "@/lib/chat/share-key";
import { useTranslation } from "react-i18next";

/**
 * The conversation id lives in the URL (/chat/<id>) — the app treats the
 * URL as the source of truth for which conversation is open, so reading it
 * here avoids threading the id down through the message tree.
 */
function conversationIdFromUrl() {
  if (typeof window === "undefined") return null;
  const match = window.location.pathname.match(/^\/chat\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * ⚠️ `canShare` GATES THE WHOLE COMPONENT, NOT ITS STYLING. Media from a
 * model the backend tags uncensored must not reach the public Community
 * Feed, and "hidden" is not the same as "cannot happen": a CSS-hidden
 * control still mounts, still holds a live handler and is still one
 * devtools click from posting. Returning null means there is no button
 * and no handler to reach.
 *
 * ⚠️ IT FAILS CLOSED. `canShare` defaults to false, so a surface that
 * forgets to pass it shows no Share rather than silently publishing
 * from a model nobody checked.
 */
export function ShareToCommunity({ src, kind = "image", inRow = false, canShare = false }) {
  const { t } = useTranslation("chat");
  const [status, setStatus] = useState("idle"); // idle | sharing | shared | error
  const [error, setError] = useState(null);
  // The stable key doubles as the API's request_id.
  const shareKey = useRef(null);

  // Resolve the key up front so the click doesn't wait on it. Hashing an
  // image is a single subtle.digest; a video reuses the provider id
  // already in its URL and costs nothing.
  useEffect(() => {
    let cancelled = false;
    mediaShareKey(src, kind).then((key) => {
      if (!cancelled && key) shareKey.current = key;
    });
    return () => {
      cancelled = true;
    };
  }, [src, kind]);

  const share = useCallback(async () => {
    if (status === "sharing" || status === "shared") return;
    setStatus("sharing");
    setError(null);
    try {
      const key = shareKey.current || (await mediaShareKey(src, kind));
      shareKey.current = key;
      await shareToCommunity({
        src,
        conversationId: conversationIdFromUrl(),
        requestId: key || undefined,
      });
      setStatus("shared");
    } catch (err) {
      console.error("[feed] Share failed:", err);
      setError(shareErrorMessage(err));
      setStatus("error");
    }
  }, [src, kind, status]);

  if (status === "shared") {
    return (
      <span
        role="status"
        title={t("share.shared", "Shared to the Community Feed")}
        className={
          inRow
            ? "inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-accent"
            : "inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/15 px-3 py-1.5 text-[11px] font-semibold text-accent backdrop-blur-md"
        }
      >
        <Check className="h-3.5 w-3.5" />
        <span className={inRow ? "hidden sm:inline" : undefined}>{t("share.shared", "Shared to the Community Feed")}</span>
      </span>
    );
  }

  const busy = status === "sharing";

  /**
   * ⚠️ AFTER THE HOOKS, NOT BEFORE. Returning early above would change
   * the hook count between renders the moment a conversation mixes a
   * permitted model with an uncensored one, which React treats as a
   * different component and refuses.
   */
  if (!canShare) return null;

  return (
    <span className="relative inline-flex items-center">
      {/* Halo behind the CTA. Purely decorative, and motion-safe only so
          it never animates for reduced-motion users. */}
      {!busy && !inRow && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-full bg-accent/40 blur-[6px] motion-safe:animate-pulse"
        />
      )}

      <button
        type="button"
        onClick={share}
        disabled={busy}
        aria-label={t("share.aria", "Share to Community Feed")}
        title={error || t("share.title", "Publish this to the Community Feed")}
        className={
          inRow
            ? "relative inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-muted transition-colors hover:bg-selected hover:text-accent disabled:opacity-60"
            : "relative inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-accent to-neon-blue px-3 py-1.5 text-[11px] font-semibold text-on-accent shadow-lg transition hover:brightness-110 disabled:opacity-80"
        }
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Sparkles className="h-3.5 w-3.5" />
        )}
        <span className={inRow ? "hidden sm:inline" : undefined}>
          {busy ? t("share.sharing", "Sharing…") : t("share.label", "Share to Community")}
        </span>
      </button>

      {status === "error" && (
        <span
          role="status"
          className="pointer-events-none absolute -top-7 right-0 inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-danger/40 bg-surface px-2 py-1 text-[11px] text-danger shadow-lg"
        >
          <TriangleAlert className="h-3 w-3" />
          {error}
        </span>
      )}
    </span>
  );
}
