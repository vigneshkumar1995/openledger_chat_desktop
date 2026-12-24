// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMMANDS, commandForEvent, keysLabel } from "../../src/common/commands.js";
import { createAgenticHistory } from "../../src/renderer/workbench/history/agentic-history.js";
import { ageGroup, filterRows, selectWith, sidebarGroups, sortRows } from "../../src/renderer/workbench/history/history-model.js";
import { DEFAULT_LAYOUT, LIMITS, cleanLayout, detailsKey, fitLayout, placeBeside, layoutStore } from "../../src/renderer/workbench/layout.js";
import { moveIndex } from "../../src/renderer/workbench/list-keys.js";
import { rank, score } from "../../src/renderer/workbench/palette-model.js";
import { publishControls, releaseControls, screenHandlers } from "../../src/renderer/workbench/screen-controls.js";
import { firstName, greeting } from "../../src/renderer/app/greeting.js";
import { matchSettings, settingsFor, settingsHref } from "../../src/renderer/workbench/settings-sections.js";
import { overlayAt } from "../../src/renderer/workbench/overlay-state.js";
import { Splitter } from "../../src/renderer/workbench/splitter.jsx";
import { readOutline } from "../../src/renderer/workbench/use-outline.js";
import { chatIdIn, isStart, viewFor } from "../../src/renderer/workbench/views.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe("layout", () => {
  const both = { ...DEFAULT_LAYOUT, inspectorOpen: true };
  it("a wide window gets the sizes the user chose", () => expect(fitLayout(both, 1400)).toEqual({ sidebar: 272, inspector: 300 }));
  it("the main area always keeps its room", () => {
    for (let width = 640; width <= 2000; width += 20) {
      for (const last of ["sidebar", "inspector"]) {
        const { sidebar, inspector } = fitLayout({ ...both, sidebar: LIMITS.sidebar.max, inspector: LIMITS.inspector.max, last }, width);
        expect(width - sidebar - inspector, `${width} ${last}`).toBeGreaterThanOrEqual(380);
        if (sidebar) expect(sidebar).toBeGreaterThanOrEqual(LIMITS.sidebar.min);
        if (inspector) expect(inspector).toBeGreaterThanOrEqual(LIMITS.inspector.min);
      }
    }
  });
  it("when only one pane fits, the one asked for last stays", () => {
    expect(fitLayout({ ...both, last: "inspector" }, 820)).toMatchObject({ sidebar: 0 });
    expect(fitLayout({ ...both, last: "sidebar" }, 820)).toMatchObject({ inspector: 0 });
  });
  it("a damaged or hostile saved layout becomes a usable one", () => {
    expect(cleanLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(cleanLayout({ sidebar: 9999, inspector: "wide", toolForm: NaN, sidebarOpen: "no", extra: 1 })).toEqual({ ...DEFAULT_LAYOUT, sidebar: LIMITS.sidebar.max });
  });
  it("is remembered", () => {
    layoutStore.set({ sidebar: 333 });
    expect(JSON.parse(localStorage.getItem("heyopen:layout")).sidebar).toBe(333);
    layoutStore.reset();
    expect(layoutStore.get()).toEqual(DEFAULT_LAYOUT);
  });
  it("a list's details panel is on from the start and remembered apart from a chat's", () => {
    expect([DEFAULT_LAYOUT.pageDetailsOpen, DEFAULT_LAYOUT.inspectorOpen]).toEqual([true, false]);
    expect([detailsKey("page"), detailsKey("chat"), detailsKey("tool")]).toEqual(["pageDetailsOpen", "inspectorOpen", "inspectorOpen"]);
    layoutStore.set({ pageDetailsOpen: true });
    expect(layoutStore.get().last).toBe("inspector");
    layoutStore.reset();
  });
});

describe("splitter", () => {
  let root;
  let host;
  const draw = (props) => act(() => root.render(<Splitter label="Resize" limit={{ min: 200, max: 460, initial: 264 }} value={300} {...props} />));
  const bar = () => host.querySelector("[role=separator]");
  const send = (type, init) => act(() => bar().dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, button: 0, ...init }), { pointerId: 1 })));
  beforeEach(() => {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    Element.prototype.setPointerCapture = () => {};
  });
  afterEach(() => act(() => root.unmount()));

  it("drags within its limits, and past them collapses", () => {
    const onChange = vi.fn();
    const onCollapse = vi.fn();
    draw({ onChange, onCollapse });
    send("pointerdown", { clientX: 300 });
    send("pointermove", { clientX: 340 });
    send("pointermove", { clientX: 900 });
    send("pointermove", { clientX: 40 });
    send("pointermove", { clientX: 340 });
    expect(onChange.mock.calls.flat()).toEqual([340, 460]);
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });
  it("a pane on the right grows to the left; double-click resets", () => {
    const onChange = vi.fn();
    draw({ onChange, reverse: true });
    send("pointerdown", { clientX: 300 });
    send("pointermove", { clientX: 280 });
    send("pointerup");
    send("dblclick");
    expect(onChange.mock.calls.flat()).toEqual([320, 264]);
  });
  it("works from the keyboard", () => {
    const onChange = vi.fn();
    draw({ onChange });
    const press = (key, shiftKey = false) => act(() => bar().dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true })));
    press("ArrowRight");
    press("ArrowLeft", true);
    press("Home");
    press("End");
    expect(onChange.mock.calls.flat()).toEqual([316, 236, 200, 460]);
    expect(bar().getAttribute("aria-valuenow")).toBe("300");
  });
});

