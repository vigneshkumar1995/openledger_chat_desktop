/**
 * The desktop route table: every part of the web app a person uses. Marketing
 * pages, and what the web app itself switches off, are absent on purpose
 * (docs/DESKTOP_APPLICATION_SCOPE.md) and open on the website (common/web-paths.js).
 * `:name` is one segment, `:name?` an optional one.
 */
import { isAgenticRoomsEnabled } from "@/lib/agentic-v2/flags";
import { isUuid } from "@/lib/agentic-v2/rooms/shapes";
import { isSoulId, isSoulSlug } from "@/lib/agentic-v2/souls";

const AGENTIC = "/agentic-chat";
const isId = (v) => /^[A-Za-z0-9_-]{1,128}$/.test(v ?? "");

const screen = (path, load, options = {}) => ({ path, load, ...options });
const alias = (path, to) => ({ path, redirect: typeof to === "function" ? to : () => to });

const pick = (load, name) => () => load().then((m) => ({ default: m[name] }));
const feature = (name) => pick(() => import("../screens/features"), name);

export const ROUTES = [
  alias("/", "/chat"),
  alias("/home", "/chat"),

  // Quick Chat
  screen("/chat/:id?", () => import("../screens/quick-chat")),
  screen("/quick-chat", () => import("../screens/quick-chat"), { key: "/chat/:id?" }),

  // Compare: a new comparison is /compare-mode, a saved one /compare/<id>, and both are one screen, as on the web
  screen("/compare/:id?", feature("Compare")),
  screen("/compare-mode", feature("Compare"), { key: "/compare/:id?" }),

  // Souls
  screen("/soul", feature("Souls")),
  screen("/soul/:slug/:threadId?", feature("SoulChat"), { valid: ({ slug, threadId }) => (isSoulSlug(slug) || isSoulId(slug)) && (!threadId || isId(threadId)) }),
  alias(`${AGENTIC}/souls`, "/soul"),
  alias(`${AGENTIC}/souls/:slug/:id?`, ({ slug, id }) => `/soul/${encodeURIComponent(slug)}${id ? `/${encodeURIComponent(id)}` : ""}`),

  // Library and Community Feed
  screen("/library", feature("Library")),
  alias(`${AGENTIC}/library`, "/library"),
  screen("/feed", feature("CommunityFeed")),
  alias("/community-feed", "/feed"),

  // Agentic Chat: its own pages, and the documents it makes
  screen(`${AGENTIC}/scheduled`, feature("Scheduled")),
  screen(`${AGENTIC}/notes`, feature("Notes")),
  screen(`${AGENTIC}/styles`, feature("Styles")),
  // Team chats exist only where the build turns them on, as on the web.
  screen(`${AGENTIC}/rooms`, feature("Rooms"), { valid: isAgenticRoomsEnabled }),
  screen(`${AGENTIC}/rooms/:id`, feature("Room"), { valid: ({ id }) => isAgenticRoomsEnabled() && isUuid(id) }),
  screen(`${AGENTIC}/docs/:id`, pick(() => import("../screens/office"), "DocsScreen"), { valid: ({ id }) => isId(id) }),
  screen(`${AGENTIC}/sheets/:id`, pick(() => import("../screens/office"), "SheetScreen"), { valid: ({ id }) => isId(id) }),
  screen(`${AGENTIC}/slides/:id`, pick(() => import("../screens/office"), "SlidesScreen"), { valid: ({ id }) => isId(id) }),
  screen(`${AGENTIC}/connectors`, pick(() => import("@/components/agentic-v2/connectors-screen"), "ConnectorsScreen")),
  alias(`${AGENTIC}/tools`, "/ai-tools"),
  // Closed on the web too: lib/routing/studio-redirect.js, lib/agentic-v2/chat-features.js.
  ...["studio/image", "studio/audio", "studio/video", "assistants", "projects"].map((p) => alias(`${AGENTIC}/${p}`, AGENTIC)),
  alias("/studios", AGENTIC),
  screen(`${AGENTIC}/:id?`, () => import("../screens/agentic-chat")),

  // AI Tools
  screen("/ai-tools", pick(() => import("../screens/tools"), "ToolsHubScreen")),
  screen("/ai-tools/:slug", pick(() => import("../screens/tools"), "ToolScreen"), { props: ({ params }) => ({ slug: params.slug }) }),
  alias("/uncensored-ai", "/ai-tools"),
  alias("/tools", "/ai-tools"),

  // History
  screen("/history", () => import("../screens/history")),

  // Settings and plans are dialogs; as addresses they only open one (a new window, a saved link).
  screen("/settings/:section?", () => import("../screens/overlay-link")),
  screen("/subscription", () => import("../screens/overlay-link")),
  alias("/desktop-preferences", "/settings/desktop"),
  alias("/account", "/settings/account"),

  // Billing
  screen("/credits", () => import("@/app/credits/page")),
  screen("/cancellation-survey", () => import("../screens/cancellation-survey")),
  screen("/login", () => import("../screens/sign-in"), { props: ({ query }) => ({ from: query.get("from"), mode: "login" }) }),
  screen("/signup", () => import("../screens/sign-in"), { props: ({ query }) => ({ from: query.get("from"), mode: "signup" }) }),
];

function compile(path) {
  const names = [];
  const source = path
    .split("/")
    .slice(1)
    .map((part) => {
      if (!part.startsWith(":")) return part ? `/${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` : "";
      const optional = part.endsWith("?");
      names.push(part.slice(1, optional ? -1 : undefined));
      return optional ? "(?:/([^/]+))?" : "/([^/]+)";
    })
    .join("");
  return { regex: new RegExp(`^${source || "/"}/?$`), names };
}
const COMPILED = ROUTES.map((route) => ({ ...route, ...compile(route.path) }));

const decode = (v) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

/** @returns {null | { route, params }} null when no screen answers this address */
export function matchRoute(pathname) {
  for (const route of COMPILED) {
    const hit = route.regex.exec(pathname);
    if (!hit) continue;
    const params = Object.fromEntries(route.names.map((n, i) => [n, hit[i + 1]]).filter(([, v]) => v !== undefined).map(([n, v]) => [n, decode(v)]));
    if (route.valid && !route.valid(params)) return null;
    return { route, params };
  }
  return null;
}
