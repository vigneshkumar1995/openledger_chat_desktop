/** What the frame shows around an address. */
const under = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`);

/**
 * `area` lights up the sidebar. `details` is the kind of right-hand panel the
 * screen has, or null. The sidebar itself is the same everywhere; only
 * sign-in and the cancellation form stand alone.
 */
export function viewFor(pathname) {
  if (["/login", "/signup", "/cancellation-survey"].some((p) => under(pathname, p))) return { area: "account", sidebar: false, details: null };
  if (under(pathname, "/agentic-chat/connectors")) return { area: "connections", sidebar: true, details: null };
  if (under(pathname, "/credits")) return { area: "plans", sidebar: true, details: null };
  if (under(pathname, "/ai-tools")) return { area: "tools", sidebar: true, details: pathname.length > "/ai-tools/".length ? "tool" : null };
  if (under(pathname, "/history")) return { area: "history", sidebar: true, details: null };
  if (/^\/agentic-chat\/(docs|sheets|slides)\//.test(pathname)) return { area: "agentic", sidebar: true, details: null };
  if (under(pathname, "/agentic-chat")) return { area: "agentic", sidebar: true, details: "agentic" };
  return { area: "chat", sidebar: true, details: "chat" };
}

/** The open conversation's id, from its address. */
export const chatIdIn = (pathname) => {
  const id = /^\/(?:quick-)?(?:agentic-)?chat\/([^/]+)$/.exec(pathname)?.[1];
  return id && id !== "connectors" ? decodeURIComponent(id) : null;
};
/** An empty new chat, in either mode. */
export const isStart = (pathname) => /^\/(quick-chat|chat|agentic-chat)\/?$/.test(pathname);
