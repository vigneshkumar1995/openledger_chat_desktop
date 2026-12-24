"use client";

/**
 * An interactive answer (R2 O8, plan §3.3/§3.4 `panel`, the `show_panel`
 * tool): a short stack of OUR five components, drawn with the chat's own
 * widgets.
 *   chart    the ECharts chart widget (bar, line, area, pie, scatter)
 *   table    the sortable table widget
 *   stats    the stat tiles widget
 *   form     fields → "<form title>: field = value, …" sent as the user's
 *            next message; the sent values are kept on the card's state
 *            entry so a reload shows what was sent
 *   buttons  each sends its own message
 * Every component is checked again here (lib/agentic-v2/panel.js) and
 * anything unknown or malformed is dropped. Nothing is rendered as HTML.
 *
 * The earlier OpenUI stub (NEXT_PUBLIC_AGENTIC_OPENUI) is gone: the plan
 * keeps OpenUI off, and a `panel` card is now always this format. The
 * flag no longer does anything.
 */

import { useState } from "react";
import { Check, LayoutPanelTop, Send } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ChartWidget } from "@/components/chat/widgets/chart-widget";
import { StatsWidget } from "@/components/chat/widgets/stats-widget";
import { TableWidget } from "@/components/chat/widgets/table-widget";
import { chartWidgetData, formMessage, formValueText, missingFields, panelComponents, sentValues, statsWidgetData, tableWidgetData } from "@/lib/agentic-v2/panel";
import { input as INPUT } from "../modal";
import { CardSendNotice, useCardActions, useCardSend } from "./card-actions";
import { CARD_BUTTON, CardShell } from "./card-shell";
import { DiagramView, VerdictView } from "./panel-diagram";

function initialValues(form) {
  return Object.fromEntries(form.fields.map((f) => [f.name, f.kind === "checkbox" ? false : f.kind === "select" && f.required ? f.options[0] : ""]));
}

