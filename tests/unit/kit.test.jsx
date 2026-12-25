/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHARED } from "../../scripts/shared-resolver.mjs";
import { SHARED_EDITS, editShared } from "../../scripts/renderer-env.mjs";
import { createDownloads, freePath } from "../../src/main/downloads.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const storage = new Map();
vi.stubGlobal("localStorage", { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) });
window.heyopen = { platform: "linux", menu: vi.fn(), confirm: vi.fn() };
globalThis.CSS ??= { escape: String };

const { clock, columnsFor, fitZoom, keepInside, nextBox, zoomAt, zoomStep } = await import("../../src/renderer/kit/geometry.js");
const { useCollection } = await import("../../src/renderer/kit/use-collection.js");
const { usePages } = await import("../../src/renderer/kit/use-pages.js");
const { popupActions } = await import("../../src/renderer/kit/actions.jsx");
const { MAX_PINS, togglePin, toolsAtHand } = await import("../../src/renderer/app/tool-shelf.js");
const { playerKey } = await import("../../src/renderer/kit/player.jsx");

const box = (left, top, width = 100, height = 100) => ({ left, top, width, height });

describe("moving by sight", () => {
  const grid = [box(0, 0), box(110, 0), box(220, 0), box(0, 110), box(110, 110)];
  it("goes to the neighbour on that side", () => {
    expect(nextBox(grid, 1, "ArrowRight")).toBe(2);
    expect(nextBox(grid, 1, "ArrowLeft")).toBe(0);
    expect(nextBox(grid, 1, "ArrowDown")).toBe(4);
    expect(nextBox(grid, 3, "ArrowUp")).toBe(0);
  });
  it("lands on the closest tile when the last row is short, and stops at the edge", () => {
    expect(nextBox(grid, 2, "ArrowDown")).toBe(4);
    expect(nextBox(grid, 0, "ArrowUp")).toBeNull();
    expect(nextBox(grid, 2, "ArrowRight")).toBeNull();
  });
  it("crosses columns of uneven tiles", () => {
    const columns = [box(0, 0, 100, 300), box(0, 310), box(110, 0, 100, 80), box(110, 90, 100, 200)];
    expect(nextBox(columns, 0, "ArrowRight")).toBe(3);
    expect(nextBox(columns, 2, "ArrowDown")).toBe(3);
  });
  it("counts the columns that fit", () => expect([columnsFor(1000, 240, 10), columnsFor(100, 240, 10)]).toEqual([4, 1]));
});

describe("zoom", () => {
  it("shows all of a large picture and never enlarges a small one", () => {
    expect(fitZoom({ width: 2000, height: 1000 }, { width: 1000, height: 1000 })).toBe(0.5);
    expect(fitZoom({ width: 20, height: 20 }, { width: 1000, height: 1000 })).toBe(1);
  });
  it("keeps the point under the pointer where it is", () => {
    const next = zoomAt({ zoom: 1, x: 0, y: 0 }, 2, { x: 100, y: 50 });
    expect(next).toEqual({ zoom: 2, x: -100, y: -50 });
    expect((100 - next.x) / next.zoom).toBe(100);
  });
  it("steps in round figures between the limits", () => {
    expect([zoomStep(0.67, 1), zoomStep(1, 1), zoomStep(1, -1), zoomStep(8, 1)]).toEqual([0.75, 1.5, 0.75, 8]);
    expect(zoomAt({ zoom: 1, x: 0, y: 0 }, 100).zoom).toBe(8);
  });
  it("does not let a picture leave the window", () => {
    expect(keepInside({ zoom: 1, x: 900, y: 40 }, { width: 1400, height: 500 }, { width: 1000, height: 600 })).toEqual({ zoom: 1, x: 200, y: 0 });
  });
});

it("a clock reads like one", () => expect([0, 65, 3700, NaN].map(clock)).toEqual(["0:00", "1:05", "1:01:40", "0:00"]));

describe("player keys", () => {
  const video = () => ({ paused: true, duration: 60, currentTime: 20, volume: 0.5, muted: true, loop: false, play: vi.fn(() => Promise.resolve()), pause: vi.fn() });
  it("play, seek, volume", () => {
    const v = video();
    for (const key of [" ", "ArrowRight", "j", "ArrowUp", "r"]) expect(playerKey({ key }, v)).toBe(true);
    expect(v.play).toHaveBeenCalledOnce();
    expect(v).toMatchObject({ currentTime: 15, volume: 0.6, muted: false, loop: true });
  });
  it("leaves the arrows to the viewer when asked, and shortcuts to the app", () => {
    expect(playerKey({ key: "ArrowRight" }, video(), { arrows: false })).toBe(false);
    expect(playerKey({ key: "k", ctrlKey: true }, video())).toBe(false);
  });
});

