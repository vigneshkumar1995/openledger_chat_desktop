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
    it("New starts another comparison, and the first opens again from the sidebar", async () => {
      await p.keyboard.press("ControlOrMeta+n");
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
      assert.equal(await p.locator(".wb-table tbody tr").count(), 3);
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

  describe("souls", () => {
    it("lists, searches and filters", async () => {
      await place("Souls").click();
      const tiles = main().getByTestId("souls-catalog");
      await tiles.getByText("Emma").first().waitFor();
      await p.keyboard.press("ControlOrMeta+f");
      await p.keyboard.type("spanish");
      await until(async () => (await tiles.getByText("Emma").count()) === 0 && (await tiles.getByText("Carlos").count()) > 0, "only Carlos is left");
      await p.getByTestId("souls-search").fill("");
      await main().getByTestId("souls-categories").getByRole("button", { name: "Wellness" }).click();
      await until(async () => (await tiles.getByText("Jade").count()) > 0 && (await tiles.getByText("Carlos").count()) === 0, "Wellness only");
      await main().getByTestId("souls-categories").getByRole("button", { name: "All" }).click();
    });
    it("a profile starts a chat with that Soul", async () => {
      await main().getByTestId("souls-catalog").getByText("Carlos").first().click();
      await p.getByRole("dialog").getByText("Personality").waitFor();
      await p.getByTestId("soul-talk").click();
      await arrive("/soul/carlos-spanish-tutor");
      await main().getByTestId("header-soul").getByText("Carlos").waitFor();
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
    it("the link to a Soul names the website", async () => {
      await place("Souls").click();
      await main().getByRole("button", { name: "Copy link" }).first().click();
      await main().getByRole("button", { name: "Link copied" }).waitFor();
      assert.match(await t.app.evaluate(({ clipboard }) => clipboard.readText()), /^https?:\/\/[^/]+\/soul\/emma-english-teacher$/);
    });
  });

  describe("library", () => {
    const items = () => main().getByTestId("library-item");
    it("lists, filters by kind and source, and searches", async () => {
      await place("Library").click();
      await until(async () => (await items().count()) === 5, "all five items");
      await main().getByRole("tab", { name: "Images" }).click();
      await until(async () => (await items().count()) === 2, "two pictures");
      await main().getByTestId("filter-source").selectOption("upload");
      await until(async () => (await items().count()) === 1, "one upload");
      await main().getByTestId("filter-source").selectOption("");
      await main().getByRole("tab", { name: "All" }).click();
      await p.keyboard.press("ControlOrMeta+f");
      await p.keyboard.type("fox");
      await until(async () => (await items().count()) === 1, "the fox");
      assert.equal(await items().first().locator("img").evaluate((i) => i.decode().then(() => i.naturalWidth)), 1);
    });
    it("a picture opens, and goes into a new agentic chat without reloading the window", async () => {
      await p.evaluate(() => (window.sameWindow = true));
      await items().first().getByRole("button", { name: /^Open/ }).click();
      await p.getByTestId("library-viewer").waitFor();
      await p.getByTestId("library-viewer").getByRole("button", { name: "Use in chat" }).click();
      await arrive(/^\/agentic-chat/);
      await main().locator('img[src*="000000000101"]').first().waitFor();
      assert.equal(await p.evaluate(() => window.sameWindow), true);
    });
    it("delete asks first, then removes it", async () => {
      await place("Library").click();
      await until(async () => (await items().count()) === 5, "all five items");
      const tune = items().filter({ hasText: "Theme tune" });
      await tune.hover();
      await tune.getByTestId("library-card-delete").click();
      await p.getByText("Delete this item?").waitFor();
      assert.equal(server.state.assets.length, 5);
      await p.getByRole("button", { name: "Delete", exact: true }).last().click();
      await until(async () => (await items().count()) === 4, "four are left");
      assert.equal(server.state.assets.length, 4);
    });
  });

  describe("community feed", () => {
    const cards = () => main().locator('[data-testid="feed-screen"] img[src*="/cdn/"]');
    it("loads more as you scroll, and stops at the end", async () => {
      await place("Community Feed").click();
      await cards().first().waitFor();
      const scroller = main().getByTestId("feed-screen").locator("xpath=..");
      await until(async () => {
        await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
        return asked("GET", "/feeds/feeds-storages").length >= 3 && (await cards().count()) >= 27;
      }, "three pages");
      const pages = asked("GET", "/feeds/feeds-storages").length;
      await new Promise((r) => setTimeout(r, 500));
      assert.equal(asked("GET", "/feeds/feeds-storages").length, pages);
    });
    it("a picture opens large and Escape closes it", async () => {
      await main().getByTestId("feed-screen").locator("xpath=..").evaluate((el) => el.scrollTo(0, 0));
      await cards().first().click();
      const large = p.locator('[role="dialog"]').last();
      await large.waitFor();
      await p.keyboard.press("Escape");
      await until(async () => (await p.locator('[role="dialog"]').count()) === 0, "it closes");
    });
    it("a failure is said, and coming back tries again", async () => {
      server.state.failFeed = 9;
      await place("Library").click();
      await arrive("/library");
      await place("Community Feed").click();
      await main().getByText("Could not load feed").waitFor();
      server.state.failFeed = 0;
      await place("Library").click();
      await place("Community Feed").click();
      await cards().first().waitFor();
    });
  });

  it("a picture downloads from the Library and from the feed", async () => {
    await t.app.evaluate(({ BrowserWindow }) => {
      globalThis.saved = [];
      BrowserWindow.getAllWindows()[0].webContents.session.on("will-download", (_e, item) => {
        item.setSavePath(`${process.env.HEYOPEN_USER_DATA}/dl-${globalThis.saved.length}`);
        item.once("done", (_x, state) => globalThis.saved.push([state, item.getReceivedBytes()]));
      });
    });
    const saved = (n) => until(async () => (await t.app.evaluate(() => globalThis.saved)).length === n, `download ${n}`);
    await place("Library").click();
    const card = main().getByTestId("library-item").first();
    await card.hover();
    await card.getByTestId("library-card-download").click();
    await saved(1);
    await place("Community Feed").click();
    const picture = main().getByTestId("feed-screen").locator("article").first();
    await picture.hover();
    await picture.getByRole("button", { name: "Download" }).click();
    await saved(2);
    for (const [state, bytes] of await t.app.evaluate(() => globalThis.saved)) assert.ok(state === "completed" && bytes > 0, state);
  });
  it("scheduled: make, pause and delete a reminder", async () => {
    await t.go("/agentic-chat/scheduled");
    const rows = main().getByTestId("scheduled-row");
    await rows.filter({ hasText: "Call mum" }).waitFor();
    await main().getByTestId("scheduled-pause").or(rows.getByRole("button", { name: "Pause" })).first().click();
    await rows.getByRole("button", { name: "Resume" }).waitFor();
    assert.equal(server.state.tasks[0].status, "paused");
    await rows.getByTestId("scheduled-delete").click();
    await p.getByTestId("scheduled-confirm-delete").click();
    await main().getByTestId("scheduled-empty").waitFor();
    await main().getByTestId("scheduled-new").click();
    await p.getByRole("dialog").waitFor();
    await p.keyboard.press("Escape");
  });
  it("meeting notes lists earlier ones; photo styles asks for a picture, then opens a chat with it", async () => {
    await t.go("/agentic-chat/notes");
    await main().getByText("Monday standup").waitFor();
    await p.evaluate(() => (window.sameWindow = true));
    await t.go("/agentic-chat/styles");
    await main().getByTestId("style-card").first().click();
    await p.getByTestId("photo-chooser-recent").first().click();
    await arrive(/^\/agentic-chat/);
    await until(async () => asked("POST", "/api/agentic/v2/runs").some((r) => /000000000101/.test(r.body)), "the picture is sent");
    assert.equal(await p.evaluate(() => window.sameWindow), true);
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
