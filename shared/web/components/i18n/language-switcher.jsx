"use client";

/**
 * Language menu for App Router pages (/campaign today; the app later).
 * ------------------------------------------------------------------
 * App pages carry no /ko prefix: the language lives in LANG_COOKIE, which
 * the root layout reads on the server. So a choice writes the cookie and
 * reloads (lib/i18n/switch-language.js) — every server and client
 * component re-renders in the new language at once, with no half-English
 * page in between. The landing has its own MUI twin
 * (src/landing/components/LanguageSwitcher.js) with the same labels.
 *
 * Styled as ThemeToggle's sibling: same 36px height, border and hover.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Globe } from "lucide-react";
import { LANGUAGES, LANGUAGE_LABELS, isLanguage } from "@/lib/i18n/config";
import { switchAppLanguage } from "@/lib/i18n/switch-language";

export function LanguageSwitcher({ className = "" }) {
  const { t, i18n } = useTranslation("common");
  const current = isLanguage(i18n.language) ? i18n.language : "en";
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return undefined;
    /* Outside click closes it. `click`, not `mousedown`: a mousedown
       dismissal can unmount a row before its own click lands. */
    const onClick = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={t("language.menuLabel", "Language: {{language}}. Change language", { language: LANGUAGE_LABELS[current] })}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-sm font-medium text-ink transition-colors hover:bg-selected"
      >
        <Globe className="h-4 w-4" />
        <span className="uppercase">{current}</span>
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 min-w-[10.5rem] overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.35)]"
        >
          {LANGUAGES.map((lang) => (
            <button
              key={lang}
              type="button"
              role="menuitemradio"
              aria-checked={lang === current}
              lang={lang}
              onClick={() => {
                setOpen(false);
                if (lang !== current) switchAppLanguage(lang);
              }}
              className={`flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-sm transition-colors hover:bg-selected ${
                lang === current ? "font-semibold text-ink" : "text-muted hover:text-ink"
              }`}
            >
              {LANGUAGE_LABELS[lang]}
              {lang === current ? <Check className="h-4 w-4 text-[#F26824]" /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
