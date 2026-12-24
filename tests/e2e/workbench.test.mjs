/** The desktop frame, driven the way a person would: keyboard, mouse, menus and windows. */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { CODE, startMockBackend } from "../mock-backend.mjs";
import { launch } from "./harness.mjs";

const until = async (check, what, ms = 10_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  assert.fail(`Timed out: ${what}`);
};

describe("workbench", () => {
  let t;
  let p;
  let server;
  const at = () => p.evaluate(() => location.pathname);
  const arrive = (path) => until(async () => (await at()) === path, `address ${path}`);
  const pane = (name) => p.locator(`[data-pane="${name}"]`);
  const width = async (name) => Math.round((await pane(name).boundingBox()).width);
  const box = () => pane("main").locator("textarea:visible, [contenteditable=true]:visible").last();
  const row = (name) => p.getByTestId("history-pane").getByRole("treeitem", { name });
  const say = async (words) => {
    await box().fill(words);
    await p.keyboard.press("Enter");
    await pane("main").getByText(/word12/).last().waitFor();
    await until(async () => (await p.getByTestId("status-bar").innerText()).includes("Ready"), "the answer ends");
  };

  before(async () => {
    server = await startMockBackend();
    server.state.plan = "PRO";
    t = await launch({ backend: server });
    p = t.page;
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 880));
    await t.go("/login?from=/chat");
    await p.locator("#login-email").fill("test@example.com");
    await p.getByTestId("login-email-continue").click();
    await p.getByText("Enter your code").waitFor();
    await p.locator("input:visible").first().click();
    await p.keyboard.type(CODE);
    await arrive("/chat");
    await p.getByRole("button", { name: "Enable this later" }).click();
    await row(/Launch plan/).waitFor();
  });
  after(async () => {
    await t.app.close();
    await server.close();
  });

  it("the shortcuts for each area work", async () => {
    for (const [keys, path] of [["ControlOrMeta+2", "/agentic-chat"], ["ControlOrMeta+3", "/ai-tools"], ["ControlOrMeta+4", "/history"], ["ControlOrMeta+,", "/settings/general"], ["ControlOrMeta+1", "/chat"]]) {
      await p.keyboard.press(keys);
      await arrive(path);
    }
    await p.keyboard.press("ControlOrMeta+[");
    await arrive("/settings/general");
    await p.keyboard.press("ControlOrMeta+]");
    await arrive("/chat");
  });
  it("a menu click and the same key press together run once", async () => {
    const open = await pane("sidebar").isVisible();
    await p.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "b", [window.heyopen.platform === "darwin" ? "metaKey" : "ctrlKey"]: true, bubbles: true })));
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send("app:command", { name: "run", id: "sidebar.toggle" }));
    await p.waitForTimeout(300);
    assert.equal(await pane("sidebar").isVisible(), !open);
    await p.keyboard.press("ControlOrMeta+b");
    await pane("sidebar").waitFor();
  });
  it("the native menu carries every command", async () => {
    const run = await t.app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("go.tools")?.accelerator);
    assert.equal(run, "CmdOrCtrl+3");
    await t.app.evaluate(({ Menu, BrowserWindow }) => Menu.getApplicationMenu().getMenuItemById("go.tools").click(undefined, BrowserWindow.getAllWindows()[0]));
    await arrive("/ai-tools");
    await p.keyboard.press("ControlOrMeta+1");
    await arrive("/chat");
  });

  it("panes resize by mouse and keyboard, reset, collapse, and are remembered", async () => {
    const divider = p.getByRole("separator", { name: "Resize sidebar" });
    const from = await divider.boundingBox();
    await p.mouse.move(from.x, 400);
    await p.mouse.down();
    await p.mouse.move(from.x + 80, 400, { steps: 5 });
    await p.mouse.up();
    assert.equal(await width("sidebar"), 344);
    await divider.focus();
    await p.keyboard.press("ArrowLeft");
    assert.equal(await width("sidebar"), 328);
    await p.reload();
    await pane("sidebar").waitFor();
    assert.equal(await width("sidebar"), 328);
    await p.getByRole("separator", { name: "Resize sidebar" }).dblclick();
    assert.equal(await width("sidebar"), 264);
    const now = await p.getByRole("separator", { name: "Resize sidebar" }).boundingBox();
    await p.mouse.move(now.x, 400);
    await p.mouse.down();
    await p.mouse.move(60, 400, { steps: 6 });
    await p.mouse.up();
    await until(async () => !(await pane("sidebar").isVisible()), "the sidebar collapses");
    await p.keyboard.press("ControlOrMeta+b");
    await pane("sidebar").waitFor();
  });
  it("the frame stays mounted when the screen changes", async () => {
    await pane("sidebar").evaluate((el) => (el.__mine = true));
    await p.keyboard.press("ControlOrMeta+2");
    await arrive("/agentic-chat");
    assert.equal(await pane("sidebar").evaluate((el) => el.__mine), true);
    await p.keyboard.press("ControlOrMeta+1");
    await arrive("/chat");
  });

  it("a finished chat stays in history on every screen", async () => {
    await say("Pricing models for a small team");
    await say("And for a large one?");
    for (const path of ["/agentic-chat", "/settings/general", "/agentic-chat"]) await t.go(path);
    await row(/Pricing models/).waitFor();
    await t.go("/history");
    await p.getByRole("row", { name: /Pricing models/ }).waitFor();
    await t.go("/agentic-chat");
    await row(/Pricing models/).click();
    await pane("main").getByText("And for a large one?").waitFor();
  });
  it("the inspector lists the messages and jumps to one", async () => {
    await p.keyboard.press("ControlOrMeta+j");
    await p.getByTestId("inspector").getByRole("tab", { name: "Outline" }).click();
    const items = p.getByRole("listbox", { name: "Messages in this chat" }).getByRole("option");
    await until(async () => (await items.count()) === 2, "two messages in the outline");
    await items.nth(1).click();
    assert.equal(await items.nth(1).getAttribute("aria-selected"), "true");
  });
  it("a model can be chosen with the keyboard alone", async () => {
    await p.keyboard.press("ControlOrMeta+Shift+m");
    const models = p.getByRole("listbox", { name: "Models" });
    await models.getByRole("option", { name: /Mock Max/ }).click(); // needs a higher plan
    await pane("main").getByText(/Upgrade your subscription/).waitFor();
    assert.equal(await models.getByRole("option", { name: /Mock Max/ }).getAttribute("aria-selected"), "false");
    await p.keyboard.press("ControlOrMeta+Shift+m");
    const filter = p.getByRole("searchbox", { name: "Filter models" });
    await until(() => filter.evaluate((el) => el === document.activeElement), "the model filter has focus");
    await p.keyboard.type("deep");
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("Enter");
    await until(async () => (await p.getByTestId("status-bar").innerText()).includes("Mock Deep"), "the new model in the status bar");
    assert.equal(await models.getByRole("option", { name: "Mock Deep" }).getAttribute("aria-selected"), "true");
    await p.keyboard.press("ControlOrMeta+l");
    await say("Use the other model");
    const sent = JSON.parse(server.seen.filter((r) => r.path === "/api/chat").at(-1).body);
    assert.match(JSON.stringify(sent), /mock-deep/);
    await p.keyboard.press("ControlOrMeta+j");
  });
  it("F6 moves through the panes", async () => {
    const where = () => p.evaluate(() => document.activeElement.closest("[data-pane]")?.dataset.pane);
    await p.keyboard.press("ControlOrMeta+l");
    assert.equal(await where(), "main");
    await p.keyboard.press("F6");
    assert.equal(await where(), "sidebar");
    await p.keyboard.press("Shift+F6");
    assert.equal(await where(), "main");
  });
  it("Ctrl+Tab steps through chats", async () => {
    const before = await at();
    await p.keyboard.press("Control+Tab");
    await until(async () => (await at()) !== before, "another chat");
    await p.keyboard.press("Control+Shift+Tab");
    await arrive(before);
  });

  it("search finds chats, message text, tools and commands", async () => {
    const list = p.getByRole("listbox", { name: "Results" });
    await p.keyboard.press("ControlOrMeta+k");
    await p.keyboard.type("large one");
    await list.getByRole("option", { name: /Pricing models/ }).waitFor();
    await p.keyboard.press("ControlOrMeta+a");
    await p.keyboard.type("humanizer");
    await list.getByRole("option", { name: /AI Humanizer/ }).first().waitFor();
    await p.keyboard.press("Enter");
    await arrive("/ai-tools/ai-humanizer");
    await p.keyboard.press("ControlOrMeta+Shift+p");
    await p.keyboard.type("history");
    await p.keyboard.press("Enter");
    await arrive("/history");
  });
  it("typing in a dialog never triggers a shortcut behind it", async () => {
    await p.keyboard.press("ControlOrMeta+k");
    await p.keyboard.press("ControlOrMeta+1");
    await p.waitForTimeout(200);
    assert.equal(await at(), "/history");
    await p.keyboard.press("Escape");
    await until(async () => (await p.locator("dialog[open]").count()) === 0, "the dialog closes");
  });

  it("a tool's form and result are divided by a movable divider", async () => {
    await t.go("/ai-tools/ai-humanizer");
    const divider = p.getByRole("separator", { name: "Resize form and result" });
    await divider.waitFor();
    const form = () => p.locator(".ws-cols > *").first().boundingBox().then((b) => Math.round(b.width));
    const before = await form();
    const b = await divider.boundingBox();
    await p.mouse.move(b.x, b.y + 60);
    await p.mouse.down();
    await p.mouse.move(b.x + 100, b.y + 60, { steps: 5 });
    await p.mouse.up();
    assert.ok(Math.abs((await form()) - before - 100) <= 12, `${before} to ${await form()}`);
  });

  it("rename, pin and move work from the keyboard and the native menu", async () => {
    await t.go("/agentic-chat");
    await row(/Competitor/).focus();
    await p.keyboard.press("F2");
    await p.keyboard.type("Rival notes");
    await p.keyboard.press("Enter");
    await row(/Rival notes/).waitFor();
    await until(() => server.state.threads.some((x) => x.title === "Rival notes"), "the account has the new name");
    await t.answer("Pin");
    await row(/Rival notes/).click({ button: "right" });
    await until(() => server.state.threads.find((x) => x.id === "th-old").pinned, "pinned at the account");
    await p.getByRole("group", { name: "Pinned" }).getByRole("treeitem", { name: /Rival notes/ }).waitFor();
    await t.answer("Finance");
    await row(/Launch plan/).click({ button: "right" });
    await p.getByRole("group", { name: "Finance" }).getByRole("treeitem", { name: /Launch plan/ }).waitFor();
  });
  it("dragging a chat onto a folder moves it", async () => {
    await row(/Pricing models/).dragTo(p.getByRole("group", { name: "Finance" }));
    await p.getByRole("group", { name: "Finance" }).getByRole("treeitem", { name: /Pricing models/ }).waitFor();
  });
  it("history: select many, cancel, then delete them", async () => {
    await t.go("/history");
    const r = (name) => p.getByRole("row", { name });
    await r(/Launch plan/).click();
    await r(/Q1 budget/).click({ modifiers: ["ControlOrMeta"] });
    await p.getByText("2 selected").waitFor();
    await p.keyboard.press("Delete"); // no queued answer: Cancel
    await p.waitForTimeout(300);
    assert.equal(server.state.threads.length, 5);
    await t.answer("Delete 2 chats");
    await p.keyboard.press("Delete");
    await until(() => server.state.threads.length === 3, "both gone from the account");
    await until(async () => (await r(/Launch plan/).count()) === 0, "and from the table");
    assert.match((await t.asked()).at(-1).message, /Delete 2 chats/);
  });
  it("a delete the account refuses puts the chat back and says so", async () => {
    server.state.refuseThreads = true;
    await t.answer("Delete chat");
    await p.getByRole("row", { name: /Rival notes/ }).click();
    await p.keyboard.press("Delete");
    await p.getByTestId("status-bar").getByText(/couldn’t be deleted/).waitFor();
    await p.getByRole("row", { name: /Rival notes/ }).waitFor();
    server.state.refuseThreads = false;
  });

  it("a chat opens in its own window, with the same session", async () => {
    const [other] = await Promise.all([t.app.waitForEvent("window"), p.getByRole("row", { name: /Rival notes/ }).focus().then(() => p.keyboard.press("ControlOrMeta+Enter"))]);
    await other.getByRole("button", { name: "Account: test@example.com" }).waitFor();
    assert.equal(await other.evaluate(() => location.pathname), "/agentic-chat/th-old");
    assert.equal(await at(), "/history");
    await other.close();
    await until(async () => (await t.app.windows()).length === 1, "one window left");
  });
  it("a window can only open on the app's own addresses", async () => {
    for (const to of ["https://evil.test", "//evil.test", "/terms", "javascript:alert(1)", null, 7]) {
      const refused = await p.evaluate((x) => window.heyopen.openWindow(x).then(() => false, () => true), to);
      assert.equal(refused, true, String(to));
    }
    assert.equal((await t.app.windows()).length, 1);
  });
  it("nothing crashed on the way", () => {
    assert.deepEqual(t.errors.filter((e) => /TypeError|ReferenceError|Minified React|screen crashed|same key/.test(e)), []);
  });
});
