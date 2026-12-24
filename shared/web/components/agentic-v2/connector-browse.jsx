"use client";

/**
 * Connectors → Browse: find a public connector and add it.
 * ------------------------------------------------------------------
 * A search box, category chips, then Featured (checked by us) and
 * Community results ("Not verified", with a warning). "Load more" pages
 * with the cursor. Add → POST mcp {kind:"custom", catalog_id} (an access
 * key field first when the entry needs one) → the app's sign-in page, or
 * done. `target` (?browse=<id>, from a chat suggestion) highlights that
 * entry. Icons are https only, loaded lazily with no referrer; anything
 * else, or a broken image, is the Plug icon.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, Loader2, Plus, Search, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MAX_CONNECTOR_TOKEN, isAuthorizeUrl } from "@/lib/agentic-v2/connectors";
import { AUTH_HINT_WORDS, CATALOG_CATEGORIES, MAX_CATALOG_QUERY, categoryLabel, communityWarning } from "@/lib/agentic-v2/connector-catalog";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { ConnectorIcon } from "./connector-icon";
import { btn, btnPrimary, input } from "./modal";

const SEARCH_DELAY_MS = 300;

export function ConnectorBrowse({ api, target = null, navigate, onAdded }) {
  const { t } = useTranslation("agents");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState(null);
  const [page, setPage] = useState({ status: "loading", items: [], next: null }); // loading | ready | failed | unavailable
  const [more, setMore] = useState(false);
  const [pinned, setPinned] = useState(null); // the ?browse= entry when it isn't in the results
  const [busy, setBusy] = useState(null); // catalog id being added
  const [added, setAdded] = useState(() => new Set());
  const [cardError, setCardError] = useState(null); // {id, text}
  const seq = useRef(0);
  const targetLooked = useRef(false);

  const load = useCallback(
    async ({ query, cat, cursor }) => {
      const mine = ++seq.current;
      if (cursor) setMore(true);
      else setPage((p) => ({ ...p, status: "loading" }));
      try {
        const res = await api.connectorCatalog({ q: query || undefined, category: cat || undefined, cursor: cursor || undefined });
        if (mine !== seq.current) return null;
        if (res?.available === false) {
          setPage({ status: "unavailable", items: [], next: null });
          return null;
        }
        const items = Array.isArray(res?.items) ? res.items : [];
        setPage((p) => {
          const seen = new Set(cursor ? p.items.map((i) => i.id) : []);
          return { status: "ready", items: cursor ? [...p.items, ...items.filter((i) => !seen.has(i.id))] : items, next: res?.next_cursor || null };
        });
        return items;
      } catch {
        if (mine !== seq.current) return null;
        if (cursor) setCardError({ id: "more", text: t("connectorBrowse.errors.more", "Couldn't load more. Try again.") });
        else setPage({ status: "failed", items: [], next: null });
        return null;
      } finally {
        if (cursor && mine === seq.current) setMore(false);
      }
    },
    [api, t],
  );

  // First load at once; a typed search waits a moment.
  const firstLoad = useRef(true);
  useEffect(() => {
    const now = firstLoad.current;
    firstLoad.current = false;
    const timer = setTimeout(
      async () => {
        const items = await load({ query: q.trim(), cat: category });
        // A suggestion's entry not on the first page: look among the featured ones once.
        if (!target || targetLooked.current || !items) return;
        targetLooked.current = true;
        if (items.some((i) => i.id === target)) return;
        try {
          const res = await api.connectorCatalog({ featured: true });
          const hit = (res?.items || []).find((i) => i.id === target);
          if (hit) setPinned(hit);
        } catch {
          /* the list is still there */
        }
      },
      now ? 0 : SEARCH_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [q, category, load, target, api]);

  // Bring the suggested entry into view once it's drawn.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!target || scrolled.current || typeof document === "undefined") return;
    const el = document.querySelector(`[data-catalog-id="${target}"]`);
    if (el) {
      scrolled.current = true;
      el.scrollIntoView?.({ block: "center", behavior: "smooth" });
    }
  });

  async function add(item, token) {
    setBusy(item.id);
    setCardError(null);
    try {
      const out = await api.startMcp({ kind: "custom", catalog_id: item.id, ...(token ? { token } : {}) });
      if (out?.next === "oauth") {
        if (!isAuthorizeUrl(out.url, "custom")) throw new Error("no url");
        navigate(out.url);
        return true; // the page is going to the sign-in
      }
      if (out?.next !== "done") throw new Error("bad reply");
      setAdded((s) => new Set(s).add(item.id));
      setBusy(null);
      onAdded?.(item);
      return true;
    } catch (err) {
      setCardError({ id: item.id, text: friendlyError(err, t("connectorBrowse.errors.add", "Couldn't add {{title}}. Try again.", { title: item.title })) });
      setBusy(null);
      return false;
    }
  }

  const items = pinned && !page.items.some((i) => i.id === pinned.id) ? [pinned, ...page.items] : page.items;
  const featured = items.filter((i) => i.featured && i.verified);
  const community = items.filter((i) => !(i.featured && i.verified));
  const card = (item) => (
    <CatalogCard
      key={item.id}
      item={item}
      highlighted={item.id === target}
      busy={busy}
      added={added.has(item.id)}
      error={cardError?.id === item.id ? cardError.text : null}
      onAdd={(token) => add(item, token)}
    />
  );

  if (page.status === "unavailable") {
    return (
      <p className="py-6 text-sm text-faint" data-testid="browse-unavailable">
        {t("connectorBrowse.unavailable", "Browse isn't available yet. You can still add a server you trust under Custom connector.")}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4" data-testid="connector-browse">
      <div className="flex flex-col gap-2">
        <label className="flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
          <input
            type="search"
            value={q}
            maxLength={MAX_CATALOG_QUERY}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("connectorBrowse.search", "Search connectors")}
            aria-label={t("connectorBrowse.search", "Search connectors")}
            className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none"
            data-testid="browse-search"
          />
        </label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("connectorBrowse.categories", "Categories")} data-testid="browse-categories">
          {[null, ...CATALOG_CATEGORIES].map((c) => (
            <button
              key={c || "all"}
              type="button"
              aria-pressed={category === c ? "true" : "false"}
              onClick={() => setCategory(c)}
              className={`h-7 rounded-full border px-2.5 text-xs transition ${category === c ? "border-accent bg-selected text-ink" : "border-line text-muted hover:bg-selected hover:text-ink"}`}
              data-testid="browse-category"
            >
              {c ? categoryLabel(c) : t("connectorBrowse.all", "All")}
            </button>
          ))}
        </div>
      </div>

      {page.status === "loading" && !items.length ? <p className="py-4 text-sm text-faint">{t("connectorBrowse.loading", "Loading…")}</p> : null}
      {page.status === "failed" ? (
        <p role="alert" className="text-sm text-danger" data-testid="browse-error">
          {t("connectorBrowse.errors.load", "Couldn't load connectors. Try again.")}
        </p>
      ) : null}
      {page.status === "ready" && !items.length ? (
        <p className="py-4 text-sm text-faint" data-testid="browse-empty">
          {t("connectorBrowse.empty", "No connectors match that. Try another search.")}
        </p>
      ) : null}

      {featured.length ? (
        <section aria-label={t("connectorBrowse.featured", "Featured")} data-testid="browse-featured">
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-faint">{t("connectorBrowse.featured", "Featured")}</h3>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">{featured.map(card)}</ul>
        </section>
      ) : null}

      {community.length ? (
        <section aria-label={t("connectorBrowse.community", "Community")} data-testid="browse-community">
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-faint">{t("connectorBrowse.community", "Community")}</h3>
          <p className="mb-2 flex items-start gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink" data-testid="community-warning">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />
            {communityWarning()}
          </p>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">{community.map(card)}</ul>
        </section>
      ) : null}

      {page.next && page.status === "ready" ? (
        <div className="flex flex-col items-start gap-1">
          <button type="button" className={btn} disabled={more} onClick={() => load({ query: q.trim(), cat: category, cursor: page.next })} data-testid="browse-more">
            {more ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            {more ? t("connectorBrowse.loading", "Loading…") : t("connectorBrowse.loadMore", "Load more")}
          </button>
          {cardError?.id === "more" ? (
            <p role="alert" className="text-sm text-danger">
              {cardError.text}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function CatalogCard({ item, highlighted, busy, added, error, onAdd }) {
  const { t } = useTranslation("agents");
  const needsKey = item.auth_hint === "token";
  const [askKey, setAskKey] = useState(false);
  const [key, setKey] = useState("");
  const [problem, setProblem] = useState(null);
  const adding = busy === item.id;
  const checked = item.featured && item.verified;

  async function submit(e) {
    e?.preventDefault?.();
    if (needsKey && !askKey) {
      setAskKey(true);
      return;
    }
    const k = key.trim();
    if (needsKey && (!k || k.length > MAX_CONNECTOR_TOKEN || !/^[\x21-\x7e]+$/.test(k))) {
      setProblem(k ? t("connectorBrowse.card.keyInvalid", "That access key doesn't look right.") : t("connectorBrowse.card.keyMissing", "Paste the access key to add it."));
      return;
    }
    setProblem(null);
    await onAdd(needsKey ? k : null);
    // The key is never kept on the page, whatever happened.
    setKey("");
  }

  return (
    <li
      className={`flex flex-col gap-2 rounded-xl border px-3 py-3 ${highlighted ? "border-accent bg-selected" : "border-line bg-raised"}`}
      data-testid="catalog-card"
      data-catalog-id={item.id}
      data-highlighted={highlighted ? "true" : undefined}
    >
      <div className="flex items-start gap-3">
        <ConnectorIcon url={item.icon_url} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-ink">
            <span className="truncate">{item.title}</span>
            {checked ? (
              <span className="inline-flex items-center gap-0.5 rounded border border-line px-1 text-[10px] font-medium text-success" data-testid="catalog-verified">
                <BadgeCheck className="h-3 w-3" aria-hidden /> {t("connectorBrowse.card.verified", "Verified")}
              </span>
            ) : (
              <span className="rounded border border-line px-1 text-[10px] font-medium text-faint" data-testid="catalog-unverified">
                {t("connectorBrowse.card.unverified", "Not verified")}
              </span>
            )}
          </p>
          <p className="truncate text-xs text-faint">
            {[item.publisher, item.remote_host && item.remote_host !== item.publisher ? item.remote_host : null].filter(Boolean).join(" · ")}
          </p>
          {item.description ? <p className="mt-1 line-clamp-2 text-sm text-muted">{item.description}</p> : null}
        </div>
      </div>
      <form className="flex flex-col gap-2" onSubmit={submit} noValidate>
        {needsKey && askKey && !added ? (
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            {t("connectorBrowse.card.accessKey", "Access key")}
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                setProblem(null);
              }}
              className={input}
              data-testid="catalog-token"
            />
          </label>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-faint" data-testid="catalog-hint">
            {AUTH_HINT_WORDS[item.auth_hint] || ""}
          </span>
          <button type="submit" className={btnPrimary} disabled={Boolean(busy) || added} data-testid="catalog-add">
            {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : added ? null : <Plus className="h-3.5 w-3.5" aria-hidden />}
            {added ? t("connectorBrowse.card.added", "Added") : adding ? t("connectorBrowse.card.adding", "Adding…") : t("connectorBrowse.card.add", "Add")}
          </button>
        </div>
        {problem || error ? (
          <p role="alert" className="text-sm text-danger" data-testid="catalog-problem">
            {problem || error}
          </p>
        ) : null}
      </form>
    </li>
  );
}
