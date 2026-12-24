"use client";

import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";

/** config.href with the catalog's own prefill as `q` (the same deep link the landing hero uses for /chat). Never user text. */
export function linkHref(href, prefill) {
  if (!prefill) return href;
  const url = new URL(href, "https://local.invalid");
  url.searchParams.set("q", prefill);
  return `${url.pathname}${url.search}${url.hash}`;
}

/** A card that opens another part of the app (chat persona, Compare Mode, private chat). */
export function LinkWorkspace({ tool }) {
  const { t } = useTranslation("tools");
  return (
    <div className="ws-card ws-pad ws-link">
      {/* eslint-disable-next-line @next/next/no-img-element -- fixed-size decorative mascot from /public */}
      <img src="/tools-hub/octo-small.webp" alt="" width={56} height={54} />
      <div className="min-w-0 flex-1">
        <p className="ws-link-title">{tool.name}</p>
        <p className="ws-note">{tool.summary}</p>
      </div>
      <a className="ws-btn ws-btn-dk" href={linkHref(tool.config.href, tool.config.prefill)}>
        {t("tools:workspace.openTool", "Open {{name}}", { name: tool.name })} <ArrowRight className="h-4 w-4" aria-hidden />
      </a>
    </div>
  );
}
