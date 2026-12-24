"use client";

/**
 * The composer's Templates gallery (G5): the static catalog in
 * lib/agentic-v2/templates.json, by group, searchable. Picking one hands it
 * to the composer, which fills the draft and sends `template_id` with it.
 * Closes on Escape and on a press outside it (except on `toggleRef`, the
 * Templates button, which toggles it itself). Escape and its close button
 * hand focus back to the Templates button; a press outside leaves it where
 * the press put it.
 */

import { useEffect, useRef, useState } from "react";
import { ImagePlus, LayoutTemplate, Search, X } from "lucide-react";
import { TEMPLATE_GROUPS, searchTemplates } from "@/lib/agentic-v2/templates";
import { useTranslation } from "react-i18next";
import { useAgentsCatalog } from "@/lib/agentic-v2/catalog-text";
import { SheetBackdrop, sheetAnchored, useSheetExit } from "@/components/ui/sheet";

export function TemplateGallery({ onPick, onClose, toggleRef }) {
  const { t } = useTranslation("agents");
  const [group, setGroup] = useState(null);
  const [query, setQuery] = useState("");
  const catalog = useAgentsCatalog();
  const list = searchTemplates(query, group, catalog.templates);
  /* A bottom sheet on a phone (components/ui/sheet.jsx): Escape, the
     scrim and the X slide it down first. */
  const { closing, close: dismiss } = useSheetExit(() => {
    onClose();
    toggleRef?.current?.focus();
  });
  const panel = useRef(null);
  const search = useRef(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    search.current?.focus();
    const onDown = (e) => {
      /* The phone scrim is a sibling of the panel, not inside it: it closes
         the sheet on its own click, so a press on it is not "outside". */
      if (panel.current?.contains(e.target) || toggleRef?.current?.contains(e.target) || e.target?.closest?.("[data-sheet-backdrop]")) return;
      close.current();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [toggleRef]);
  return (
    <>
    <SheetBackdrop onClose={dismiss} closing={closing} />
    <div
      ref={panel}
      role="dialog"
      aria-label={t("templateGallery.aria", "Templates")}
      data-testid="template-gallery"
      className={`absolute bottom-full left-0 z-20 mb-2 w-[34rem] max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-raised p-2 shadow-lg ${sheetAnchored(closing)} max-[520px]:pt-3`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        dismiss();
      }}
    >
      <div className="mb-2 flex items-center gap-2 px-1">
        <LayoutTemplate className="h-4 w-4 shrink-0 text-muted" aria-hidden />
        <div className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-line px-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
          <input
            ref={search}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing || !list.length) return;
              e.preventDefault();
              onPick(list[0]);
            }}
            placeholder={t("templateGallery.search", "Search templates")}
            aria-label={t("templateGallery.search", "Search templates")}
            className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-faint"
          />
        </div>
        <button type="button" aria-label={t("templateGallery.close", "Close templates")} onClick={dismiss} className="grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-selected hover:text-ink">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mb-2 flex items-center gap-1 overflow-x-auto" role="tablist" aria-label={t("templateGallery.groups", "Template groups")}>
        {[null, ...TEMPLATE_GROUPS].map((g) => (
          <button
            key={g || "all"}
            type="button"
            role="tab"
            aria-selected={group === g}
            onClick={() => setGroup(g)}
            className={`shrink-0 rounded-lg px-2 py-1 text-xs ${group === g ? "bg-selected text-ink" : "text-muted hover:text-ink"}`}
          >
            {g ? catalog.templateGroupLabel(g) : t("templateGallery.all", "All")}
          </button>
        ))}
      </div>
      {list.length ? (
        <ul className="grid max-h-72 grid-cols-2 gap-1.5 overflow-y-auto sm:grid-cols-3" aria-label={t("templateGallery.list", "Template list")}>
          {list.map((tpl) => (
            <li key={tpl.id}>
              <button
                type="button"
                data-template-id={tpl.id}
                onClick={() => onPick(tpl)}
                className="flex h-full w-full flex-col items-start gap-1 rounded-lg border border-line bg-canvas p-2 text-left transition hover:border-accent"
              >
                <span className="text-xl leading-none" aria-hidden>
                  {tpl.thumbnail}
                </span>
                <span className="text-sm font-medium text-ink">{tpl.title}</span>
                <span className="inline-flex items-center gap-1 text-[11px] text-faint">
                  {catalog.templateGroupLabel(tpl.group)}
                  {tpl.needs_image ? (
                    <>
                      {" · "}
                      <ImagePlus className="h-3 w-3" aria-hidden /> {t("templateGallery.photo", "photo")}
                    </>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-1 py-3 text-xs text-faint">{t("templateGallery.noMatch", "No template matches “{{query}}”.", { query })}</p>
      )}
    </div>
    </>
  );
}
