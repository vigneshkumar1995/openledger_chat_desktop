/**
 * The browser side of the tool pages catalog (T1, contract C1).
 * ------------------------------------------------------------------
 * Client code imports THIS module, never tool-pages.js: that one bundles
 * the whole tool-pages.json (the agent's guidance, tool and template ids,
 * model pins, hidden pages). Here there is no catalog at all — the live
 * pages come from GET /api/agentic/v2/tool-pages, which sends only their
 * public fields (tool-pages.js toolTile()).
 */

/** Same base as run-client.js (not imported: server pages read this module too). */
const API_BASE = process.env.NEXT_PUBLIC_AGENTIC_V2_API_BASE || "/api/agentic/v2";

export const TOOL_PAGES_PATH = "/ai-tools";

export const TOOL_PAGE_GROUPS = Object.freeze([
  { id: "writing", name: "Writing", blurb: "Documents, stories, emails and summaries" },
  { id: "design", name: "Design and images", blurb: "Pictures, photos, posters and cards" },
  { id: "audio-video", name: "Audio and video", blurb: "Video, music, voice and transcripts" },
  { id: "business", name: "Business", blurb: "Invoices, slides, sheets and diagrams" },
  { id: "study", name: "Study", blurb: "Learn, practise and explain" },
  { id: "life", name: "Everyday life", blurb: "Plans, trips, meals and reminders" },
  { id: "models", name: "AI models", blurb: "Start a chat with a model of your choice" },
]);

/**
 * The product pages' group (V3): "Apps and studios", listed first on
 * /ai-tools. Not one of TOOL_PAGE_GROUPS: a tool page can't be in it.
 */
export const PRODUCT_GROUP = Object.freeze({ id: "apps", name: "Apps and studios", blurb: "Open a whole workspace: studios, side-by-side answers and chat" });

export const toolPagePath = (slug) => `${TOOL_PAGES_PATH}/${slug}`;

/** Pages grouped in TOOL_PAGE_GROUPS order; empty groups left out. */
export function groupToolPages(pages) {
  return TOOL_PAGE_GROUPS.map((g) => ({ ...g, pages: pages.filter((p) => p.group === g.id) })).filter((g) => g.pages.length);
}

/** Case-insensitive search over title and summary. */
export function filterToolPages(query, pages) {
  const q = String(query || "").trim().toLowerCase();
  return q ? pages.filter((p) => `${p.title} ${p.summary}`.toLowerCase().includes(q)) : pages;
}

let loading = null;

/**
 * The live pages' public tiles {slug, title, summary, group, prompt,
 * needs_file, plan}, fetched once per page load (a failure is not kept).
 * @returns {Promise<object[]>}
 */
export function fetchToolPages() {
  loading ??= fetch(`${API_BASE}/tool-pages`, { credentials: "same-origin" })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`tool pages ${res.status}`))))
    .then((b) => (Array.isArray(b?.pages) ? b.pages : []));
  loading.catch(() => {
    loading = null;
  });
  return loading;
}
