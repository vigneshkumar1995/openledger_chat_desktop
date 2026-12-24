"use client";

/**
 * In-chat connector suggestions: "Connect <Title> to use it here".
 * ------------------------------------------------------------------
 * useConnectorSuggestions() loads the list once per screen, and only when
 * the screen allows it (a synced chat, signed in; never temporary, device,
 * the extension's panel or a public share). It matches what the user sent
 * against each entry's keywords in the browser (matchSuggestion) — nothing
 * goes to a model. A dismissal is kept in localStorage for 30 days under the
 * signed-in account's scope (userScope, as the thread repository does).
 *
 * ConnectorSuggestionChip renders under a finished answer from the screen's
 * `connectorSuggestion` card action: at most one chip per turn.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { browsePath, matchSuggestion, publicSuggestions, readDismissals, saveDismissal } from "@/lib/agentic-v2/connector-catalog";
import { signedInUserId, userScope } from "@/lib/agentic-v2/thread-repository";
import { ConnectorIcon } from "./connector-icon";
import { useTranslation } from "react-i18next";

/**
 * @param {object} p
 * @param {{connectorSuggestions?: () => Promise<object[]>}} p.api
 * @param {boolean} p.enabled  synced chat on the main app (not temporary/device/extension)
 * @param {() => (string|number|null)} [p.getUserId]
 * @returns {{match: (text: string) => object|null, dismiss: (id: string) => void} | null}  null until loaded / when off
 */
export function useConnectorSuggestions({ api, enabled, getUserId = signedInUserId }) {
  const scope = enabled ? userScope(getUserId()) : null;
  const [loaded, setLoaded] = useState(null); // {scope, items, dismissed}
  const asked = useRef(null);

  useEffect(() => {
    if (!scope || asked.current === scope || typeof api?.connectorSuggestions !== "function") return;
    asked.current = scope;
    Promise.resolve()
      .then(() => api.connectorSuggestions())
      .then((list) => publicSuggestions({ items: list }).items)
      .catch(() => [])
      .then((items) => asked.current === scope && setLoaded({ scope, items, dismissed: readDismissals(scope) }));
  }, [scope, api]);

  const dismiss = useCallback((id) => setLoaded((cur) => (cur && cur.scope === scope ? { ...cur, dismissed: saveDismissal(scope, id) } : cur)), [scope]);
  const current = scope && loaded?.scope === scope && loaded.items.length ? loaded : null;
  return useMemo(() => (current ? { match: (text) => matchSuggestion(text, current.items, { dismissed: current.dismissed }), dismiss } : null), [current, dismiss]);
}

/** {id, title, icon_url} + onDismiss → the chip. */
export function ConnectorSuggestionChip({ suggestion, onDismiss }) {
  const { t } = useTranslation("agents");
  if (!suggestion?.id || !suggestion.title) return null;
  return (
    <div className="inline-flex max-w-full items-center gap-1 self-start rounded-full border border-line bg-raised py-0.5 pl-1 pr-1 text-xs text-muted" data-testid="connector-suggestion" data-suggestion-id={suggestion.id}>
      <a href={browsePath(suggestion.id)} className="inline-flex min-w-0 items-center gap-1.5 rounded-full px-1 py-0.5 hover:text-ink" data-testid="connector-suggestion-link">
        <ConnectorIcon url={suggestion.icon_url} className="h-5 w-5 rounded-full" iconClassName="h-3 w-3" />
        <span className="truncate">{t("connectorSuggestion.connect", "Connect {{title}} to use it here", { title: suggestion.title })}</span>
      </a>
      {onDismiss ? (
        <button
          type="button"
          onClick={() => onDismiss(suggestion.id)}
          aria-label={t("connectorSuggestion.dismiss.aria", "Don't suggest {{title}}", { title: suggestion.title })}
          title={t("connectorSuggestion.dismiss.title", "Don't suggest this")}
          className="grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-selected hover:text-ink"
          data-testid="connector-suggestion-dismiss"
        >
          <X className="h-3 w-3" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