describe("in React", () => {
  let root;
  let host;
  beforeEach(() => {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  });
  afterEach(() => act(() => root.unmount()));
  const draw = (ui) => act(async () => root.render(ui));

  describe("collection", () => {
    const calls = {};
    const items = ["a", "b", "c", "d"].map((id) => ({ id }));
    let got;
    function List() {
      const c = useCollection(items, { keyOf: (i) => i.id, onOpen: calls.open, onPreview: calls.look, onMenu: calls.menu, onDelete: calls.remove, onCopy: calls.copy });
      got = c;
      return <ul {...c.rootProps}>{items.map((i) => <li key={i.id} {...c.itemProps(i)}>{i.id}</li>)}</ul>;
    }
    const el = (id) => host.querySelector(`[data-key="${id}"]`);
    const chosen = () => got.selected.map((i) => i.id).join("");
    const click = (id, init) => act(() => el(id).dispatchEvent(new MouseEvent("click", { bubbles: true, ...init })));
    const press = (key, init) => act(() => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })));
    beforeEach(async () => {
      for (const name of ["open", "look", "menu", "remove", "copy"]) calls[name] = vi.fn();
      await draw(<List />);
      el("a").focus();
    });
    it("selects with the mouse as a file manager does", () => {
      click("b");
      click("d", { shiftKey: true });
      expect(chosen()).toBe("bcd");
      click("c", { ctrlKey: true });
      expect(chosen()).toBe("bd");
      act(() => host.querySelector("ul").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
      expect(chosen()).toBe("");
    });
    it("moves, extends, opens, previews, copies and deletes from the keyboard", () => {
      press("ArrowDown");
      expect([chosen(), document.activeElement.dataset.key]).toEqual(["b", "b"]);
      press("ArrowDown", { shiftKey: true });
      expect(chosen()).toBe("bc");
      press("Delete");
      expect(calls.remove.mock.calls[0][0].map((i) => i.id)).toEqual(["b", "c"]);
      press("a", { ctrlKey: true });
      expect(chosen()).toBe("abcd");
      press("Escape");
      expect(chosen()).toBe("");
      press("Enter");
      press(" ");
      press("c", { metaKey: true });
      expect([calls.open.mock.calls[0][0].id, calls.look.mock.calls[0][0].id, calls.copy.mock.calls[0][0][0].id]).toEqual(["c", "c", "c"]);
    });
    it("a right click outside the selection acts on that item alone", () => {
      click("a");
      act(() => el("c").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
      expect(calls.menu.mock.calls[0][0].map((i) => i.id)).toEqual(["c"]);
      expect(chosen()).toBe("c");
    });
    it("one item is in the tab order", () => {
      click("c");
      expect([...host.querySelectorAll("[tabindex='0']")].map((e) => e.dataset.key)).toEqual(["c"]);
    });
  });

  describe("pages of a list", () => {
    let list;
    const List = ({ load }) => ((list = usePages(load)), null);
    const page = (ids, next = null) => ({ items: ids.map((id) => ({ id })), next });
    const ids = () => list.items?.map((i) => i.id).join("");
    it("adds pages, drops repeats, and stops at the end", async () => {
      const load = vi.fn(async (cursor) => (cursor ? page(["b", "c"]) : page(["a", "b"], 2)));
      await draw(<List load={load} />);
      await act(async () => list.more());
      expect([ids(), list.next]).toEqual(["abc", null]);
      await act(async () => list.more());
      expect(load).toHaveBeenCalledTimes(2);
    });
    it("keeps the list when a later page fails, and can try again", async () => {
      let down = true;
      const load = async (cursor) => {
        if (cursor && down) throw new Error("down");
        return cursor ? page(["b"]) : page(["a"], 2);
      };
      vi.spyOn(console, "warn").mockImplementation(() => {});
      await draw(<List load={load} />);
      await act(async () => list.more());
      expect([ids(), list.status]).toEqual(["a", "more-error"]);
      down = false;
      await act(async () => list.more());
      expect([ids(), list.status]).toEqual(["ab", "ready"]);
    });
    it("a slow answer for an old filter never shows", async () => {
      let answer;
      await draw(<List load={() => new Promise((r) => (answer = r))} />);
      await draw(<List load={async () => page(["new"])} />);
      await act(async () => answer(page(["old"])));
      expect(ids()).toBe("new");
    });
  });
});

