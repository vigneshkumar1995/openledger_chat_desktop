/** Which sidebar and inspector go with an address. */
const under = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`);

export function viewFor(pathname) {
  if (["/login", "/signup", "/cancellation-survey"].some((p) => under(pathname, p))) return { area: "account", sidebar: null, inspector: null };
  if (["/settings", "/subscription", "/credits", "/agentic-chat/connectors"].some((p) => under(pathname, p))) return { area: "settings", sidebar: "settings", inspector: null };
  if (under(pathname, "/ai-tools")) return { area: "tools", sidebar: "tools", inspector: pathname.length > "/ai-tools/".length ? "tool" : null };
  if (/^\/agentic-chat\/(docs|sheets|slides)\//.test(pathname)) return { area: "agentic", sidebar: "history", inspector: null };
  if (under(pathname, "/agentic-chat")) return { area: "agentic", sidebar: "history", inspector: "agentic" };
  if (under(pathname, "/history")) return { area: "history", sidebar: null, inspector: null };
  return { area: "chat", sidebar: "history", inspector: "chat" };
}

/** The open conversation's id, from its address. */
export const chatIdIn = (pathname) => {
  const id = /^\/(?:quick-)?(?:agentic-)?chat\/([^/]+)$/.exec(pathname)?.[1];
  return id && id !== "connectors" ? decodeURIComponent(id) : null;
};