describe("commands", () => {
  const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
  it("ids and keys are unique", () => {
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length);
    const keys = COMMANDS.map((c) => c.keys).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it.each([
    [key("n", { metaKey: true }), true, "chat.new"],
    [key("N", { metaKey: true, shiftKey: true }), true, "agentic.new"],
    [key("n", { ctrlKey: true }), false, "chat.new"],
    [key("Tab", { ctrlKey: true }), false, "chat.next"],
    [key("Tab", { ctrlKey: true, shiftKey: true }), true, "chat.previous"],
    [key("F6"), false, "focus.next"],
    [key("n", { ctrlKey: true }), true, undefined], // Ctrl+N on a Mac is "next line"
    [key("n", { ctrlKey: true, altKey: true }), false, undefined], // AltGr
    [key("n"), false, undefined],
    [key("Shift", { shiftKey: true }), false, undefined],
  ])("%o (mac %s) is %s", (event, mac, id) => expect(commandForEvent(event, mac)?.id).toBe(id));
  it("never takes the text-editing keys", () => {
    for (const k of ["a", "c", "v", "x", "z"]) expect(commandForEvent(key(k, { ctrlKey: true }), false)).toBeNull();
  });
  it("labels follow the system", () => {
    expect(keysLabel("CmdOrCtrl+Shift+P", true)).toBe("⌘⇧P");
    expect(keysLabel("CmdOrCtrl+Shift+P", false)).toBe("Ctrl+Shift+P");
  });
});

describe("history", () => {
  const now = new Date(2026, 11, 24, 0, 30).getTime();
  const row = (id, daysAgo, rest = {}) => ({ key: id, id, title: id, at: now - daysAgo * 86_400_000, kind: "quick", pinned: false, archived: false, folder: null, ...rest });
  it("groups by calendar day, not by 24 hours", () => {
    expect(ageGroup(now - 45 * 60_000, now)).toBe("Yesterday");
    expect(ageGroup(now - 10 * 60_000, now)).toBe("Today");
    expect(ageGroup(now - 6 * 86_400_000, now)).toBe("Previous 7 days");
    expect(ageGroup(now - 7 * 86_400_000, now)).toBe("Older");
  });
  it("the sidebar shows each chat once: pinned, folders, then recents by last use", () => {
    const rows = [row("d", 30), row("a", 0), row("b", 0, { pinned: true, folder: "Work" }), row("c", 3, { folder: "Work" })];
    expect(sidebarGroups(rows, { created: ["Empty"] }).map((g) => [g.label, g.rows.map((r) => r.id)])).toEqual([["Pinned", ["b"]], ["Empty", []], ["Work", ["c"]], ["Recents", ["a", "d"]]]);
    expect(sidebarGroups([]).map((g) => g.label)).toEqual(["Recents"]); // it also holds the New folder button
  });
  it("filters by words, kind and archive", () => {
    const rows = [row("Launch plan", 0), row("Budget", 1, { folder: "Launch", kind: "agentic" }), row("Old launch", 2, { archived: true })];
    expect(filterRows(rows, { text: "launch" }).map((r) => r.id)).toEqual(["Launch plan", "Budget"]);
    expect(filterRows(rows, { text: "plan LAUNCH" }).map((r) => r.id)).toEqual(["Launch plan"]);
    expect(filterRows(rows, { kind: "agentic" }).map((r) => r.id)).toEqual(["Budget"]);
    expect(filterRows(rows, { archived: true }).map((r) => r.id)).toEqual(["Old launch"]);
  });
  it("sorts without changing its input", () => {
    const rows = [row("b", 1), row("a", 2), row("C", 0)];
    expect(sortRows(rows, { by: "title", down: false }).map((r) => r.id)).toEqual(["a", "b", "C"]);
    expect(rows.map((r) => r.id)).toEqual(["b", "a", "C"]);
  });
  it("selects like a file manager", () => {
    const keys = ["a", "b", "c", "d"];
    let s = selectWith({ keys, selected: new Set(), anchor: null }, "b");
    s = selectWith({ keys, ...s }, "d", { range: true });
    expect([...s.selected]).toEqual(["b", "c", "d"]);
    s = selectWith({ keys, ...s }, "a", { range: true });
    expect([...s.selected]).toEqual(["a", "b"]);
    s = selectWith({ keys, ...s }, "a", { toggle: true });
    expect([...s.selected]).toEqual(["b"]);
  });

  const thread = (id, rest) => ({ id, title: id, updated_at: "2026-12-20T00:00:00Z", pinned: false, archived: false, folder: null, ...rest });
  const setup = ({ update = async () => {}, remove = async () => {} } = {}) => {
    const server = [thread("x"), thread("y"), thread("z", { archived: true })];
    const repo = { listThreads: vi.fn(async ({ archived }) => ({ threads: server.filter((t) => t.archived === (archived === "true")) })) };
    const store = createAgenticHistory({ repo, device: { listThreads: async () => ({ threads: [{ id: "local", title: "local", updated_at: 1 }] }) }, api: { updateThread: update, deleteThread: remove } });
    return { store, repo, server, ids: () => store.get().rows.map((r) => r.id).sort() };
  };
  it("asks the account only when signed in, and forgets its rows on sign-out", async () => {
    const { store, repo, ids } = setup();
    store.setSignedIn(false);
    await vi.waitFor(() => expect(ids()).toEqual(["local"]));
    expect(repo.listThreads).not.toHaveBeenCalled();
    store.setSignedIn(true);
    await vi.waitFor(() => expect(ids()).toEqual(["local", "x", "y", "z"]));
    store.setSignedIn(false);
    expect(ids()).toEqual([]);
  });
  it("a refused change comes back", async () => {
    const { store, ids } = setup({ remove: async (id) => { if (id === "x") throw new Error("500"); } });
    store.setSignedIn(true);
    await vi.waitFor(() => expect(store.get().loaded).toBe(true));
    const pending = store.remove(["x", "y"]);
    expect(ids()).toEqual(["local", "z"]);
    expect(await pending).toBe(1);
    expect(ids()).toEqual(["local", "x", "z"]);
  });
  it("offline keeps what is on screen", async () => {
    const { store, repo, ids } = setup();
    store.setSignedIn(true);
    await vi.waitFor(() => expect(store.get().loaded).toBe(true));
    repo.listThreads.mockRejectedValue(new Error("offline"));
    await store.refresh();
    expect(ids()).toEqual(["local", "x", "y", "z"]);
    expect(store.get().error).toBe(true);
  });
});

describe("palette", () => {
  it("ranks exact, start, word, inside", () => {
    const s = ["AI Humanizer", "Humanize", "The human", "superhuman", "banana"].map((t) => score("human", t));
    expect(s).toEqual([60, 80, 60, 40, 0]);
    expect(score("human", "human")).toBe(100);
    expect(score("aihu", "AI Humanizer")).toBe(10);
  });
  it("puts the section with the best match first, and keeps message hits", () => {
    const out = rank("budget", [{ id: "chats", items: [{ label: "Some budget talk" }] }, { id: "messages", items: [{ label: "Trip", found: true }] }, { id: "tools", items: [{ label: "Budget Maker" }] }, { id: "none", items: [{ label: "zzz" }] }]);
    expect(out.map((s) => s.id)).toEqual(["tools", "chats", "messages"]);
  });
});

describe("frame", () => {
  it.each([
    ["/chat/abc", "chat", true, "chat"],
    ["/agentic-chat", "agentic", true, "agentic"],
    ["/agentic-chat/sheets/s1", "agentic", true, null],
    ["/agentic-chat/connectors", "connections", true, null],
    ["/ai-tools", "tools", true, null],
    ["/ai-tools/ai-humanizer", "tools", true, "tool"],
    ["/history", "history", true, null],
    ["/compare-mode", "compare", true, null],
    ["/compare/abc", "compare", true, null],
    ["/soul", "souls", true, "page"],
    ["/soul/emma/t1", "souls", true, "agentic"],
    ["/library", "library", true, "page"],
    ["/feed", "feed", true, "page"],
    ["/agentic-chat/scheduled", "scheduled", true, "page"],
    ["/credits", "plans", true, null],
    ["/login", "account", false, null],
  ])("%s", (p, area, sidebar, details) => expect(viewFor(p)).toEqual({ area, sidebar, details }));
  it("reads the open chat from every kind of address, and only from those", () => {
    expect(["/chat/a", "/agentic-chat/a", "/compare/a", "/soul/emma/a"].map(chatIdIn)).toEqual(["a", "a", "a", "a"]);
    expect(["/chat", "/compare-mode", "/soul/emma", "/agentic-chat/scheduled", "/agentic-chat/connectors", "/library"].map(chatIdIn)).toEqual([null, null, null, null, null, null]);
  });
  it("knows an empty new chat", () => {
    expect(["/chat", "/chat/", "/agentic-chat", "/quick-chat"].every(isStart)).toBe(true);
    expect(["/chat/a", "/agentic-chat/connectors", "/ai-tools"].some(isStart)).toBe(false);
  });
  it("finds the open chat", () => {
    expect(chatIdIn("/chat/a%20b")).toBe("a b");
    expect(chatIdIn("/agentic-chat/x1")).toBe("x1");
    expect(chatIdIn("/agentic-chat/connectors")).toBeNull();
    expect(chatIdIn("/ai-tools/x")).toBeNull();
  });
  it("a late clean-up never removes the next screen's controls", () => {
    const next = vi.fn();
    publishControls("old", { onNewChat: vi.fn() });
    publishControls("new", { onNewChat: next });
    releaseControls("old");
    expect(screenHandlers().create).toBe(next);
    releaseControls("new");
    expect(screenHandlers().create).toBeUndefined();
  });
  it("settings: old tab names land somewhere real, and gated ones stay hidden", () => {
    expect(settingsHref("behavior")).toBe("/settings/appearance");
    expect(settingsHref({ id: "memory", chatType: "quick" })).toBe("/settings/memory");
    expect(settingsHref("plans")).toBe("/subscription");
    expect(settingsHref("unknown")).toBe("/settings");
    const ids = (access) => settingsFor(access).flat().map((i) => i.id);
    expect(ids({ signedIn: false, agentic: false })).toEqual(["usage", "appearance", "memory", "storage", "desktop", "plans"]);
    expect(ids({ signedIn: true, agentic: true })).toContain("privacy");
    expect(matchSettings(settingsFor({ signedIn: true, agentic: true }), "dark").flat().map((i) => i.id)).toEqual(["appearance"]);
    expect(matchSettings(settingsFor({ signedIn: true, agentic: true }), "zzz")).toEqual([]);
  });
  it.each([
    ["/settings", { section: null, tab: null }],
    ["/settings/usage", { section: "usage", tab: null }],
    ["/account?tab=security", { section: "account", tab: "security" }],
    ["/desktop-preferences", { section: "desktop", tab: null }],
    ["/chat", null],
    ["/settings/a/b", null],
  ])("%s is settings", (href, expected) => expect(overlayAt(new URL(href, "http://x"))).toEqual(expected && { kind: "settings", ...expected }));
  it("plans keep what was asked for", () => {
    const { kind, query } = overlayAt(new URL("/subscription?plan=pro&interval=year", "http://x"));
    expect([kind, query.get("plan"), query.get("interval")]).toEqual(["plans", "pro", "year"]);
  });
  it("greets by time, language and a name a person would use", () => {
    expect([4, 5, 11, 12, 17, 18, 23].map((h) => greeting("en", h).split(" ")[1])).toEqual(["evening", "morning", "morning", "afternoon", "afternoon", "evening", "evening"]);
    expect(greeting("es-MX", 9)).toBe("Buenos días");
    expect(greeting("xx", 9)).toBe("Good morning");
    expect(["ada.lovelace42@x.com", "@ada", "12345@x.com", "", null].map(firstName)).toEqual(["Ada", "@ada", "", "", ""]);
  });
  it("arrow keys stop at the ends", () => {
    expect([moveIndex("ArrowDown", 2, 3), moveIndex("ArrowUp", 0, 3), moveIndex("End", 0, 3), moveIndex("ArrowDown", 0, 0), moveIndex("x", 0, 3)]).toEqual([2, 0, 2, null, null]);
  });
  it("the outline holds the user's messages only", () => {
    document.body.innerHTML = '<div data-message-id="1" class="flex items-end"><div class="break-words"> Hello\n there </div><div>Copy</div></div><div data-message-id="2"><div class="break-words">answer</div></div><div data-message-id="3" class="items-end"><img></div>';
    expect(readOutline(document.body)).toEqual([{ id: "1", text: "Hello there" }, { id: "3", text: "Attachment" }]);
  });
});

describe("where the choice of chat opens", () => {
  const box = { left: 8, right: 264, top: 48, bottom: 80 };
  it("beside the sidebar's button, under one in the top bar, never outside the window", () => {
    expect(placeBeside(box, true, { width: 1400 })).toEqual({ left: 270, top: 44 });
    expect(placeBeside({ ...box, left: 900, right: 1000 }, false, { width: 1100 })).toEqual({ left: 696, top: 86 });
    expect(placeBeside({ ...box, right: 420 }, true, { width: 640 }).left).toBe(328);
  });
});
