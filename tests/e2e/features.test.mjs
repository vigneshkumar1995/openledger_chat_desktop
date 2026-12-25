/** Compare, Souls, Library, Community Feed and the rest, against a backend that answers for them. */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { CODE, startMockBackend } from "../mock-backend.mjs";
import { SOUL_ID } from "../mock-features.mjs";
import { launch } from "./harness.mjs";

const until = async (check, what, ms = 10_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  assert.fail(`Timed out: ${what}`);
};
async function start(plan) {
  const server = await startMockBackend();
  Object.assign(server.state, { plan, features: true });
  server.state.threads.push({ id: "33333333-3333-4333-8333-333333333333", title: "Grammar with Emma", soul_id: SOUL_ID, last_run_at: new Date().toISOString(), updated_at: new Date().toISOString(), pinned: false, archived: false, folder: null, project_id: null });
  const t = await launch({ backend: server });
  await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 880));
  return t;
}
async function signIn(t, name) {
  const p = t.page;
  await t.go("/login?from=/chat");
  await p.locator("#login-email").fill(`${name}@example.com`);
  await p.getByTestId("login-email-continue").click();
  await p.getByText("Enter your code").waitFor();
  await p.locator("input:visible").first().click();
  await p.keyboard.type(CODE);
  await p.getByRole("button", { name: "Enable this later" }).click();
  await p.getByTestId("chat-list").getByRole("treeitem", { name: /Launch plan/ }).waitFor();
}

