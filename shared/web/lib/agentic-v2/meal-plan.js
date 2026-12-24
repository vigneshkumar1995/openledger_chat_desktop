/**
 * Meal plan card helpers: `{title, servings, diet?, days:[{day, label?,
 * meals:[{slot, name, note?, minutes?, calories?}]}], grocery?:[{section,
 * items:[{name, qty?}]}], tips?}`. Pure; client + server safe.
 */

import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";

export const MEAL_SLOTS = ["breakfast", "lunch", "dinner", "snack"];
/* English for the model (mealPlanRef); slotLabel() is the shown, translated word. */
const SLOT_LABEL = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };
const englishSlot = (slot) => SLOT_LABEL[slot] || "Meal";
const SLOT_MSG = {
  breakfast: msg("agents:lib.mealPlan.slot.breakfast", "Breakfast"),
  lunch: msg("agents:lib.mealPlan.slot.lunch", "Lunch"),
  dinner: msg("agents:lib.mealPlan.slot.dinner", "Dinner"),
  snack: msg("agents:lib.mealPlan.slot.snack", "Snack"),
};
export const slotLabel = (slot) => (SLOT_MSG[slot] ? tx(SLOT_MSG[slot].key, SLOT_MSG[slot].defaultValue) : tx("agents:lib.mealPlan.slot.meal", "Meal"));

const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);
const plain = (s, n) => String(s || "").replace(/[\[\]\n\r]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

export function mealPlanDays(data) {
  return (Array.isArray(data?.days) ? data.days : []).slice(0, 14).map((d, i) => ({
    day: Number.isFinite(Number(d?.day)) ? Number(d.day) : i + 1,
    label: str(d?.label, 40) || null,
    meals: (Array.isArray(d?.meals) ? d.meals : [])
      .filter((m) => m && str(m.name, 160))
      .slice(0, 6)
      .map((m) => ({ slot: MEAL_SLOTS.includes(m.slot) ? m.slot : "meal", name: str(m.name, 160), note: str(m.note, 400) || null, minutes: num(m.minutes), calories: num(m.calories) })),
  })).filter((d) => d.meals.length);
}

/** Grocery sections with a stable key per item (for ticking off). */
export function groceryList(data) {
  return (Array.isArray(data?.grocery) ? data.grocery : []).slice(0, 15).map((s, si) => ({
    section: str(s?.section, 60) || tx("agents:lib.mealPlan.otherSection", "Other"),
    items: (Array.isArray(s?.items) ? s.items : [])
      .filter((it) => it && str(it.name, 120))
      .slice(0, 40)
      .map((it, ii) => ({ key: `${si}:${ii}`, name: str(it.name, 120), qty: str(it.qty, 40) || null })),
  })).filter((s) => s.items.length);
}

/** The grocery list as plain text (copy / share), unticked items only when `checked` is given. */
export function groceryText(data, checked = null) {
  const lines = [];
  for (const s of groceryList(data)) {
    const items = s.items.filter((it) => !checked || !checked[it.key]);
    if (!items.length) continue;
    lines.push(`${s.section}:`);
    for (const it of items) lines.push(`- ${it.name}${it.qty ? ` (${it.qty})` : ""}`);
  }
  return lines.join("\n");
}

/** One bracketed line (≤ 1 500 chars) so follow-ups ("make this a PDF", "swap Tuesday") work without re-planning. */
export function mealPlanRef(data) {
  const days = mealPlanDays(data).map((d) => `${d.label || `Day ${d.day}`}: ${d.meals.map((m) => `${englishSlot(m.slot)} ${plain(m.name, 50)}`).join("; ")}`);
  if (!days.length) return "";
  const diet = Array.isArray(data?.diet) && data.diet.length ? ` (${data.diet.slice(0, 5).map((x) => plain(x, 30)).join(", ")})` : "";
  return `[meal plan "${plain(data?.title || "meal plan", 80)}"${diet}, ${num(data?.servings) || 2} servings: ${days.join(" | ")}]`.slice(0, 1500);
}

export function mealPlanQuickActions(data) {
  const title = plain(data?.title || "this meal plan", 80);
  return [
    { id: "document", label: tx("agents:lib.mealPlan.actions.document", "Save as PDF"), text: `Turn the meal plan "${title}" into a PDF document with the grocery list.` },
    { id: "reminder", label: tx("agents:lib.mealPlan.actions.reminder", "Remind me to shop"), text: "Remind me to do the grocery shopping for this meal plan on Saturday at 10am." },
    { id: "swap", label: tx("agents:lib.mealPlan.actions.swap", "Swap a meal"), text: "Swap one meal in this plan for something quicker." },
  ];
}
