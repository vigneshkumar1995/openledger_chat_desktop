/**
 * Which addresses belong to the website rather than to the desktop app. The
 * shared UI links to a few of them. They open in the system browser: the
 * website's own pages, and the web features outside the desktop scope
 * (docs/DESKTOP_APPLICATION_SCOPE.md).
 */
export const WEBSITE_PREFIXES = Object.freeze([
  "/terms", "/privacy-policy", "/docs", "/help", "/faq", "/blog", "/pricing", "/models", "/memory", "/private",
  "/affiliate", "/alternatives", "/compare-ai-models", "/what-is-heyopen", "/share", "/campaign", "/christmas-tree",
  "/telegram", "/payment", "/checkout", "/api-access", "/token-dashboard", "/model-factory", "/deploy", "/propose",
  // Web features the desktop app leaves out.
  "/compare", "/compare-mode", "/soul", "/library", "/feed", "/community-feed", "/agents",
  "/agentic-chat/library", "/agentic-chat/souls", "/agentic-chat/rooms", "/agentic-chat/notes", "/agentic-chat/scheduled", "/agentic-chat/styles",
]);

const under = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`);

export function isWebsitePath(pathname) {
  const path = String(pathname || "").replace(/\/+$/, "") || "/";
  return WEBSITE_PREFIXES.some((prefix) => under(path, prefix));
}
