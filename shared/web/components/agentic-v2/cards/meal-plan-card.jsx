"use client";

/**
 * A meal plan: days of meals, a combined grocery list the user can tick off
 * while shopping (kept in this browser per card), copy the list, and quick
 * follow-ups (save as PDF, a shopping reminder, swap a meal).
 */

import { useState } from "react";
import { Check, ClipboardCopy, Clock, ShoppingBasket, Utensils } from "lucide-react";
import { groceryList, groceryText, mealPlanDays, mealPlanQuickActions, slotLabel } from "@/lib/agentic-v2/meal-plan";
import { CardSendNotice, useCardSend } from "./card-actions";
import { CARD_BUTTON, CardShell } from "./card-shell";
import { useTranslation } from "react-i18next";

const storageKey = (id) => `agentic-meal-plan:${id}`;

function loadChecked(id) {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(storageKey(id));
    const v = raw ? JSON.parse(raw) : null;
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function MealPlanCard({ card }) {
  const { t } = useTranslation("agents");
  const { canSend, trySend, notice } = useCardSend();
  const d = card.data || {};
  const days = mealPlanDays(d);
  const grocery = groceryList(d);
  // Remounted per card id (the registry keys cards by id), so a lazy read is enough.
  const [checked, setChecked] = useState(() => loadChecked(card.id));
  const [copied, setCopied] = useState(false);
  if (!days.length) return null;

  const toggle = (key) =>
    setChecked((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next[key]) delete next[key];
      try {
        localStorage.setItem(storageKey(card.id), JSON.stringify(next));
      } catch {
        /* private mode: ticks last for this visit */
      }
      return next;
    });
  const total = grocery.reduce((n, s) => n + s.items.length, 0);
  const done = grocery.reduce((n, s) => n + s.items.filter((it) => checked[it.key]).length, 0);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(groceryText(d, checked));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  const diet = Array.isArray(d.diet) ? d.diet.filter((x) => typeof x === "string").slice(0, 6) : [];
  const tips = Array.isArray(d.tips) ? d.tips.filter((x) => typeof x === "string").slice(0, 8) : [];

  return (
    <CardShell
      kind="meal_plan"
      className="w-full max-w-2xl"
      icon={Utensils}
      title={<span data-testid="meal-plan-title">{d.title || t("cards.mealPlan.title", "Meal plan")}</span>}
      subtitle={
        <span>
          {[t("cards.mealPlan.dayCount", { count: days.length, defaultValue_one: "{{count}} day", defaultValue_other: "{{count}} days" }), d.servings ? t("cards.mealPlan.servings", "{{n}} servings", { n: d.servings }) : null, ...diet].filter(Boolean).join(" · ")}
        </span>
      }
    >
      <ol className="grid gap-3 sm:grid-cols-2" aria-label={t("cards.mealPlan.days", "Days")}>
        {days.map((day) => (
          <li key={day.day} data-testid="meal-plan-day" className="rounded-xl bg-canvas px-3 py-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{day.label || t("cards.mealPlan.day", "Day {{n}}", { n: day.day })}</p>
            <ul className="mt-1 flex flex-col gap-1.5">
              {day.meals.map((m, i) => (
                <li key={i} data-testid="meal-plan-meal">
                  <span className="text-[11px] text-faint">{slotLabel(m.slot)}</span>
                  <span className="block text-sm text-ink">
                    {m.name}
                    {m.minutes ? (
                      <span className="ml-1.5 inline-flex items-center gap-0.5 text-[11px] text-faint">
                        <Clock className="h-3 w-3" aria-hidden /> {t("cards.mealPlan.minutes", "{{n}} min", { n: m.minutes })}
                      </span>
                    ) : null}
                    {m.calories ? <span className="ml-1.5 text-[11px] text-faint">{t("cards.mealPlan.calories", "{{n}} kcal", { n: m.calories })}</span> : null}
                  </span>
                  {m.note ? <span className="block text-xs text-muted">{m.note}</span> : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      {grocery.length ? (
        <section className="mt-3 rounded-xl bg-canvas px-3 py-2" aria-label={t("cards.mealPlan.groceryList", "Grocery list")} data-testid="meal-plan-grocery">
          <div className="mb-1 flex items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
              <ShoppingBasket className="h-3.5 w-3.5" aria-hidden /> {t("cards.mealPlan.groceryList", "Grocery list")}
              <span className="text-faint" data-testid="meal-plan-progress">
                {done}/{total}
              </span>
            </p>
            <button type="button" onClick={copy} className={CARD_BUTTON.ghost} data-testid="meal-plan-copy">
              {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <ClipboardCopy className="h-3.5 w-3.5" aria-hidden />} {copied ? t("common:actions.copied", "Copied") : t("cards.mealPlan.copyList", "Copy list")}
            </button>
          </div>
          <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            {grocery.map((s) => (
              <div key={s.section}>
                <p className="text-[11px] font-semibold text-faint">{s.section}</p>
                <ul>
                  {s.items.map((it) => (
                    <li key={it.key}>
                      <label className="flex min-h-[32px] cursor-pointer items-center gap-2 text-sm text-ink">
                        <input type="checkbox" checked={Boolean(checked[it.key])} onChange={() => toggle(it.key)} data-testid="grocery-item" className="h-4 w-4 accent-[var(--accent,#FF8A4C)]" />
                        <span className={checked[it.key] ? "text-faint line-through" : ""}>
                          {it.name}
                          {it.qty ? <span className="text-faint"> · {it.qty}</span> : null}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {tips.length ? (
        <ul className="mt-3 list-disc pl-5 text-xs text-muted" data-testid="meal-plan-tips">
          {tips.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      ) : null}

      {canSend ? (
        <div className="mt-5 flex flex-wrap items-center gap-2 sm:gap-3">
          {mealPlanQuickActions(d).map((a) => (
            <button key={a.id} type="button" data-action={a.id} className={CARD_BUTTON.secondary} onClick={() => trySend(a.text)}>
              {a.label}
            </button>
          ))}
        </div>
      ) : null}
      <CardSendNotice notice={notice} />
    </CardShell>
  );
}
