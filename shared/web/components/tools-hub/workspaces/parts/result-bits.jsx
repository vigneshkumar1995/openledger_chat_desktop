"use client";

import { AlertCircle, ExternalLink, FileX2 } from "lucide-react";
import { useTranslation } from "react-i18next";

export function SourceList({ items }) {
  const { t } = useTranslation("tools");
  if (!items?.length) return null;
  return (
    <section className="ws-sources" aria-label={t("tools:result.sources", "Sources")}>
      <h3 className="ws-lbl">{t("tools:result.sources", "Sources")}</h3>
      <ol>
        {items.map((s, i) => (
          <li key={`${s.url}-${i}`}>
            <a href={s.url} target="_blank" rel="noopener noreferrer nofollow">
              <span className="ws-src-n">{i + 1}</span>
              <span className="min-w-0 truncate">{s.title || s.url}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** In place of a picture, audio or video that no longer loads (deleted, or this browser's saved copy cleared). */
export function GoneMedia({ children }) {
  const { t } = useTranslation("tools");
  return (
    <p className="ws-gone" role="note">
      <FileX2 className="h-4 w-4 shrink-0" aria-hidden />
      <span>{children ?? t("tools:result.fileGone", "This file is no longer available.")}</span>
    </p>
  );
}

export function ErrorBanner({ message }) {
  if (!message) return null;
  return (
    <div className="ws-error" role="alert">
      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
      <p>{message}</p>
    </div>
  );
}

export function EmptyResult({ text }) {
  const { t } = useTranslation("tools");
  return (
    <div className="ws-empty">
      {/* eslint-disable-next-line @next/next/no-img-element -- fixed-size decorative mascot from /public */}
      <img src="/tools-hub/octo-small.webp" alt="" width={64} height={62} />
      <p>{text ?? t("tools:result.empty", "Your result will show here.")}</p>
    </div>
  );
}

export function WorkingLine({ progress }) {
  const { t } = useTranslation("tools");
  return (
    <p className="ws-working" role="status">
      <span className="ws-dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      {typeof progress === "number" ? t("tools:loader.stillWorkingPercent", "Still working, {{pct}}% done", { pct: Math.round(progress) }) : t("tools:loader.stillWorking", "Still working")}
    </p>
  );
}
