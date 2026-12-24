/**
 * Alert widget — ```alert
 *
 *   { "level": "warning", "title": "…", "message": "…" }
 *
 * ⚠️ NEVER STATE BY COLOUR ALONE. Each level carries its own icon and a
 * text label as well as its hue, so the state survives colour-blindness,
 * greyscale and forced-colors. These status hues are reserved and are
 * never reused as chart series colours.
 */

"use client";

import { CheckCircle2, CircleAlert, Info } from "lucide-react";
import { text } from "@/lib/chat/widgets/parse";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";

const LEVELS = {
  info: { Icon: Info, label: msg("chat:widgets.alert.info", "Info"), className: "border-line bg-sunken text-ink", icon: "text-muted" },
  success: {
    Icon: CheckCircle2,
    label: msg("chat:widgets.alert.success", "Success"),
    className: "border-accent-border bg-accent-subtle text-ink",
    icon: "text-[color:var(--series-6)]",
  },
  warning: {
    Icon: Info,
    label: msg("chat:widgets.alert.warning", "Warning"),
    className: "border-info-line bg-info-surface text-ink",
    icon: "text-info",
  },
  error: {
    Icon: CircleAlert,
    label: msg("chat:widgets.alert.error", "Error"),
    className: "border-danger/40 bg-danger/10 text-ink",
    icon: "text-danger",
  },
};

export function AlertWidget({ data }) {
  const { t } = useTranslation("chat");
  const level = LEVELS[String(data.level || "info").toLowerCase()] || LEVELS.info;
  const { Icon } = level;

  return (
    <div
      role="note"
      aria-label={tm(t, level.label)}
      className={`ethos-widget my-3 flex items-start gap-3 rounded-xl border px-4 py-3 ${level.className}`}
    >
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${level.icon}`} aria-hidden />
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold">
          {data.title ? text(data.title, 120) : tm(t, level.label)}
        </div>
        <div className="mt-0.5 leading-relaxed text-muted">{text(data.message, 600)}</div>
      </div>
    </div>
  );
}
