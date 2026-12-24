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
    expect(matchRoute("/desktop-preferences").route.redirect({})).toBe("/settings/general");
  });
  it.each(["/terms", "/blog/post", "/models/x", "/pricing", "/share/abc", "/compare", "/soul/ada", "/library", "/feed", "/agents", "/agentic-chat/notes", "/agentic-chat/rooms"])("%s stays on the website", (p) => expect(isWebsitePath(p)).toBe(true));
  it("no app screen is also a website path", () => {
    for (const p of ["/chat", "/agentic-chat", "/agentic-chat/abc", "/agentic-chat/connectors", "/ai-tools", "/history", "/settings", "/account", "/subscription", "/credits", "/login"]) expect(isWebsitePath(p)).toBe(false);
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
    navigate("/soul/ada");
    expect(open.mock.calls.at(-1)[0]).toMatch(/^https:\/\/.+\/soul\/ada$/);
    expect(window.location.pathname).toBe("/chat");
  });
  it("another site opens outside", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    navigate("https://example.com/x");
    expect(open).toHaveBeenCalledWith("https://example.com/x", "_blank", "noopener");
    expect(window.location.pathname).not.toBe("/x");
  });
});
