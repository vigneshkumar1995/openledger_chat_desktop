"use client";

/**
 * Who the Soul is, opened from the profile pill in the Soul chat header.
 * ------------------------------------------------------------------
 * Same shell as the app's other dialogs (components/chat/confirm-dialog.jsx):
 * portal, dimmed and blurred backdrop, Escape or a click outside closes it,
 * and a bottom sheet on a phone (components/ui/sheet.jsx).
 * The role takes the Soul's category colour, as on the /soul cards.
 * "New chat" does what the header pill's link used to. No locked variant: a
 * locked Soul shows the upgrade gate instead of this screen's header.
 */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { SHEET_SCROLL, sheetOverlay, sheetPanel, useSheetExit } from "@/components/ui/sheet";
import { soulPrimaryCategory, soulThreadHref, soulTint } from "@/lib/agentic-v2/souls";

export function SoulInfoDialog({ soul, open, onClose }) {
  const { t } = useTranslation("agents");
  const { closing, close } = useSheetExit(onClose);
  const [coverOk, setCoverOk] = useState(true);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!open || !soul || typeof document === "undefined") return null;

  const category = soulPrimaryCategory(soul.category);
  const tone = soulTint(category)[1];
  const cover = coverOk ? soul.cover_url || soul.image_url : null;
  const traits = (soul.traits || []).slice(0, 6);
  const goodFor = (soul.good_for || []).slice(0, 4);
  const about = soul.bio || soul.description;

  return createPortal(
    <div
      className={`fixed inset-0 z-[400] flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-sm ${sheetOverlay(closing)}`}
      onClick={close}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="soul-info-name"
        className={`relative flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-2xl ${sheetPanel(closing)}`}
        style={{ "--tone": tone }}
        onClick={(e) => e.stopPropagation()}
        data-testid="soul-info-dialog"
      >
        <button
          type="button"
          onClick={close}
          className="absolute right-3 top-3 z-10 flex size-8 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm transition hover:bg-black/55"
          aria-label={t("soulInfo.close", "Close")}
        >
          <X className="size-4" aria-hidden />
        </button>

        <div className={`min-h-0 overflow-y-auto ${SHEET_SCROLL}`}>
          <div className="relative h-36 bg-raised">
            {cover ? (
              // eslint-disable-next-line @next/next/no-img-element -- Studio-hosted picture, same as the rest of the Soul UI
              <img src={cover} alt="" className="h-full w-full object-cover object-[50%_25%]" decoding="async" onError={() => setCoverOk(false)} />
            ) : null}
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-b from-transparent to-surface" />
          </div>

          <div className="relative -mt-10 px-6 pb-2">
            {soul.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- as above
              <img src={soul.image_url} alt="" className="size-20 rounded-full object-cover object-[50%_20%] ring-4 ring-surface" width={80} height={80} decoding="async" />
            ) : (
              <span aria-hidden className="flex size-20 items-center justify-center rounded-full bg-raised text-3xl font-semibold ring-4 ring-surface">
                {soul.name?.slice(0, 1) || "S"}
              </span>
            )}
            <h2 id="soul-info-name" className="mt-3 text-xl font-semibold tracking-[-0.01em]">
              {soul.name}
            </h2>
            {soul.role ? (
              <p className="mt-0.5 text-sm font-medium text-[var(--tone)] dark:text-[color-mix(in_srgb,var(--tone)_55%,#fff)]" data-testid="soul-info-role">
                {soul.role}
              </p>
            ) : null}
            {about ? <p className="mt-3 text-sm leading-relaxed text-muted">{about}</p> : null}

            {traits.length ? (
              <>
                <h3 className="mb-2 mt-5 text-[13px] font-semibold text-muted">{t("soulInfo.personality", "Personality")}</h3>
                <div className="flex flex-wrap gap-1.5" data-testid="soul-info-traits">
                  {traits.map((tr) => (
                    <span key={tr} className="rounded-full bg-raised px-2.5 py-1 text-xs text-ink">
                      {tr}
                    </span>
                  ))}
                </div>
              </>
            ) : null}

            {goodFor.length ? (
              <>
                <h3 className="mb-2 mt-5 text-[13px] font-semibold text-muted">{t("soulInfo.goodFor", "Good for")}</h3>
                <ul className="list-disc space-y-1 pl-5 text-sm text-ink marker:text-faint">
                  {goodFor.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </>
            ) : null}

            <p className="mt-5 text-xs text-faint">{t("soulInfo.note", "Souls are AI characters, not real people.")}</p>
          </div>
        </div>

        <div className="flex gap-3 border-t border-line px-6 py-4">
          <button
            type="button"
            onClick={close}
            className="flex-1 cursor-pointer rounded-lg border border-line bg-raised py-2 text-xs font-medium text-ink transition hover:bg-sunken"
          >
            {t("soulInfo.close", "Close")}
          </button>
          <a
            href={soulThreadHref(soul.slug || soul.id)}
            className="flex flex-1 items-center justify-center rounded-lg bg-accent py-2 text-xs font-semibold text-on-accent transition hover:opacity-90"
            data-testid="soul-info-new-chat"
          >
            {t("soulInfo.newChat", "New chat with {{name}}", { name: soul.name })}
          </a>
        </div>
      </div>
    </div>,
    document.body,
  );
}
