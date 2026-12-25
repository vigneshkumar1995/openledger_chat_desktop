// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import catalog from "@generated/tools-catalog.json";
import { PUBLIC_LINK_FILES, rewritePublicLinks } from "../../scripts/renderer-env.mjs";
import { SHARED } from "../../scripts/shared-resolver.mjs";
import { isWebsitePath } from "../../src/common/web-paths.js";
import { matchRoute } from "../../src/renderer/app/routes.js";
import { shapeCatalog } from "../../src/renderer/app/server-data.js";
import { getSnapshot, installHistory, navigate } from "../../src/renderer/next/location-store.js";
import { routeTransfer } from "../../src/renderer/app/transfers.js";

describe("routes", () => {
  it.each([
    ["/chat", {}],
    ["/chat/t_ab12", { id: "t_ab12" }],
    ["/agentic-chat/connectors", {}],
    ["/agentic-chat/8f1c", { id: "8f1c" }],
    ["/agentic-chat/sheets/s1", { id: "s1" }],
    ["/history", {}],
    ["/settings/usage", { section: "usage" }],
    ["/ai-tools/ai-humanizer", { slug: "ai-humanizer" }],
    ["/ai-tools/", {}],
  ])("%s has a screen", (p, params) => expect(matchRoute(p)).toMatchObject({ params }));
  it("fixed screens win over ids, and old addresses lead to the new ones", () => {
    expect(matchRoute("/agentic-chat/connectors").route.path).toBe("/agentic-chat/connectors");
    expect(matchRoute("/agentic-chat/studio/image").route.redirect({})).toBe("/agentic-chat");
    expect(matchRoute("/account").route.redirect({})).toBe("/settings/account");
    for (const page of ["scheduled", "notes", "styles"]) expect(matchRoute(`/agentic-chat/${page}`).route.path).toBe(`/agentic-chat/${page}`);
    const souls = matchRoute("/agentic-chat/souls/emma/t1");
    expect(souls.route.redirect(souls.params)).toBe("/soul/emma/t1");
    expect(matchRoute("/desktop-preferences").route.redirect({})).toBe("/settings/desktop");
  });
  it("a new comparison and a saved one are one screen, so a running answer survives the change of address", () => {
    expect(matchRoute("/compare-mode").route.key).toBe(matchRoute("/compare/abc").route.path);
  });
  it("a Soul's address must name one, and Team chats need their flag", () => {
    expect(matchRoute("/soul/emma-english-teacher/t1").params).toEqual({ slug: "emma-english-teacher", threadId: "t1" });
    for (const p of ["/soul/Not%20One", "/soul/..%2Fx", "/soul/emma/a%2Fb", "/agentic-chat/rooms", "/agentic-chat/rooms/aaaaaaaa-0000-4000-8000-000000000001"]) expect(matchRoute(p), p).toBeNull();
  });
  it.each(["/terms", "/blog/post", "/models/x", "/pricing", "/share/abc", "/agents", "/discover", "/compare-ai-models"])("%s stays on the website", (p) => expect(isWebsitePath(p)).toBe(true));
  it("no app screen is also a website path", () => {
    for (const p of ["/chat", "/agentic-chat", "/agentic-chat/abc", "/agentic-chat/connectors", "/ai-tools", "/history", "/settings", "/account", "/subscription", "/credits", "/login", "/compare", "/compare/abc", "/compare-mode", "/soul/emma", "/library", "/feed", "/community-feed", "/agentic-chat/notes", "/agentic-chat/scheduled", "/agentic-chat/styles"]) expect(isWebsitePath(p)).toBe(false);
  });
});

it("transfers go through the main process, app calls do not", () => {
  const origin = "heyopen-app://app";
  expect(routeTransfer("https://b.r2.test/x?s=1", { method: "put" }, origin)).toBe(`/__transfer?url=${encodeURIComponent("https://b.r2.test/x?s=1")}`);
  expect(routeTransfer("/api/chat", { method: "POST" }, origin)).toBeNull();
  expect(routeTransfer("https://b.r2.test/x", { method: "POST" }, origin)).toBeNull();
});
it("an unreadable catalogue counts as degraded, not as empty", () => {
  expect(shapeCatalog(null)).toEqual({ models: [], degraded: true });
  expect(shapeCatalog({ models: [1], degraded: false })).toEqual({ models: [1], degraded: false });
});

