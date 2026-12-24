/**
 * The desktop route table: chat, agentic chat, tools, history, sign-in,
 * subscription and settings. Everything else is absent on purpose
 * (docs/DESKTOP_APPLICATION_SCOPE.md) and opens on the website (common/web-paths.js).
 * `:name` is one segment, `:name?` an optional one.
 */
const AGENTIC = "/agentic-chat";
const isId = (v) => /^[A-Za-z0-9_-]{1,128}$/.test(v ?? "");

const screen = (path, load, options = {}) => ({ path, load, ...options });
const alias = (path, to) => ({ path, redirect: typeof to === "function" ? to : () => to });

const pick = (load, name) => () => load().then((m) => ({ default: m[name] }));

export const ROUTES = [
  alias("/", "/chat"),
  alias("/home", "/chat"),

  // Quick Chat
  screen("/chat/:id?", () => import("../screens/quick-chat")),
  screen("/quick-chat", () => import("../screens/quick-chat"), { key: "/chat/:id?" }),

  // Agentic Chat, and the documents it makes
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

  // Settings, account and billing
  alias("/settings", "/settings/general"),
  screen("/settings/:section", () => import("../screens/settings"), { props: ({ params, query }) => ({ section: params.section, query }) }),
  alias("/desktop-preferences", "/settings/general"),
  alias("/account", "/settings/account"),
  screen("/subscription", () => import("../screens/subscription")),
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
