"use client";

/**
 * The composer's `/` prompt library (F21): static prompts from
 * lib/agentic-v2/prompts, by category, searchable by what follows the `/`.
 *
 * On a phone it is a sheet docked above the message box (SHEET_DOCKED):
 * full width, a title bar with an X, a taller list, bigger tabs.
 */

import { useRef, useState } from "react";
import { BookOpen } from "lucide-react";
import { PROMPT_CATEGORIES, searchPrompts } from "@/lib/agentic-v2/prompts";
import { useTranslation } from "react-i18next";
import { useAgentsCatalog } from "@/lib/agentic-v2/catalog-text";
import { SHEET_DOCKED, SHEET_DOCKED_LIST, SheetHeader, useDockedSheetFit } from "@/components/ui/sheet";

export function PromptLibrary({ query, onPick, onClose, active = 0 }) {
  const { t } = useTranslation("agents");
  const [category, setCategory] = useState(null);
  const catalog = useAgentsCatalog();
  const list = searchPrompts(query, { category, prompts: catalog.prompts });
  const panelRef = useRef(null);
  useDockedSheetFit(panelRef);
  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t("promptLibrary.aria", "Prompt library")}
      data-testid="prompt-library"
      className={`absolute bottom-full left-0 z-20 mb-2 w-[26rem] max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-raised p-2 shadow-lg ${SHEET_DOCKED}`}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <SheetHeader title={t("promptLibrary.aria", "Prompt library")} onClose={onClose} closeLabel={t("promptLibrary.close", "Close")} keepFocus />
      <div className="mb-2 flex shrink-0 items-center gap-1 overflow-x-auto" role="tablist" aria-label={t("promptLibrary.categories", "Categories")}>
        <BookOpen className="mx-1 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
        {[null, ...PROMPT_CATEGORIES].map((c) => (
          <button
            key={c || "all"}
            type="button"
            role="tab"
            aria-selected={category === c}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setCategory(c)}
            className={`shrink-0 rounded-lg px-2 py-1 text-xs max-[520px]:px-3 max-[520px]:py-2 max-[520px]:text-sm ${category === c ? "bg-selected text-ink" : "text-muted hover:text-ink"}`}
          >
            {c ? catalog.promptCategoryLabel(c) : t("promptLibrary.all", "All")}
          </button>
        ))}
      </div>
      {list.length ? (
        <ul className={`max-h-64 overflow-y-auto overscroll-contain ${SHEET_DOCKED_LIST}`} role="listbox" aria-label={t("promptLibrary.prompts", "Prompts")}>
          {list.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onPick(p)}
                className={`block w-full rounded-lg px-2 py-1.5 text-left max-[520px]:min-h-11 max-[520px]:py-2 ${i === active ? "bg-selected" : "hover:bg-selected"}`}
              >
                <span className="block text-sm text-ink">{p.title}</span>
                <span className="block truncate text-xs text-faint">
                  {catalog.promptCategoryLabel(p.category)} · {p.prompt}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-1 py-3 text-xs text-faint">{t("promptLibrary.noMatch", "No prompt matches “{{query}}”.", { query })}</p>
      )}
    </div>
  );
}