function SentForm({ form, values }) {
  const { t } = useTranslation("agents");
  const shown = values ? form.fields.filter((f) => f.kind === "checkbox" || formValueText(f, values[f.name])) : [];
  return (
    <div className="rounded-xl border border-line bg-canvas px-3 py-2" data-testid="panel-form-sent">
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <Check className="h-3.5 w-3.5 text-success" aria-hidden /> {t("cards.panel.sent", "Sent")}
      </p>
      {shown.length ? (
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          {shown.map((f) => (
            <div key={f.name} className="contents">
              <dt className="text-muted">{f.label}</dt>
              <dd className="break-words text-ink">{formValueText(f, values[f.name])}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

function PanelForm({ form, card, panelTitle }) {
  const { t } = useTranslation("agents");
  const { setCardState } = useCardActions();
  const { canSend, trySend, notice } = useCardSend();
  const [values, setValues] = useState(() => initialValues(form));
  const [sent, setSent] = useState(() => sentValues(card, form.id));
  const [missing, setMissing] = useState([]);
  const [busy, setBusy] = useState(false);
  // A form already sent (values kept on the card's state, or at least its id).
  const sentBefore = card.state === "done" && (card.state_entry?.form === form.id || Boolean(card.state_entry?.values?.[form.id]));
  if (sent || sentBefore) return <SentForm form={form} values={sent} />;

  const set = (name, v) => setValues((prev) => ({ ...prev, [name]: v }));
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const gaps = missingFields(form, values);
    setMissing(gaps);
    if (gaps.length) return;
    setBusy(true);
    try {
      if (await trySend(formMessage(form, values, panelTitle))) {
        const kept = Object.fromEntries(form.fields.map((f) => [f.name, f.kind === "checkbox" ? Boolean(values[f.name]) : formValueText(f, values[f.name])]));
        setSent(kept);
        setCardState?.(card, { state: "done", form: form.id, values: { ...(card.state_entry?.values || {}), [form.id]: kept } });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2" data-testid="panel-form" noValidate>
      {form.title ? <p className="text-sm font-medium text-ink">{form.title}</p> : null}
      {form.fields.map((f) => {
        const id = `panel-${card.id}-${form.id}-${f.name}`;
        if (f.kind === "checkbox") {
          return (
            <label key={f.name} htmlFor={id} className="flex items-center gap-2 text-sm text-ink">
              <input id={id} type="checkbox" checked={Boolean(values[f.name])} onChange={(e) => set(f.name, e.target.checked)} data-field={f.name} />
              {f.label}
            </label>
          );
        }
        return (
          <label key={f.name} htmlFor={id} className="flex flex-col gap-1">
            <span className="text-xs text-muted">
              {f.label}
              {f.required ? <span aria-hidden> *</span> : null}
            </span>
            {f.kind === "select" ? (
              <select id={id} className={INPUT} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)} data-field={f.name} required={f.required}>
                {f.required ? null : <option value="">—</option>}
                {f.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={id}
                className={INPUT}
                type={f.kind === "number" ? "number" : f.kind === "date" ? "date" : "text"}
                value={values[f.name]}
                onChange={(e) => set(f.name, e.target.value)}
                maxLength={500}
                required={f.required}
                data-field={f.name}
              />
            )}
          </label>
        );
      })}
      {missing.length ? (
        <p role="alert" className="text-sm text-danger" data-testid="panel-form-missing">
          {t("cards.panel.fillIn", "Fill in {{fields}}.", { fields: missing.join(", ") })}
        </p>
      ) : null}
      <div>
        <button type="submit" className={CARD_BUTTON.primary} disabled={!canSend || busy}>
          <Send className="h-3.5 w-3.5" aria-hidden /> {form.submit_label || t("cards.panel.send", "Send")}
        </button>
      </div>
      <CardSendNotice notice={notice} />
    </form>
  );
}

function PanelButtons({ items }) {
  const { canSend, trySend, notice } = useCardSend();
  const [sent, setSent] = useState(null);
  return (
    <div>
      <div className="flex flex-wrap gap-2" data-testid="panel-buttons">
        {items.map((b, i) => (
          <button
            key={`${i}:${b.label}`}
            type="button"
            className={CARD_BUTTON.secondary}
            disabled={!canSend || sent === i}
            onClick={async () => {
              if (await trySend(b.message)) setSent(i);
            }}
          >
            {b.label}
          </button>
        ))}
      </div>
      <CardSendNotice notice={notice} />
    </div>
  );
}

function PanelComponent({ c, card, panelTitle }) {
  switch (c.component) {
    case "chart":
      return <ChartWidget data={chartWidgetData(c)} />;
    case "table":
      return <TableWidget data={tableWidgetData(c)} />;
    case "stats":
      return <StatsWidget data={statsWidgetData(c)} />;
    case "form":
      return <PanelForm form={c} card={card} panelTitle={panelTitle} />;
    case "buttons":
      return <PanelButtons items={c.items} />;
    case "diagram":
      return <DiagramView diagram={c} />;
    case "verdict":
      return <VerdictView verdict={c} />;
    case "text":
      // A diagram or verdict that failed the checks (panel.js): plain text instead.
      return (
        <p className="text-sm text-muted" data-testid="panel-dropped">
          {c.text}
        </p>
      );
    default:
      return null;
  }
}

export function PanelCard({ card }) {
  const d = card?.data || {};
  const components = panelComponents(d);
  if (!components.length) return null;
  const title = typeof d.title === "string" && d.title.trim() ? d.title.trim().slice(0, 200) : null;
  return (
    <CardShell kind="panel" className="w-full max-w-2xl" icon={title ? LayoutPanelTop : null} title={title}>
      <div className="flex flex-col gap-3" data-testid="panel-components">
        {components.map((c, i) => (
          <div key={`${i}:${c.component}`} data-panel-component={c.component} className="min-w-0">
            <PanelComponent c={c} card={card} panelTitle={title} />
          </div>
        ))}
      </div>
    </CardShell>
  );
}