describe("the web app's other features", () => {
  let t;
  let p;
  let server;
  const at = () => p.evaluate(() => location.pathname + location.search);
  const arrive = (path) => until(async () => (path instanceof RegExp ? path.test(await at()) : (await at()) === path), `address ${path}`);
  const main = () => p.locator('[data-pane="main"]');
  const place = (name) => p.getByRole("navigation", { name: "Places" }).getByRole("button", { name, exact: true });
  const row = (name) => p.getByTestId("chat-list").getByRole("treeitem", { name });
  const asked = (method, part) => server.seen.filter((r) => r.method === method && r.path.includes(part));
  const question = () => main().getByRole("textbox", { name: "Ask Compare Mode" });
  const pickModels = async (...labels) => {
    await main().getByTitle("Choose the models for this comparison").click();
    /* A new comparison keeps the last line-up, so a model may be in it already. */
    for (const label of labels) {
      const add = p.getByRole("switch", { name: `Add ${label} to Compare` });
      await add.or(p.getByRole("switch", { name: `Remove ${label}` })).waitFor();
      if (await add.count()) await add.click();
    }
    await p.keyboard.press("Escape");
  };

  before(async () => {
    t = await start("PRO");
    ({ page: p, server } = t);
    p.setDefaultTimeout(8000);
    await signIn(t, "test");
  });
  after(async () => {
    await t.app.close();
    await server.close();
  });

  it("every place opens from the sidebar, is marked there, names the window, and never reloads it", async () => {
    await p.evaluate(() => (window.sameWindow = true));
    for (const [name, path] of [["Compare", "/compare-mode"], ["Souls", "/soul"], ["AI Tools", "/ai-tools"], ["Library", "/library"], ["Community Feed", "/feed"], ["History", "/history"], ["Connected apps", "/agentic-chat/connectors"]]) {
      await place(name).click();
      await arrive(path);
      assert.equal(await place(name).getAttribute("aria-current"), "page", name);
      await until(async () => (await p.title()) === `${name} - HeyOpen`, `the title ${name}`);
    }
    await place("More").click();
    for (const [name, path] of [["Scheduled", "/agentic-chat/scheduled"], ["Meeting notes", "/agentic-chat/notes"], ["Photo styles", "/agentic-chat/styles"]]) {
      await place(name).click();
      await arrive(path);
      assert.equal(await place(name).getAttribute("aria-current"), "page", name);
    }
    assert.equal(await p.evaluate(() => window.sameWindow), true);
  });
  it("in the smallest window every place, the chats and the account can still be reached", async () => {
    const size = (w, h) => t.app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setSize(...s), [w, h]);
    await size(640, 480);
    await until(() => p.evaluate(() => innerHeight < 500), "the window is small");
    assert.ok(await p.getByRole("button", { name: /^Account:/ }).evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight));
    await row(/Competitor notes/).click();
    await arrive("/agentic-chat/th-old");
    for (const path of ["/compare-mode", "/library", "/feed", "/agentic-chat/scheduled", "/agentic-chat/styles"]) {
      await t.go(path);
      await arrive(path);
      await until(() => main().evaluate((el) => [el, ...el.querySelectorAll("*")].every((x) => !["auto", "scroll"].includes(getComputedStyle(x).overflowX) || x.scrollWidth <= x.clientWidth + 1)), `${path} fits`);
    }
    await size(1400, 880);
    await until(() => p.evaluate(() => innerHeight > 700), "the window is large again");
  });
  it("shortcuts open them, and Back returns", async () => {
    for (const [key, path] of [["6", "/compare-mode"], ["7", "/soul"], ["8", "/library"], ["9", "/feed"]]) {
      await p.keyboard.press(`ControlOrMeta+${key}`);
      await arrive(path);
    }
    await p.keyboard.press("ControlOrMeta+[");
    await arrive("/library");
  });
  it("the web's older addresses still lead to them", async () => {
    for (const [from, to] of [["/community-feed", "/feed"], ["/agentic-chat/library", "/library"], ["/agentic-chat/souls", "/soul"], ["/agentic-chat/souls/emma-english-teacher", "/soul/emma-english-teacher"]]) {
      await t.go(from);
      await arrive(to);
    }
  });

  describe("compare", () => {
    it("asks each model and shows every answer, then saves the comparison in the history", async () => {
      await place("Compare").click();
      await question().waitFor();
      await pickModels("Claude Opus 5", "Gemini 2.5 Pro");
      await question().fill("Is water wet?");
      await p.keyboard.press("Enter");
      await main().getByText("claude-opus-5 says yes to: Is water wet?").waitFor();
      await main().getByText("gemini-2.5-pro says yes to: Is water wet?").waitFor();
      await arrive(/^\/compare\/.+/);
      await row("Is water wet?, Compare").waitFor();
      const sent = asked("POST", "/api/chat").map((r) => JSON.parse(r.body));
      assert.deepEqual(sent.map((b) => [b.model, b.council]).sort(), [["claude-opus-5", "member"], ["gemini-2.5-pro", "member"]]);
    });
    it("Compare starts another comparison, and the first opens again from the sidebar", async () => {
      await place("Compare").click();
      await arrive("/compare-mode");
      await main().getByText("Multiple Models. One Verdict.").waitFor();
      await row("Is water wet?, Compare").click();
      await main().getByText("gemini-2.5-pro says yes to: Is water wet?").waitFor();
      await place("Library").click();
      await arrive("/library");
      await row("Is water wet?, Compare").click();
      await main().getByText("claude-opus-5 says yes to: Is water wet?").waitFor();
    });
    it("carries on while you are elsewhere", async () => {
      server.state.memberWords = 60;
      await question().fill("Second question");
      await p.keyboard.press("Enter");
      await main().getByText(/claude-opus-5 says yes to: Second/).waitFor();
      await place("Library").click();
      await arrive("/library");
      const leave = p.getByRole("button", { name: /leave/i });
      if (await leave.count()) await leave.first().click();
      await new Promise((r) => setTimeout(r, 2500));
      await row("Is water wet?, Compare").click();
      await main().getByText(/more59/).first().waitFor();
      server.state.memberWords = 0;
    });
    it("one model failing leaves the other's answer, and says so", async () => {
      server.state.failMember = "gemini-2.5-pro";
      await question().fill("Third question");
      await p.keyboard.press("Enter");
      await main().getByText("claude-opus-5 says yes to: Third question").waitFor();
      await main().getByText(/This model is busy/).waitFor();
      server.state.failMember = null;
    });
    it("a judge weighs the answers", async () => {
      await place("Compare").click();
      await pickModels("Claude Opus 5", "Gemini 2.5 Pro");
      await main().getByTitle("Choose the models for this comparison").click();
      await p.getByRole("button", { name: "Set Grok 4.6 as judge" }).click();
      await p.keyboard.press("Escape");
      await question().fill("Tea or coffee?");
      await p.keyboard.press("Enter");
      await main().getByText("Verdict on 2 answers by grok-4.6.").waitFor();
    });
    it("pictures: shows the price first, and draws only after Generate", async () => {
      await place("Compare").click();
      await main().getByTitle("Choose the models for this comparison").click();
      await p.getByRole("group", { name: "What to compare" }).getByRole("button", { name: "Image" }).click();
      await p.keyboard.press("Escape");
      await pickModels("Mock Paint", "Mock Draw");
      const before = asked("POST", "/api/chat").length;
      await question().fill("A blue bird");
      await p.keyboard.press("Enter");
      const generate = main().getByRole("button", { name: /^Generate/ });
      await generate.waitFor();
      assert.equal(asked("POST", "/api/chat").length, before);
      await generate.click();
      await until(async () => (await main().locator('img[src^="data:image/png"], img[src^="blob:"]').count()) >= 2, "two pictures");
    });
    it("History filters, renames and deletes comparisons", async () => {
      await p.keyboard.press("ControlOrMeta+4");
      await p.getByRole("tab", { name: "Compare" }).click();
      const line = p.getByRole("row", { name: /Is water wet/ });
      await line.waitFor();
      assert.equal(await p.locator(".kit-table tbody tr").count(), 3);
      await line.focus();
      await p.keyboard.press("F2");
      await p.getByRole("textbox", { name: "Chat name" }).fill("Wet water");
      await p.keyboard.press("Enter");
      await row("Wet water, Compare").click();
      await arrive(/^\/compare\/.+/);
      await main().getByText("claude-opus-5 says yes to: Third question").waitFor();
      await t.answer("Delete…", "Delete chat");
      await row("Wet water, Compare").click({ button: "right" });
      await until(async () => (await row("Wet water, Compare").count()) === 0, "it is gone");
      await arrive("/compare-mode");
    });
  });

  const head = () => p.locator(".wb-header");
  const details = () => p.getByTestId("page-details");
  const status = () => p.locator(".kit-status");
  const viewer = () => p.locator(".kit-viewer");

  describe("souls", () => {
    const cards = (name) => (name ? main().getByTestId("soul-card").filter({ hasText: name }) : main().getByTestId("soul-card"));
    it("lists, searches and filters", async () => {
      await place("Souls").click();
      await cards("Emma").waitFor();
      await p.keyboard.press("ControlOrMeta+f");
      await p.keyboard.type("spanish");
      await until(async () => (await cards("Emma").count()) === 0 && (await cards("Carlos").count()) === 1, "only Carlos is left");
      await p.getByTestId("souls-search").fill("");
      await main().getByRole("tab", { name: "Wellness" }).click();
      await until(async () => (await cards("Jade").count()) === 1 && (await cards("Carlos").count()) === 0, "Wellness only");
      await main().getByRole("tab", { name: "All" }).click();
      await cards("Carlos").waitFor();
    });
    it("selecting one shows its profile beside the list, and it starts a chat with that Soul", async () => {
      await cards("Carlos").click();
      await details().getByText("Personality").waitFor();
      assert.equal(await cards("Carlos").getAttribute("aria-selected"), "true");
      await details().getByTestId("soul-talk").click();
      await arrive("/soul/carlos-spanish-tutor");
      await head().getByTestId("header-soul").getByText("Carlos").waitFor();
      assert.equal(await place("Souls").getAttribute("aria-current"), "page");
      const box = main().getByRole("textbox").last();
      await box.fill("Hola");
      await p.keyboard.press("Enter");
      await main().getByText("Agent answer from the mock.").waitFor();
      const run = JSON.parse(asked("POST", "/api/agentic/v2/runs").at(-1).body);
      assert.equal(run.soul_id, "aaaaaaaa-0000-4000-8000-000000000002");
      await arrive(/^\/soul\/carlos-spanish-tutor\/.+/);
    });
    it("a chat with a Soul that isn't ready is refused, and an unknown one says so", async () => {
      await t.go("/soul/captain-nova");
      await main().getByText("Coming soon").first().waitFor();
      await t.go("/soul/Not%20A%20Soul");
      await main().getByTestId("screen-not-found").waitFor();
    });
    it("an earlier chat with a Soul opens from the sidebar and from Souls, still as that Soul", async () => {
      await row(/Grammar with Emma/).click();
      await arrive(/^\/agentic-chat\/3333/);
      await place("Souls").click();
      await main().getByRole("button", { name: "Continue with Emma" }).first().click();
      await arrive(/^\/soul\/emma-english-teacher\/3333/);
      await until(async () => (await row(/Grammar with Emma/).getAttribute("aria-selected")) === "true", "it is marked in the sidebar");
    });
    it("the list view sorts nothing but shows the same Souls, and the link to one names the website", async () => {
      await place("Souls").click();
      await head().getByRole("button", { name: "List" }).click();
      await cards("Emma").click();
      assert.equal(await main().getByRole("grid", { name: "Souls" }).count(), 1);
      await details().getByTestId("soul-copy-link").click();
      await p.getByTestId("notice").getByText("Link copied").waitFor();
      assert.match(await t.app.evaluate(({ clipboard }) => clipboard.readText()), /^https?:\/\/[^/]+\/soul\/emma-english-teacher$/);
      await head().getByRole("button", { name: "Grid" }).click();
    });
  });

  describe("library", () => {
    const items = () => main().getByTestId("library-item");
    const item = (name) => items().filter({ hasText: name });
    const count = (n, what) => until(async () => (await items().count()) === n, what ?? `${n} items`);
    it("lists, filters by kind and source, and searches", async () => {
      await place("Library").click();
      await count(5);
      await main().getByRole("tab", { name: "Images" }).click();
      await count(2, "two pictures");
      await main().getByTestId("filter-source").selectOption("upload");
      await count(1, "one upload");
      await main().getByTestId("filter-source").selectOption("");
      await main().getByRole("tab", { name: "All" }).click();
      await p.keyboard.press("ControlOrMeta+f");
      await p.keyboard.type("nothing like it");
      await main().getByRole("button", { name: "Clear filters" }).click();
      await count(5);
      await p.keyboard.press("ControlOrMeta+f");
      await p.keyboard.type("fox");
      await count(1, "the fox");
      assert.equal(await items().first().locator("img").evaluate((i) => i.decode().then(() => i.naturalWidth)), 640);
      await head().getByRole("searchbox").fill("");
      await count(5);
    });
    it("a selected item is described on the right; the divider and Ctrl+J change that panel", async () => {
      await item("A red fox").click();
      await details().getByText("512 × 512").waitFor();
      const width = () => details().evaluate((el) => el.clientWidth);
      const before = await width();
      await p.getByRole("separator", { name: "Resize details" }).focus();
      await p.keyboard.press("ArrowLeft");
      await until(async () => (await width()) === before + 16, "wider by one step");
      await p.keyboard.press("ControlOrMeta+j");
      await until(async () => (await details().count()) === 0, "it is closed");
      await p.keyboard.press("ControlOrMeta+j");
      await details().waitFor();
    });
    it("arrows move, Shift extends, and several are handled together", async () => {
      await item("A red fox").focus();
      await p.keyboard.press("Home");
      await p.keyboard.press("ArrowRight");
      await until(async () => (await item("Quarterly plan").getAttribute("aria-selected")) === "true", "the next one");
      await p.keyboard.press("Shift+ArrowRight");
      await status().getByText("2 of 5 items selected").waitFor();
      await details().getByRole("button", { name: "Download 2 items" }).waitFor();
      await p.keyboard.press("ControlOrMeta+a");
      await status().getByText("5 of 5 items selected").waitFor();
      await p.keyboard.press("Escape");
      await status().getByText("5 items", { exact: true }).waitFor();
    });
    it("the list view sorts by its headings", async () => {
      await head().getByRole("button", { name: "List" }).click();
      const names = () => items().evaluateAll((rows) => rows.map((r) => r.cells[0].innerText.trim()));
      await main().getByRole("button", { name: /^Name/ }).click();
      assert.deepEqual(await names(), ["A red fox", "Quarterly plan", "Theme tune", "Uploaded photo", "Waves at dusk"]);
      await main().getByRole("button", { name: /^Name/ }).click();
      assert.equal((await names())[0], "Waves at dusk");
      await main().getByRole("button", { name: /^Added/ }).click();
      await head().getByRole("button", { name: "Grid" }).click();
    });
    it("Space opens the viewer: zoom, fit, turn, next, and Space closes it", async () => {
      await item("A red fox").click();
      await p.keyboard.press(" ");
      await viewer().waitFor();
      const zoom = () => p.getByTestId("viewer-zoom").innerText();
      await until(async () => (await zoom()) !== "0%", "it is measured");
      const fit = await zoom();
      await p.keyboard.press("1");
      await until(async () => (await zoom()) === "100%", "zoom is right");
      await p.keyboard.press("+");
      await until(async () => (await zoom()) === "150%", "zoom is right");
      const image = p.getByTestId("viewer-image");
      const left = async () => (await image.boundingBox()).x;
      const start = await left();
      const stage = await p.getByTestId("viewer-stage").boundingBox();
      await p.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
      await p.mouse.down();
      await p.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2 + 60, { steps: 4 });
      await p.mouse.up();
      assert.ok((await viewer().count()) === 1 && (await left()) === start, "a drag moves the picture and closes nothing");
      await p.keyboard.press("0");
      await until(async () => (await zoom()) === fit, "zoom is right");
      await image.dblclick();
      await until(async () => (await zoom()) === "100%", "zoom is right");
      await p.mouse.wheel(0, -400);
      await until(async () => parseInt(await zoom(), 10) > 100, "the wheel zooms in");
      await p.keyboard.press("r");
      assert.match(await image.evaluate((el) => el.style.transform), /rotate\(90deg\)/);
      await p.keyboard.press("ArrowRight");
      await viewer().getByText("2 of 5").waitFor();
      await p.keyboard.press("ArrowLeft");
      await viewer().getByText("1 of 5").waitFor();
      await p.keyboard.press("f");
      await until(() => p.evaluate(() => Boolean(document.fullscreenElement)), "full screen");
      await p.keyboard.press("f");
      await until(() => p.evaluate(() => !document.fullscreenElement), "back in the window");
      await p.keyboard.press(" ");
      await until(async () => (await viewer().count()) === 0, "it closes");
      assert.equal(await item("A red fox").evaluate((el) => el === document.activeElement), true);
    });
    it("a picture is copied as a picture", async () => {
      await p.keyboard.press("ControlOrMeta+c");
      await p.getByTestId("notice").getByText("Picture copied.").waitFor();
      assert.equal(await p.evaluate(async () => (await createImageBitmap(await (await navigator.clipboard.read())[0].getType("image/png"))).width), 640);
    });
    it("a video plays with its own controls", async () => {
      await item("Waves at dusk").dblclick();
      const player = viewer().getByTestId("video-player");
      await player.locator(".kit-bar").waitFor();
      const video = (key) => player.locator("video").evaluate((v, k) => v[k], key);
      await until(async () => !(await video("paused")) && (await video("currentTime")) > 0, "it starts by itself");
      await p.keyboard.press("k");
      await until(() => video("paused"), "K pauses");
      await player.getByRole("slider", { name: "Position" }).fill("3");
      await until(async () => (await video("currentTime")) === 3, "it seeks");
      await p.keyboard.press("m");
      await until(() => video("muted"), "M mutes");
      await t.answer("1.5×");
      await player.getByRole("button", { name: "Speed" }).click();
      await until(async () => (await video("playbackRate")) === 1.5, "the speed changes");
      await p.keyboard.press("Escape");
      await until(async () => (await viewer().count()) === 0, "Escape closes it");
    });
    it("a picture goes into a new agentic chat without reloading the window", async () => {
      await p.evaluate(() => (window.sameWindow = true));
      await t.answer("Use in chat");
      await item("A red fox").click({ button: "right" });
      await arrive(/^\/agentic-chat/);
      await main().locator('img[src*="000000000101"]').first().waitFor();
      assert.equal(await p.evaluate(() => window.sameWindow), true);
    });
    it("delete asks first, in the system's own dialog, then removes it", async () => {
      await place("Library").click();
      await count(5);
      await item("Theme tune").click();
      await t.answer("Cancel", "Delete");
      await p.keyboard.press("Delete");
      await until(async () => (await t.asked()).at(-1).message === "Delete this item?", "it asks");
      assert.equal(server.state.assets.length, 5);
      await details().getByTestId("library-delete").click();
      await count(4, "four are left");
      assert.equal(server.state.assets.length, 4);
    });
  });

  describe("community feed", () => {
    const tiles = () => main().locator("article");
    const body = () => main().locator(".kit-body");
    it("loads more as you scroll, and stops at the end", async () => {
      await place("Community Feed").click();
      await tiles().first().waitFor();
      await until(async () => {
        await body().evaluate((el) => el.scrollTo(0, el.scrollHeight));
        return (await tiles().count()) === 30;
      }, "all three pages");
      await main().getByText("You’re all caught up.").waitFor();
      const pages = asked("GET", "/feeds/feeds-storages").length;
      await new Promise((r) => setTimeout(r, 500));
      assert.equal(asked("GET", "/feeds/feeds-storages").length, pages);
      await body().evaluate((el) => el.scrollTo(0, 0));
    });
    it("the top bar's buttons sit at its right end", async () => {
      const [bar, button] = await Promise.all([head().boundingBox(), head().getByRole("button", { name: "Toggle details" }).boundingBox()]);
      assert.ok(bar.x + bar.width - (button.x + button.width) < 20);
    });
    it("shows only videos when asked, and the size slider changes the columns", async () => {
      await main().getByRole("tab", { name: "Videos" }).click();
      await until(async () => (await tiles().count()) === 1, "the one video");
      await main().getByRole("tab", { name: "All" }).click();
      const columns = () => main().locator(".kit-columns > div").count();
      const before = await columns();
      await status().getByRole("slider", { name: "Tile size" }).fill("150");
      await until(async () => (await columns()) > before, "more columns");
      await status().getByRole("slider", { name: "Tile size" }).fill("250");
    });
    it("a double click opens it large, the arrows go on, and closing selects where you ended", async () => {
      await tiles().first().dblclick();
      await viewer().getByText("1 of 30").waitFor();
      await p.keyboard.press("ArrowRight");
      await p.keyboard.press("ArrowRight");
      await viewer().getByText("3 of 30").waitFor();
      await p.keyboard.press("Escape");
      await until(async () => (await viewer().count()) === 0, "it closes");
      assert.equal(await main().locator('article[data-key="502"]').getAttribute("aria-selected"), "true");
      await details().getByRole("button", { name: "Copy link" }).click();
      await p.getByTestId("notice").getByText("Link copied").waitFor();
      assert.match(await t.app.evaluate(({ clipboard }) => clipboard.readText()), /^https?:\/\/[^/]+\/images\/cdn\/2\.png$/);
    });
    it("a failure is said, and trying again works", async () => {
      server.state.failFeed = 9;
      await place("Library").click();
      await arrive("/library");
      await place("Community Feed").click();
      await main().getByText("Could not load feed").waitFor();
      server.state.failFeed = 0;
      await main().getByRole("button", { name: "Try again" }).click();
      await tiles().first().waitFor();
    });
  });

  it("downloads go to the Downloads folder, and the window says so", async () => {
    await t.app.evaluate(({ app, shell }) => {
      app.setPath("downloads", process.env.HEYOPEN_USER_DATA);
      shell.showItemInFolder = (file) => (globalThis.shown = file);
    });
    await place("Library").click();
    await main().getByTestId("library-item").first().click();
    await details().getByTestId("library-download").click();
    await p.getByTestId("notice").getByText(/^Saved “.+” to Downloads\./).waitFor();
    await p.getByTestId("notice").getByRole("button", { name: "Show" }).click();
    await until(async () => Boolean(await t.app.evaluate(() => globalThis.shown)), "the folder opens");
    await place("Community Feed").click();
    await main().locator("article").first().click();
    await main().locator("article").nth(3).click({ modifiers: ["ControlOrMeta"] });
    await details().getByRole("button", { name: "Download 2 items" }).click();
    await p.getByTestId("notice").getByText("Saved 2 files to Downloads.").waitFor();
  });
  it("scheduled: make, pause and delete a reminder", async () => {
    await t.go("/agentic-chat/scheduled");
    const rows = main().getByTestId("scheduled-row");
    const mum = rows.filter({ hasText: "Call mum" });
    await mum.click();
    await details().getByText("Every day at 6:00 pm").waitFor();
    await details().getByTestId("scheduled-pause").click();
    await details().getByRole("button", { name: "Resume" }).waitFor();
    assert.equal(server.state.tasks[0].status, "paused");
    await t.answer("Delete…", "Delete");
    await mum.click({ button: "right" });
    await main().getByTestId("scheduled-empty").waitFor();
    await p.getByTestId("scheduled-new").click();
    const editor = p.getByRole("dialog", { name: "New reminder or task" });
    await editor.waitFor();
    assert.equal(await editor.locator("#sched-title").evaluate((el) => el === document.activeElement), true);
    await p.keyboard.type("Water the plants");
    await editor.locator("#sched-repeat").selectOption("daily");
    await editor.getByTestId("editor-save").click();
    await rows.filter({ hasText: "Water the plants" }).waitFor();
    await rows.first().dblclick();
    await p.getByRole("dialog", { name: "Edit reminder" }).waitFor();
    await p.keyboard.press("Escape");
    await until(async () => (await p.getByRole("dialog").count()) === 0, "Escape closes the editor");
  });
  it("meeting notes lists earlier ones, and takes a dropped recording", async () => {
    await t.go("/agentic-chat/notes");
    await main().getByText("Monday standup").waitFor();
    await main().getByTestId("recording-start").waitFor();
    const drop = (name, type) => main().locator(".kit-drop").evaluate((el, [n, kind]) => {
      const data = new DataTransfer();
      data.items.add(new File([`ID3\u0004${"\u0000".repeat(2000)}`], n, { type: kind }));
      el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }));
    }, [name, type]);
    await drop("notes.txt", "text/plain");
    await main().getByTestId("notes-problem").waitFor();
    await drop("standup.mp3", "audio/mpeg");
    await main().getByTestId("notes-file-name").getByText("standup.mp3").waitFor();
    await main().getByRole("button", { name: "Remove this recording" }).click();
    await main().getByRole("row", { name: /Monday standup/ }).dblclick();
    await arrive(/^\/agentic-chat\/docs\//);
  });
  it("photo styles asks for a picture, then opens a chat with it", async () => {
    await p.evaluate(() => (window.sameWindow = true));
    await t.go("/agentic-chat/styles");
    await main().getByTestId("style-card").first().click();
    await p.getByTestId("photo-chooser-recent").first().click();
    await arrive(/^\/agentic-chat/);
    await until(async () => asked("POST", "/api/agentic/v2/runs").some((r) => /000000000101/.test(r.body)), "the picture is sent");
    assert.equal(await p.evaluate(() => window.sameWindow), true);
  });
  it("a chat's title, where it is kept, Share and its menu are in the top bar", async () => {
    await row(/Launch plan/).click();
    await arrive(/^\/agentic-chat\/.+/);
    await head().getByRole("heading", { name: /Launch plan/ }).waitFor();
    await head().getByTestId("chat-mode-fixed").waitFor();
    assert.equal(await main().getByTestId("share-link").count(), 0);
    await head().getByTestId("share-link").click();
    const panel = p.getByRole("dialog", { name: "Share and export" });
    await panel.getByTestId("share-create").click();
    await until(async () => /^https?:\/\//.test(await panel.getByRole("textbox", { name: "Share link" }).inputValue()), "a link to the website");
    await panel.getByTestId("export-pdf").waitFor();
    await p.keyboard.press("Escape");
    await until(async () => (await panel.count()) === 0, "Escape closes it");
    await t.answer("Rename…");
    await head().getByRole("button", { name: "Chat actions" }).click();
    await p.getByRole("dialog", { name: "Rename chat" }).getByRole("textbox").fill("Launch plan, final");
    await p.keyboard.press("Enter");
    await head().getByRole("heading", { name: "Launch plan, final" }).waitFor();
  });
  it("a chat in the sidebar shows its actions under the pointer, without opening it", async () => {
    await row(/Launch plan/).click();
    await arrive(/^\/agentic-chat\/.+/);
    const here = p.url();
    const other = row(/Competitor notes/);
    const actions = other.locator("button");
    await head().hover();
    assert.equal(await actions.isVisible(), false);
    await other.hover();
    assert.equal(await actions.getAttribute("aria-label"), "Chat actions");
    await actions.click();
    const menu = (await t.asked()).at(-1);
    for (const label of ["Open", "Rename…", "Pin", "Archive", "Delete…"]) assert.ok(menu.labels.includes(label), `${label} in ${menu.labels}`);
    assert.equal(p.url(), here, "the chat is not opened");
    await t.answer("Rename…");
    await actions.click();
    await p.getByRole("textbox", { name: "Chat name" }).fill("Competitor notes, new");
    await p.keyboard.press("Enter");
    await row(/Competitor notes, new/).waitFor();
    assert.equal(p.url(), here);
  });
  it("settings name tools as people know them, and speak of this computer", async () => {
    server.state.credits = [{ id: 1, credits: 300, reference_type: "subscription", opening_balance: 0, closing_balance: 300, created_at: new Date().toISOString() }];
    const sheet = p.getByRole("dialog", { name: "Settings" });
    await t.go("/settings/usage");
    await sheet.getByText("AI Tool · AI Image Generator").waitFor();
    await sheet.getByText('AI Tool · "a-tool-long-gone"').waitFor();
    await sheet.getByText("Agentic Chat · Image").waitFor();
    await t.go("/settings/credits");
    const type = sheet.getByRole("cell", { name: "subscription" });
    await type.waitFor();
    assert.equal(await type.evaluate((el) => getComputedStyle(el, "::first-letter").textTransform), "uppercase");
    await t.go("/settings/storage");
    await sheet.getByText("Your chat history is saved only on this computer.").waitFor();
    server.state.credits = [];
    await p.keyboard.press("Escape");
  });
  it("a chat gets one share link, however often the button is clicked", async () => {
    server.state.shares.length = 0;
    server.state.shareDelay = 1200;
    const share = head().getByTestId("share-link");
    const panel = p.getByRole("dialog", { name: "Share and export" });
    const made = () => asked("POST", "/share").filter((r) => r.path.includes("/agentic/threads/")).length;
    const before = made();
    const create = panel.getByTestId("share-create");
    const links = panel.getByRole("textbox", { name: "Share link" });
    await share.click();
    await until(() => create.isEnabled(), "it can be created");
    await create.evaluate((el) => { for (let i = 0; i < 5; i += 1) el.click(); });
    /* Closed and opened again while the link is still being made. */
    await p.keyboard.press("Escape");
    await share.click();
    await links.waitFor();
    assert.equal(made() - before, 1);
    assert.equal(await links.count(), 1);
    assert.equal(await create.count(), 0, "nothing more to create");
    await panel.getByRole("button", { name: "Copy link" }).waitFor();
    await p.keyboard.press("Escape");
    await share.click();
    await links.waitFor();
    assert.equal(await create.count(), 0, "nor after opening it again");
    /* Turned off, a new one can be made. */
    server.state.shareDelay = 0;
    await panel.getByTestId("share-revoke").click();
    await create.click();
    await links.waitFor();
    /* A link made elsewhere since the panel opened is shown, not doubled. */
    await panel.getByTestId("share-revoke").click();
    await create.waitFor();
    server.state.shares.push({ ...server.state.shares[0], share_id: "elsewhere", path: "/share/a/elsewhere", revoked_at: null });
    await create.click();
    await links.waitFor();
    assert.equal(made() - before, 2);
    await p.keyboard.press("Escape");
  });
  it("pictures and videos in a chat use the same viewer and player", async () => {
    server.state.chatFiles = ["/images/cdn/3.png", "/images/cdn/4.png", "/images/cdn/1.mp4"];
    await t.go("/chat");
    await main().getByRole("textbox").last().fill("Draw something");
    await p.keyboard.press("Enter");
    const player = main().getByTestId("video-player");
    await player.locator(".kit-bar").waitFor();
    const shape = await player.boundingBox();
    assert.ok(shape.width > 300 && Math.abs(shape.width / shape.height - 16 / 9) < 0.05, `the video's own shape, not ${shape.width}x${shape.height}`);
    await player.getByRole("button", { name: "Play" }).click();
    await until(() => player.locator("video").evaluate((v) => v.currentTime > 0), "it plays in the chat");
    await player.getByRole("button", { name: "Pause" }).click();
    await main().locator('img[src*="/cdn/3.png"]').first().click();
    await viewer().getByText("1 of 2").waitFor();
    await viewer().getByRole("button", { name: "Next" }).click();
    await viewer().getByText("2 of 2").waitFor();
    assert.equal(await viewer().getByRole("button", { name: "Copy image" }).count(), 1);
    await p.keyboard.press("Escape");
    await until(async () => (await viewer().count()) === 0, "it closes");
    server.state.chatFiles = [];
  });
  it("every page fits the smallest window without scrolling sideways", async () => {
    const size = (w, h) => t.app.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows()[0].setSize(a, b), [w, h]);
    await size(640, 480);
    for (const path of ["/library", "/feed", "/soul", "/agentic-chat/scheduled", "/agentic-chat/notes", "/agentic-chat/styles", "/history", "/ai-tools"]) {
      await t.go(path);
      await arrive(path);
      await until(async () => (await main().locator(".kit-body").count()) === 1 && (await head().getByRole("heading").isVisible()), `${path} is drawn with its title`);
      const wide = await p.evaluate(() => [document.documentElement, document.querySelector(".kit-page"), document.querySelector(".kit-body"), document.querySelector(".wb-header")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className || "page"));
      assert.deepEqual(wide, [], path);
    }
    /* There is room for the sidebar or the details, never both; the button brings the details and takes them away. */
    await t.go("/library");
    await arrive("/library");
    const shown = async () => [await p.locator('[data-pane="sidebar"]').count(), await details().count()];
    const [, before] = await shown();
    for (const open of [!before, Boolean(before)]) {
      await head().getByRole("button", { name: "Toggle details" }).click();
      await until(async () => (await details().count()) === Number(open), open ? "details" : "no details");
      const [sidebar, panel] = await shown();
      assert.ok(sidebar + panel <= 1);
    }
    await size(1400, 880);
  });
  it("invite shows a link to the website", async () => {
    await p.getByRole("button", { name: /^Account:/ }).click();
    await p.getByRole("menuitem", { name: /Invite/ }).click();
    await until(async () => (await p.locator("body").innerText()).includes("TEST42") || (await p.locator('input[value*="TEST42"]').count()) > 0, "the invite link");
    const text = (await p.locator("body").innerText()) + (await p.locator("input").evaluateAll((all) => all.map((i) => i.value).join(" ")));
    assert.ok(!text.includes("heyopen-app:"));
    await p.keyboard.press("Escape");
  });
  it("nothing went wrong along the way", () => assert.deepEqual(t.errors.filter((e) => !/status (of|code) (404|500)/.test(e)), []));
});

describe("without a paid plan, and signed out", () => {
  let t;
  let p;
  before(async () => {
    t = await start("FREE");
    p = t.page;
  });
  after(async () => {
    await t.app.close();
    await t.server.close();
  });
  const main = () => p.locator('[data-pane="main"]');
  it("signed out: Souls and the feed are open, the Library asks for a sign-in", async () => {
    await t.go("/soul");
    await main().getByTestId("souls-catalog").getByText("Emma").first().waitFor();
    await t.go("/feed");
    await main().locator('img[src*="/cdn/"]').first().waitFor();
    await t.go("/library");
    await main().getByText("Sign in to continue").waitFor();
  });
  it("Free: Compare says what it needs and opens the plans", async () => {
    await signIn(t, "free");
    await t.go("/compare-mode");
    await main().getByText(/included with the Pro plan/).first().waitFor();
    await main().getByRole("link", { name: "View plans" }).click();
    await p.getByRole("dialog", { name: "Plans" }).waitFor();
  });
});
