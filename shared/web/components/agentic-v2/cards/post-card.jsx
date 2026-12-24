"use client";

/**
 * Social post copy (G9, plan §3.3 `post`): one tab per platform, each
 * variant with its text, hashtags, a Copy button and the character count
 * against the platform's limit. An optional matching image sits on top.
 */

import { useState } from "react";
import { Check, Copy, Megaphone } from "lucide-react";
import { postTabs } from "@/lib/agentic-v2/posts";
import { imageSrc } from "./image-card";
import { CARD_BUTTON, CardShell } from "./card-shell";
import { useTranslation } from "react-i18next";

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function PostCard({ card, copy = copyToClipboard }) {
  const { t } = useTranslation("agents");
  const d = card.data || {};
  const tabs = postTabs(d);
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState(null);
  if (!tabs.length) return null;
  const tab = tabs[Math.min(active, tabs.length - 1)];
  const src = d.image ? imageSrc(d.image) : null;

  async function onCopy(key, text) {
    if (await copy(text)) {
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    }
  }

  return (
    <CardShell kind="post" flush className="w-full max-w-xl">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- proxied/signed asset
        <img src={src} alt={t("cards.post.imageAlt", "Image for the post")} loading="lazy" decoding="async" className="block max-h-72 w-full object-cover" data-testid="post-image" />
      ) : null}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-line px-2 pt-3 sm:px-4" role="tablist" aria-label={t("cards.post.platforms", "Platforms")}>
        <Megaphone className="mx-2 h-5 w-5 shrink-0 text-brand" aria-hidden />
        {tabs.map((p, i) => (
          <button
            key={p.platform}
            type="button"
            role="tab"
            aria-selected={i === active}
            data-platform={p.platform}
            onClick={() => setActive(i)}
            className={`-mb-px shrink-0 rounded-t-lg border-b-2 px-3 py-2 text-sm font-medium transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${i === active ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <ul className="flex flex-col divide-y divide-line" role="tabpanel" aria-label={tab.label}>
        {tab.variants.map((v, i) => {
          const key = `${tab.platform}:${i}`;
          return (
            <li key={key} className="px-4 py-4 sm:px-6" data-testid="post-variant">
              {tab.variants.length > 1 ? <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-faint">{t("cards.post.option", "Option {{n}}", { n: i + 1 })}</p> : null}
              <p className="whitespace-pre-wrap text-ink" data-testid="post-text">
                {v.copy}
              </p>
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className={`text-xs tabular-nums ${v.over ? "font-semibold text-danger" : "text-faint"}`} data-testid="post-chars" data-over={String(v.over)}>
                  {v.limit ? `${v.chars} / ${v.limit}` : t("cards.post.characters", "{{n}} characters", { n: v.chars })}
                  {v.over ? t("cards.post.tooLong", " · too long") : ""}
                </span>
                <button
                  type="button"
                  onClick={() => onCopy(key, v.copy)}
                  className={CARD_BUTTON.ghost}
                >
                  {copied === key ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
                  {copied === key ? t("common:actions.copied", "Copied") : t("common:actions.copy", "Copy")}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </CardShell>
  );
}