describe("what ships", () => {
  it("the tool catalogue holds no prompts or model ladders", () => {
    expect(catalog.tools.length).toBeGreaterThan(100);
    for (const t of catalog.tools) for (const key of ["system", "prompt", "ladder", "max_tokens"]) expect(t.config).not.toHaveProperty(key);
  });
  it("no server code was copied", () => {
    for (const p of ["app/api", "middleware.js", "lib/tools-hub/catalog.js", "lib/tools-hub/catalog", "lib/ai/gateway.js", "lib/guest/server.js"]) expect(fs.existsSync(path.join(SHARED, p)), p).toBe(false);
  });
  it("links for other people name the website", () => {
    for (const f of PUBLIC_LINK_FILES) expect(rewritePublicLinks(f, fs.readFileSync(path.join(SHARED, f), "utf8"))).toContain("__WEB_ORIGIN__");
    expect(() => rewritePublicLinks(PUBLIC_LINK_FILES[0], "nothing here")).toThrow("PUBLIC_LINK_FILES");
  });
});

describe("history", () => {
  beforeAll(() => installHistory());
  it("a component's own change moves the address but keeps the screen", () => {
    navigate("/chat");
    window.history.replaceState(null, "", "/chat/abc");
    expect(getSnapshot()).toMatchObject({ href: "/chat/abc", route: "/chat" });
    navigate("/history?x=1");
    expect(getSnapshot()).toMatchObject({ href: "/history?x=1", route: "/history?x=1" });
  });
  it("Back returns to the screen and its address", async () => {
    navigate("/chat");
    window.history.pushState(null, "", "/chat/abc");
    navigate("/ai-tools");
    window.history.back();
    await vi.waitFor(() => expect(getSnapshot()).toMatchObject({ href: "/chat/abc", route: "/chat" }));
  });
  it("a feature left on the website opens there, and the app stays where it is", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    navigate("/chat");
    navigate("/agents/chat");
    expect(open.mock.calls.at(-1)[0]).toMatch(/^https:\/\/.+\/agents\/chat$/);
    expect(window.location.pathname).toBe("/chat");
  });
  it("another site opens outside", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    navigate("https://example.com/x");
    expect(open).toHaveBeenCalledWith("https://example.com/x", "_blank", "noopener");
    expect(window.location.pathname).not.toBe("/x");
  });
});

describe("the shared texts in a desktop app", () => {
  it("say this computer, not this browser, and leave real browsers alone", async () => {
    const { desktopWords } = await import("../../src/renderer/app/desktop-words.js");
    const { memory } = desktopWords({ memory: { intro: "Your memory is stored in this browser. It does not sync across devices. Clearing your browser data may delete it." } });
    expect(memory.intro).toBe("Your memory is stored on this computer. It does not sync across devices. Deleting the app’s data deletes it.");
    expect(desktopWords("Open it in any browser or host it anywhere.")).toBe("Open it in any browser or host it anywhere.");
    expect(desktopWords("Hello {{name}}")).toBe("Hello {{name}}");
  });
  it("say it everywhere: no text of the app is left with this browser", async () => {
    const { desktopWords } = await import("../../src/renderer/app/desktop-words.js");
    const dir = path.join(import.meta.dirname, "../../shared/web/lib/i18n/locales/en");
    const left = [];
    const walk = (v) => (typeof v === "string" ? /\b(this|your) browser('s)? (data|settings)|\b(in|on|from) this browser\b/i.test(v) && left.push(v) : v && typeof v === "object" && Object.values(v).forEach(walk));
    for (const file of ["app", "agents", "chat"]) walk(desktopWords(JSON.parse(fs.readFileSync(path.join(dir, `${file}.json`), "utf8"))));
    expect(left).toEqual([]);
  });
});
