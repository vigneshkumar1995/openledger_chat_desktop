/**
 * List widgets — checklist, calendar, terminal, tool result, audio,
 * calculator and a form.
 *
 * ⚠️ THE INTERACTIVE ONES ARE CLIENT-ONLY. Ticking a checklist item or
 * filling a form changes nothing the model can see: sending a result
 * back is `addToolResult`, and only 8 of the gateway's 53 chat models
 * support tool calling — none of the Auto pool. Rather than pretend, a
 * form's submit copies its values into the composer so the user sends
 * them as their next message, which works on every model.
 */

"use client";

import { useState } from "react";
import { Calendar, Check } from "lucide-react";
import { num, safeUrl, text } from "@/lib/chat/widgets/parse";
import { WidgetFrame } from "./widget-frame";
import { SourceLine } from "./shared";
import { useTranslation } from "react-i18next";

/* ---------------------------- checklist ----------------------------- */

export function ChecklistWidget({ data }) {
  const { t } = useTranslation("chat");
  const initial = data.items.map((i) => Boolean(i && typeof i === "object" && i.done));
  const [done, setDone] = useState(initial);
  const items = data.items.filter((i) => i).slice(0, 30);
  const completed = done.filter(Boolean).length;

  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : t("chat:widgets.titles.checklist", "Checklist")}
      subtitle={t("chat:widgets.checklist.progress", "{{completed}} of {{total}} done", { completed, total: items.length })}
      copyText={items
        .map((i, n) => `- [${done[n] ? "x" : " "}] ${text(typeof i === "string" ? i : i.label)}`)
        .join("\n")}
    >
      <ul className="divide-y divide-subtle">
        {items.map((item, i) => {
          const label = text(typeof item === "string" ? item : item.label, 200);
          const checked = done[i];
          return (
            <li key={i}>
              <button
                type="button"
                onClick={() => setDone((prev) => prev.map((v, n) => (n === i ? !v : v)))}
                aria-pressed={checked}
                className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-selected"
              >
                <span
                  className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border ${
                    checked ? "border-transparent bg-accent text-on-accent" : "border-strong"
                  }`}
                  aria-hidden
                >
                  {checked ? <Check className="h-3 w-3" /> : null}
                </span>
                <span className={`text-sm ${checked ? "text-muted line-through" : "text-ink"}`}>
                  {label}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </WidgetFrame>
  );
}

/* ----------------------------- calendar ----------------------------- */

export function CalendarWidget({ data }) {
  const { t } = useTranslation("chat");
  const events = data.events.filter((e) => e && typeof e === "object").slice(0, 20);
  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : t("chat:widgets.titles.schedule", "Schedule")}
      subtitle={
        data.source
          ? text(data.source, 80)
          : t("chat:widgets.calendar.eventCount", {
            count: events.length,
            defaultValue_one: "{{count}} event",
            defaultValue_other: "{{count}} events",
          })
      }
      copyText={events.map((e) => `${text(e.date)} ${text(e.time)} — ${text(e.title)}`).join("\n")}
    >
      <ul className="divide-y divide-subtle">
        {events.map((e, i) => (
          <li key={i} className="flex items-start gap-3 px-4 py-3">
            <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-ink">{text(e.title, 140)}</div>
              <div className="truncate text-xs text-muted">
                {[text(e.date, 40), text(e.time, 40), text(e.location, 80)].filter(Boolean).join(" · ")}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </WidgetFrame>
  );
}

/* ----------------------- terminal & tool result ---------------------- */

export function TerminalWidget({ data }) {
  const { t } = useTranslation("chat");
  const command = text(data.command, 400);
  const output = text(data.output, 8000);
  const failed = num(data.exitCode) !== null && num(data.exitCode) !== 0;

  return (
    <WidgetFrame
      title={t("chat:widgets.titles.terminal", "Terminal")}
      subtitle={failed ? t("chat:widgets.terminal.exited", "exited {{code}}", { code: num(data.exitCode) }) : undefined}
      copyText={[command, output].filter(Boolean).join("\n")}
    >
      <pre className="overflow-x-auto px-4 py-3 font-[family-name:var(--font-roboto-mono),ui-monospace,monospace] text-[13px] leading-[1.5]">
        {command ? (
          <div className="text-ink">
            <span className="select-none text-muted">$ </span>
            {command}
          </div>
        ) : null}
        {output ? <div className="whitespace-pre-wrap text-muted">{output}</div> : null}
      </pre>
    </WidgetFrame>
  );
}

export function ToolResultWidget({ data }) {
  const { t } = useTranslation("chat");
  const body =
    typeof data.result === "string" ? data.result : JSON.stringify(data.result ?? {}, null, 2);
  return (
    <WidgetFrame
      title={text(data.name, 120) || t("chat:widgets.titles.toolResult", "Tool result")}
      subtitle={data.status ? text(data.status, 40) : undefined}
      copyText={body}
    >
      <pre className="overflow-x-auto px-4 py-3 font-[family-name:var(--font-roboto-mono),ui-monospace,monospace] text-[13px] leading-[1.5] text-ink">
        {text(body, 8000)}
      </pre>
    </WidgetFrame>
  );
}

/* ------------------------------ audio ------------------------------- */

/**
 * The browser's own player, not a bespoke one. Native controls bring
 * keyboard support, captions, playback rate and OS media keys for free,
 * and a hand-built transport reliably ships with none of them.
 */
export function AudioWidget({ data }) {
  const { t } = useTranslation("chat");
  /* Model-written, like every other widget URL: only http(s) reaches the
     element (see safeUrl). Anything else shows a plain line instead. */
  const src = safeUrl(data.src);
  return (
    <WidgetFrame
      title={text(data.title, 120) || t("chat:widgets.titles.audio", "Audio")}
      subtitle={[text(data.artist, 60), text(data.duration, 20)].filter(Boolean).join(" · ") || undefined}
    >
      <div className="px-4 py-3">
        {src ? (
          <audio src={src} controls preload="none" className="w-full">
            {t("chat:widgets.audio.unsupported", "Your browser doesn’t support this audio format.")}
          </audio>
        ) : (
          <p className="text-sm text-muted">This audio can’t be played here.</p>
        )}
      </div>
    </WidgetFrame>
  );
}

/* ---------------------------- calculator ---------------------------- */

export function CalculatorWidget({ data }) {
  const { t } = useTranslation("chat");
  const rows = data.rows.filter((r) => r && typeof r === "object").slice(0, 20);
  const total = data.total;
  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : t("chat:widgets.titles.calculation", "Calculation")}
      copyText={rows.map((r) => `${text(r.label)}: ${text(r.value)}`).join("\n")}
    >
      <dl className="px-4 py-3 text-sm">
        {rows.map((r, i) => (
          <div key={i} className="flex items-baseline justify-between gap-4 py-1">
            <dt className="min-w-0 truncate text-muted">{text(r.label, 120)}</dt>
            <dd className="shrink-0 tabular-nums text-ink">{text(r.value, 40)}</dd>
          </div>
        ))}
        {total !== undefined ? (
          <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-line pt-2">
            <dt className="font-semibold text-ink">{text(data.totalLabel, 60) || t("chat:widgets.calculator.total", "Total")}</dt>
            <dd className="font-semibold tabular-nums text-ink">{text(total, 40)}</dd>
          </div>
        ) : null}
      </dl>
      <div className="px-4 pb-3">
        <SourceLine source={data.note} />
      </div>
    </WidgetFrame>
  );
}

/* ------------------------------- form ------------------------------- */

export function FormWidget({ data }) {
  const { t } = useTranslation("chat");
  const fields = data.fields.filter((f) => f && typeof f === "object").slice(0, 12);
  const [values, setValues] = useState({});
  const [sent, setSent] = useState(false);

  /**
   * Submitting puts the answers on the clipboard rather than posting
   * them anywhere. There is no endpoint to post to, and the model cannot
   * receive them without tool support — saying so plainly beats a button
   * that appears to submit and silently does nothing.
   */
  const submit = () => {
    const summary = fields
      .map((f, i) => `${text(f.label || f.name, 60)}: ${values[i] ?? ""}`)
      .join("\n");
    navigator.clipboard.writeText(summary).catch(() => {});
    setSent(true);
  };

  return (
    <WidgetFrame title={data.title ? text(data.title, 120) : t("chat:widgets.titles.form", "Form")}>
      <div className="space-y-3 px-4 py-4">
        {fields.map((f, i) => (
          <label key={i} className="block">
            <span className="mb-1 block text-xs text-muted">{text(f.label || f.name, 80)}</span>
            {f.type === "textarea" ? (
              <textarea
                rows={3}
                value={values[i] ?? ""}
                placeholder={text(f.placeholder, 80)}
                onChange={(e) => setValues((v) => ({ ...v, [i]: e.target.value }))}
                className="w-full resize-none rounded-lg border border-line bg-raised px-3 py-2 text-sm text-ink outline-none focus:border-strong"
              />
            ) : (
              <input
                type={["text", "number", "email", "url", "date"].includes(f.type) ? f.type : "text"}
                value={values[i] ?? ""}
                placeholder={text(f.placeholder, 80)}
                onChange={(e) => setValues((v) => ({ ...v, [i]: e.target.value }))}
                className="w-full rounded-lg border border-line bg-raised px-3 py-2 text-sm text-ink outline-none focus:border-strong"
              />
            )}
          </label>
        ))}
        <button
          type="button"
          onClick={submit}
          className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
        >
          {sent ? t("chat:widgets.form.copied", "Copied — paste to send") : text(data.submitLabel, 40) || t("chat:widgets.form.copyAnswers", "Copy answers")}
        </button>
        <p className="text-xs text-muted">
          {t("chat:widgets.form.hint", "Your answers are copied to the clipboard so you can paste them into your next message.")}
        </p>
      </div>
    </WidgetFrame>
  );
}

/**
 * List widget — ```list
 *
 *   { "title": "…", "ordered": false,
 *     "items": ["Plain string", { "text": "Heading", "subtext": "detail" }] }
 *
 * Also reads a markdown list or JSONL straight from the fence body (see
 * CHAINS in lib/chat/widgets/parse.js), which is what a model usually
 * writes when asked for a list.
 *
 * Items are strings OR objects on purpose: a bare list of names is the
 * common case and should not have to be dressed up as objects, while a
 * list of things WITH detail should not have to fake it with a dash.
 */
export function ListWidget({ data }) {
  const { t } = useTranslation("chat");
  const ordered = Boolean(data.ordered);
  const items = data.items
    .map((item) => {
      if (item === null || item === undefined) return null;
      if (typeof item === "object") {
        const label = text(item.text ?? item.label ?? item.title ?? item.name, 300);
        return label ? { label, subtext: text(item.subtext ?? item.description, 300) } : null;
      }
      return { label: text(item, 300), subtext: "" };
    })
    .filter(Boolean)
    .slice(0, 50);

  if (!items.length) return null;
  const List = ordered ? "ol" : "ul";

  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : t("chat:widgets.titles.list", "List")}
      copyText={items.map((i) => i.label).join("\n")}
    >
      <List className="m-0 list-none space-y-2.5 px-4 py-3.5">
        {items.map((item, i) => (
          <li key={`${item.label}-${i}`} className="flex gap-3 text-sm">
            {/* The marker is drawn rather than left to the browser: a
                native list marker sits outside the padding box and does
                not line up with the wrapped second line. */}
            <span className="mt-0.5 shrink-0 text-xs font-semibold tabular-nums text-muted">
              {ordered ? `${i + 1}.` : "•"}
            </span>
            <span className="min-w-0">
              <span className="text-ink">{item.label}</span>
              {item.subtext ? (
                <span className="mt-0.5 block text-xs text-muted">{item.subtext}</span>
              ) : null}
            </span>
          </li>
        ))}
      </List>
    </WidgetFrame>
  );
}

/**
 * Timeline widget — ```timeline
 *
 *   { "title": "…", "events": [
 *       { "date": "2024-03", "title": "Launched", "description": "…" }, … ] }
 *
 * Also reads a markdown list of `2024-03 — Launched` lines, or one JSON
 * event per line, because that is what a model writes when asked for a
 * timeline without being told a schema.
 *
 * ⚠️ THE ORDER IS THE MODEL'S, NOT SORTED. Dates arrive as free text —
 * "Q3 2024", "March", "2024-03" — and there is no parse that orders all
 * three without inventing meaning. A model listing events narrates them
 * in the order it intends; re-sorting on a half-understood date would
 * silently rewrite that.
 */
export function TimelineWidget({ data }) {
  const { t } = useTranslation("chat");
  const events = data.events
    .map((e) => {
      if (!e || typeof e !== "object") return null;
      const title = text(e.title ?? e.label ?? e.name ?? e.event, 200);
      const date = text(e.date ?? e.time ?? e.when ?? e.year, 60);
      if (!title && !date) return null;
      return { date, title, description: text(e.description ?? e.detail ?? e.summary, 400) };
    })
    .filter(Boolean)
    .slice(0, 24);

  if (!events.length) return null;

  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : t("chat:widgets.titles.timeline", "Timeline")}
      copyText={events.map((e) => [e.date, e.title].filter(Boolean).join(" — ")).join("\n")}
    >
      <ol className="m-0 list-none px-4 py-3.5">
        {events.map((e, i) => (
          <li key={`${e.date}-${e.title}-${i}`} className="relative flex gap-3 pb-5 last:pb-0">
            {/* The rail is drawn per item and stops on the last one, so
                it never hangs below the final event like a loose thread. */}
            {i < events.length - 1 ? (
              <span
                aria-hidden
                className="absolute left-[5px] top-3 bottom-0 w-px bg-line"
              />
            ) : null}
            <span
              aria-hidden
              className="relative mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full border border-line-strong bg-raised"
            />
            <span className="min-w-0 flex-1">
              {e.date ? (
                <span className="block text-xs font-semibold tabular-nums text-muted">{e.date}</span>
              ) : null}
              {e.title ? <span className="block text-sm text-ink">{e.title}</span> : null}
              {e.description ? (
                <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                  {e.description}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </WidgetFrame>
  );
}
