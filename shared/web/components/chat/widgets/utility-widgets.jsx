/**
 * Time, JSON and Confirmation.
 */

"use client";

import { useState, useSyncExternalStore } from "react";
import { PrismAsyncLight } from "react-syntax-highlighter";
import { Check, Clock, X } from "lucide-react";
import { text } from "@/lib/chat/widgets/parse";
import { WidgetFrame } from "./widget-frame";
import { useTranslation } from "react-i18next";

/* ------------------------------- time ------------------------------- */

/**
 * ⚠️ THE MODEL DOES NOT KNOW THE TIME, so it must never supply one. It
 * names IANA zones ("Asia/Kolkata") and the CLOCK IS COMPUTED HERE, from
 * the reader's own machine. That inverts the usual risk: this is the one
 * widget whose data is guaranteed correct rather than merely plausible.
 *
 * Rendered only after mount. The first paint would otherwise show the
 * server's clock and then jump, and on a page rendered ahead of time it
 * would show a time that was never true for anyone.
 */
/**
 * The clock is an EXTERNAL MUTABLE SOURCE, so it is subscribed to rather
 * than copied into state on an effect — which is both the idiomatic
 * answer and the one the lint rules allow (`set-state-in-effect`).
 *
 * ⚠️ THE SNAPSHOT IS A STORED VALUE, NOT A READING OF THE CLOCK. Whole
 * seconds rather than a Date solves only half the problem: it survives
 * the identity comparison a fresh Date fails, but React calls
 * getSnapshot more than once per render and compares the results, so a
 * value recomputed from Date.now() differs whenever a second boundary
 * falls between two calls — "The result of getSnapshot should be cached
 * to avoid an infinite loop". Rare at 1s and constant at 60ms, which is
 * where it was first seen (see assistant-work-header.jsx), but the same
 * bug either way.
 *
 * So the interval stores the second here and getSnapshot only reads it.
 * One interval is shared by every clock on the page.
 */
let listeners = new Set();
let ticker = null;
let currentSecond = 0;

function subscribeToClock(listener) {
  listeners.add(listener);
  if (!ticker) {
    // Seeded so the first clock renders the time NOW rather than
    // rendering nothing until the first interval fires a second later.
    currentSecond = Math.floor(Date.now() / 1000);
    ticker = setInterval(() => {
      currentSecond = Math.floor(Date.now() / 1000);
      listeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  };
}

const clockSnapshot = () => currentSecond;
/** Nothing on the server: its clock is not the reader's. */
const serverSnapshot = () => 0;

function useNow() {
  const seconds = useSyncExternalStore(subscribeToClock, clockSnapshot, serverSnapshot);
  return seconds ? new Date(seconds * 1000) : null;
}

function zoneParts(date, timezone) {
  try {
    const time = new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
    const day = new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(date);
    return { time, day };
  } catch {
    // An unknown zone string is a model mistake, not a crash.
    return null;
  }
}

export function TimeWidget({ data }) {
  const { t } = useTranslation("chat");
  const zones = (Array.isArray(data.zones) && data.zones.length
    ? data.zones
    : [{ label: data.label, timezone: data.timezone }]
  )
    .filter((z) => z && typeof z === "object")
    .slice(0, 6);

  const now = useNow();
  const resolved = zones
    .map((z) => {
      const tz = text(z.timezone, 60) || Intl.DateTimeFormat().resolvedOptions().timeZone;
      return { label: text(z.label, 60) || tz, tz, parts: now ? zoneParts(now, tz) : null };
    })
    .filter((z) => !now || z.parts);

  return (
    <WidgetFrame title={data.title ? text(data.title, 120) : t("chat:widgets.titles.time", "Time")}>
      <ul className="divide-y divide-subtle">
        {resolved.map((z, i) => (
          <li key={i} className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="flex min-w-0 items-center gap-2">
              <Clock className="h-4 w-4 shrink-0 text-muted" aria-hidden />
              <span className="min-w-0">
                <span className="block truncate text-sm text-ink">{z.label}</span>
                <span className="block truncate text-xs text-muted">{z.tz}</span>
              </span>
            </span>
            <span className="shrink-0 text-right">
              {/* Empty until mounted — see useNow. */}
              <span className="block text-xl font-semibold tabular-nums text-ink">
                {z.parts ? z.parts.time : "--:--"}
              </span>
              <span className="block text-xs text-muted">{z.parts ? z.parts.day : ""}</span>
            </span>
          </li>
        ))}
      </ul>
    </WidgetFrame>
  );
}

/* ------------------------------- json ------------------------------- */

/**
 * Distinct from `toolresult`, which frames a payload as one tool's
 * answer. This is for JSON that is the subject in its own right, and it
 * reuses the code widget's Prism setup so the colours are the same ones
 * a ```json fence would get.
 */
export function JsonWidget({ data }) {
  const body = JSON.stringify(data.value !== undefined ? data.value : data, null, 2);
  return (
    <WidgetFrame
      title={data.title ? text(data.title, 120) : "JSON"}
      copyText={body}
    >
      <div className="overflow-x-auto px-4 py-3 text-[13px] leading-[1.5]">
        <PrismAsyncLight language="json" useInlineStyles={false} PreTag="pre" CodeTag="code">
          {body.length > 20000 ? `${body.slice(0, 20000)}\n…` : body}
        </PrismAsyncLight>
      </div>
    </WidgetFrame>
  );
}

/* --------------------------- confirmation --------------------------- */

/**
 * ⚠️ THIS CONFIRMS NOTHING ON ITS OWN. Sending a decision back to the
 * model needs `addToolResult`, and 45 of the gateway's 53 chat models
 * have no tool support — none of the Auto pool does. So the choice is
 * copied to the clipboard for the reader to send as their next message,
 * and the widget says so rather than implying an action was taken.
 */
export function ConfirmationWidget({ data }) {
  const { t } = useTranslation("chat");
  const yes = text(data.confirmLabel, 40) || t("chat:widgets.confirm.yes", "Yes");
  const no = text(data.cancelLabel, 40) || t("chat:widgets.confirm.no", "No");
  const [chosen, setChosen] = useState(null);

  const choose = (answer) => {
    setChosen(answer);
    navigator.clipboard
      .writeText(`${answer}: ${text(data.title || data.message, 200)}`)
      .catch(() => {});
  };

  return (
    <WidgetFrame title={data.title ? text(data.title, 120) : t("chat:widgets.titles.confirm", "Confirm")}>
      <div className="px-4 py-4">
        {data.message ? (
          <p className="text-sm leading-relaxed text-ink">{text(data.message, 600)}</p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => choose(yes)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
          >
            <Check className="h-3.5 w-3.5" aria-hidden />
            {yes}
          </button>
          <button
            type="button"
            onClick={() => choose(no)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-selected"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
            {no}
          </button>
        </div>
        <p className="mt-2 text-xs text-muted">
          {chosen
            ? t("chat:widgets.confirm.copied", "\"{{choice}}\" copied — send it as your next message to answer.", { choice: chosen })
            : t("chat:widgets.confirm.hint", "Your choice is copied to the clipboard so you can send it as your next message.")}
        </p>
      </div>
    </WidgetFrame>
  );
}
