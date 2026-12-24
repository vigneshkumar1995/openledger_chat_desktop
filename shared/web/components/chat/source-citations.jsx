/**
 * The "N Citations" section under an assistant answer.
 * ------------------------------------------------------------------
 * Renders the web pages a response drew on:
 *
 *     2 Citations ⌄                                               
 *     ┌──────────────────────────────────────────────────────────┐
 *     │ ① 🔵 AI Model Evals 2026: The 50-Benchmark Ledger        │
 *     │       o-mega.ai                                          │
 *     ├──────────────────────────────────────────────────────────┤
 *     │ ② ⬛ Best AI Models August 2026: Ranked by Use Case       │
 *     │       www.buildfastwithai.com                            │
 *     └──────────────────────────────────────────────────────────┘
 *
 * ⚠️ WHERE THE DATA COMES FROM — not from anything in this repo.
 *
 * Citations ride the response as OpenAI-standard `url_citation`
 * annotations, which @ai-sdk/openai already parses into `source` content
 * parts (see handover-doc/citations-contract.md for the exact shape the
 * backend has to emit). All this component does is read those parts off
 * the message and group them; assistant-ui's own renderer for a source
 * part is `() => null`, so nothing appears inline and one block appears
 * here instead.
 *
 * When a response carries no sources there are no source parts, this
 * renders NOTHING, and the answer looks as it did before. That is the
 * intended empty state, not a bug.
 */

"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Globe } from "lucide-react";
import { useAuiState } from "@assistant-ui/react";
import { useTranslation } from "react-i18next";

/**
 * ⚠️ NO SEARCH-PROVIDER ATTRIBUTION HERE, AND NOTHING TO REVIVE.
 *
 * There was a "Powered by <provider>" row; it is gone by request. The
 * plumbing went with it on purpose rather than being left dormant,
 * because a citation CANNOT name who searched: the gateway does the
 * searching, and the OpenAI `url_citation` standard has no provider
 * field — the annotation schema is exactly {start_index, end_index,
 * url, title}, unknown keys are stripped, and the `source` part built
 * from it carries no providerMetadata at all.
 *
 * So anything this row could have said about a live answer would have
 * been guessed. It once defaulted to "Brave" and kept saying so after
 * the gateway took over the searching — a confident, invisible lie
 * about where an answer came from. If attribution is wanted again, the
 * provider has to arrive with the citation first.
 */

/**
 * "https://o-mega.ai/articles/x" -> "o-mega.ai"
 *
 * `www.` is KEPT. The reference design shows "www.buildfastwithai.com"
 * beside a bare "o-mega.ai", i.e. whatever the site actually calls
 * itself, and trimming it would quietly rewrite one of the two.
 */
function domainOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/**
 * The citations on this message, in the order they arrived.
 *
 * Deduped by URL: a model that cites one page for three different
 * sentences emits three annotations, and three identical rows would read
 * as three sources.
 */
function useCitations() {
  const parts = useAuiState((s) => s.message.content);
  const seen = new Set();
  const out = [];

  for (const part of parts ?? []) {
    if (part?.type !== "source" || part.sourceType !== "url") continue;
    const url = typeof part.url === "string" ? part.url : "";
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const domain = domainOf(url);
    out.push({
      id: part.id || url,
      url,
      // A citation with no title is still a usable link; the domain
      // reads better there than an empty row.
      title: part.title?.trim() || domain || url,
      domain,
    });
  }
  return out;
}

/**
 * A site's own favicon, falling back to a generic globe.
 *
 * ⚠️ NO THIRD-PARTY ICON SERVICE. Routing every citation through
 * google.com/s2/favicons would tell Google which sources every user
 * reads, for a decoration. This asks the cited site itself, which the
 * reader is being invited to visit anyway. Sites that do not serve
 * /favicon.ico get the globe — a miss costs nothing.
 */
function Favicon({ domain }) {
  const [failed, setFailed] = useState(false);

  if (!domain || failed) {
    return <Globe className="h-4 w-4 shrink-0 text-muted" aria-hidden />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://${domain}/favicon.ico`}
      alt=""
      className="h-4 w-4 shrink-0 rounded-sm object-contain"
      onError={() => setFailed(true)}
    />
  );
}

/**
 * The "N Citations" block itself, given citations already in hand.
 *
 * Pure: no thread context, so Council's columns render it beside the
 * chat thread's answers with one design — see components/council.
 *
 * @param {object} props
 * @param {{id: string, url: string, title: string, domain: string}[]} props.citations
 * @param {Map<string, number>} [props.counts]  url -> how many answers cited it (Council)
 * @param {number} [props.of]                   the number of answers `counts` is out of
 * @param {string} [props.className]
 * @param {"count"|"stack"} [props.trigger]     the closed row: "3 Citations" text, or a
 *                                              stack of favicons + "3 sources" (Council cards)
 */