describe("actions", () => {
  it("the menu leaves out what can't be done and never starts or ends with a divider", async () => {
    const run = vi.fn();
    window.heyopen.menu.mockResolvedValue("go");
    await popupActions([{ id: "x", label: "X", enabled: false, run }, null, { id: "go", label: "Go", menuLabel: "Go…", run }, null, null]);
    expect(window.heyopen.menu).toHaveBeenCalledWith([{ id: "go", label: "Go…" }]);
    expect(run).toHaveBeenCalledOnce();
  });
});

describe("downloads", () => {
  it("never overwrites a file or leaves the folder", () => {
    const taken = new Set(["/d/plan.pdf", "/d/plan (2).pdf"]);
    expect(freePath("/d", "plan.pdf", (f) => taken.has(f))).toBe("/d/plan (3).pdf");
    expect(freePath("/d", "../../etc/passwd", () => false).startsWith("/d/")).toBe(true);
    expect(freePath("/d", "..", () => false)).toBe("/d/download");
    expect(freePath("/d", ".bashrc", () => false)).toBe("/d/bashrc");
  });
  it("saves to Downloads, asks for “Save as…”, and only names files it saved", () => {
    let begin;
    const told = [];
    const contents = { isDestroyed: () => false, downloadURL: vi.fn() };
    const service = createDownloads({ session: { on: (_e, fn) => (begin = fn) }, folder: () => "/nowhere", tell: (_c, m) => told.push(m), log: { warn() {} } });
    const item = (url) => {
      let file = "";
      let done;
      return { getURL: () => url, getFilename: () => "fox.png", setSavePath: vi.fn((f) => (file = f)), getSavePath: () => file, once: (_e, fn) => (done = fn), finish: (state) => done(null, state) };
    };
    const first = item("a");
    begin(null, first, contents);
    first.finish("completed");
    expect(told[0]).toMatchObject({ ok: true, name: "fox.png" });
    expect(service.fileOf(told[0].id)).toBe(path.join("/nowhere", "fox.png"));
    expect(service.fileOf(99)).toBeNull();
    service.saveAs(contents, "b");
    const second = item("b");
    begin(null, second, contents);
    expect(second.setSavePath).not.toHaveBeenCalled();
  });
});

describe("changes to shared files", () => {
  it.each(Object.keys(SHARED_EDITS))("%s still has the part they need", (file) => {
    const code = fs.readFileSync(path.join(SHARED, file), "utf8");
    expect(editShared(file, code)).not.toBe(code);
  });
  it("a miss stops the build, and other files are left alone", () => {
    expect(() => editShared(Object.keys(SHARED_EDITS)[0], "nothing here")).toThrow("SHARED_EDITS");
    expect(editShared("lib/theme.js", "x")).toBeNull();
  });
});

describe("pinned tools", () => {
  it("an empty chat offers six real tools: pinned, last used, then starters, none twice", () => {
    const { tools } = JSON.parse(fs.readFileSync(path.join(SHARED, "../generated/tools-catalog.json"), "utf8"));
    const known = new Set(tools.map((t) => t.slug));
    const fresh = toolsAtHand({ pinned: [], recent: [] });
    expect(fresh).toHaveLength(6);
    expect(fresh.filter((s) => !known.has(s))).toEqual([]);
    const used = toolsAtHand({ pinned: ["ai-humanizer"], recent: ["ai-writer", "ai-humanizer"] });
    expect(used.slice(0, 2)).toEqual(["ai-humanizer", "ai-writer"]);
    expect(new Set(used).size).toBe(6);
  });
  it("pins are kept in order, up to a limit", () => {
    for (let i = 0; i < MAX_PINS; i += 1) expect(togglePin(`t${i}`)).toBe(true);
    expect(togglePin("one-too-many")).toBe(false);
    expect(togglePin("t0")).toBe(true);
    expect(JSON.parse(storage.get("heyopen:pinnedTools"))).toHaveLength(MAX_PINS - 1);
  });
});
