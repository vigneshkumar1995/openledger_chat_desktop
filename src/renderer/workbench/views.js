/** What the frame shows around an address. */
const under = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`);

/** Screens that stand on their own, and the area each one is. */
const PAGES = {
  "/compare": "compare", "/compare-mode": "compare", "/library": "library", "/feed": "feed",
  "/agentic-chat/scheduled": "scheduled", "/agentic-chat/notes": "notes", "/agentic-chat/styles": "styles", "/agentic-chat/rooms": "rooms",
};

/** The ones that show the selected item in the right-hand panel (kit/page.jsx, `details`). */
const WITH_DETAILS = new Set(["library", "feed", "scheduled"]);

/**
 * `area` lights up the sidebar. `details` is the kind of right-hand panel the
 * screen has, or null. The sidebar itself is the same everywhere; only
 * sign-in and the cancellation form stand alone.
 */
export function viewFor(pathname) {
  if (["/login", "/signup", "/cancellation-survey"].some((p) => under(pathname, p))) return { area: "account", sidebar: false, details: null };
  if (under(pathname, "/agentic-chat/connectors")) return { area: "connections", sidebar: true, details: null };
  const page = Object.keys(PAGES).find((path) => under(pathname, path));
  if (page) return { area: PAGES[page], sidebar: true, details: WITH_DETAILS.has(PAGES[page]) ? "page" : null };
  if (under(pathname, "/soul")) return { area: "souls", sidebar: true, details: pathname.length > "/soul/".length ? "agentic" : "page" };
  if (under(pathname, "/credits")) return { area: "plans", sidebar: true, details: null };
  if (under(pathname, "/ai-tools")) return { area: "tools", sidebar: true, details: pathname.length > "/ai-tools/".length ? "tool" : null };
  if (under(pathname, "/history")) return { area: "history", sidebar: true, details: null };
  if (/^\/agentic-chat\/(docs|sheets|slides)\//.test(pathname)) return { area: "agentic", sidebar: true, details: null };
  if (under(pathname, "/agentic-chat")) return { area: "agentic", sidebar: true, details: "agentic" };
  return { area: "chat", sidebar: true, details: "chat" };
}

const NOT_CHATS = new Set(["connectors", "scheduled", "notes", "styles", "rooms"]);
/** The open conversation's id, from its address. */
export const chatIdIn = (pathname) => {
  const id = /^\/(?:(?:quick-|agentic-)?chat|compare|soul\/[^/]+)\/([^/]+)$/.exec(pathname)?.[1];
  return id && !NOT_CHATS.has(id) ? decodeURIComponent(id) : null;
};
/** An empty new chat, in either mode. */
export const isStart = (pathname) => /^\/(quick-chat|chat|agentic-chat)\/?$/.test(pathname);