export function CitationList({ citations, counts, of, className = "mt-3", trigger = "count" }) {
  const { t } = useTranslation("chat");
  const sourcesLabel = (n) =>
    t("citations.count", { count: n, defaultValue_one: "{{count}} source", defaultValue_other: "{{count}} sources" });
  /**
   * Collapsed on arrival. The sources back the answer up; they are not
   * the answer, and five of them unfurled under every reply pushed the
   * next question off the screen. Closed, the row states how many there
   * are and opens on a click.
   *
   * Per message by construction — this is component state and there is
   * one of these per answer — so opening one turn's sources leaves every
   * other turn as it was.
   */
  const [open, setOpen] = useState(false);

  // No citations on this answer — most of them, until the backend
  // starts sending any. Render nothing rather than an empty shell.
  if (!citations || citations.length === 0) return null;

  // ⚠️ DOWN WHEN CLOSED, UP WHEN OPEN — the arrow points at what the
  // click will DO, not at the state it is in. Inverted, a collapsed
  // block greeted the reader with an upward arrow inviting them to
  // collapse something already collapsed. Invisible while these opened
  // by default; the first thing anyone sees now that they do not.
  const Chevron = open ? ChevronUp : ChevronDown;

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="-ml-1 inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 text-sm text-muted transition-colors hover:text-ink"
        >
          {trigger === "stack" ? (
            <>
              {/* The first few favicons overlapped, like an avatar stack —
                  what the page has to say in the width of a card. */}
              <span className="flex items-center">
                {citations.slice(0, 4).map((c, i) => (
                  <span
                    key={c.id}
                    className={`grid h-5 w-5 place-items-center rounded-full border border-line bg-raised ${i ? "-ml-1.5" : ""}`}
                  >
                    <Favicon domain={c.domain} />
                  </span>
                ))}
              </span>
              {sourcesLabel(citations.length)}
            </>
          ) : (
            /* "sources", like the stacked variant above — the two
               triggers are the same control in two layouts, so they
               cannot name the same thing differently. This is the one
               Agentic Chat renders. */
            <>
              {sourcesLabel(citations.length)}
            </>
          )}
          <Chevron className="h-4 w-4" aria-hidden />
        </button>

      </div>

      {open ? (
        <ul className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line">
          {citations.map((c, i) => {
            const shared = counts?.get(c.url) || 0;
            return (
              <li key={c.id}>
                <a
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-selected"
                >
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-raised text-xs text-muted tabular-nums">
                    {i + 1}
                  </span>
                  {/* mt-0.5 sits the icon on the title's line rather than
                      the centre of the two-line block. */}
                  <span className="mt-0.5">
                    <Favicon domain={c.domain} />
                  </span>
                  {/* min-w-0 is what lets the titles truncate instead of
                      stretching the row past the thread's width. */}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-ink">{c.title}</span>
                    <span className="flex gap-2 text-xs text-muted">
                      <span className="truncate">{c.domain}</span>
                      {c.date ? <span className="shrink-0 tabular-nums">{c.date}</span> : null}
                    </span>
                  </span>
                  {/* Council: a page several models read is corroboration,
                      and the reader should not have to open four lists to
                      notice it. Only shown past one. */}
                  {shared > 1 ? (
                    <span
                      className="shrink-0 self-center rounded-full bg-sunken px-1.5 py-0.5 text-[11px] text-muted tabular-nums"
                      title={t("citations.citedBy", "Cited by {{shared}} of {{total}} models", { shared, total: of || shared })}
                    >
                      ×{shared}
                    </span>
                  ) : null}
                </a>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/** Same rows, from the assistant-ui message this sits under. */
export function SourceCitations() {
  const citations = useCitations();
  return <CitationList citations={citations} />;
}

/**
 * A stored/streamed source ({url, title?, id?}) -> a citation row.
 * What useCitations does for a message part, for callers that already
 * hold plain source objects (Council).
 */
export function toCitation(source) {
  const url = typeof source?.url === "string" ? source.url : "";
  if (!url) return null;
  const domain = domainOf(url);
  // A sources card's data is not schema-checked: a non-string id or title must not break the list.
  return {
    id: typeof source.id === "string" && source.id ? source.id : url,
    url,
    title: (typeof source.title === "string" ? source.title.trim() : "") || domain || url,
    domain,
    date: typeof source.date === "string" ? source.date.trim() : "",
  };
}
