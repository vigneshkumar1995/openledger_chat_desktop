/** The real app, end to end, against tests/mock-backend.mjs. Run: npm run test:e2e */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { CODE, startMockBackend } from "../mock-backend.mjs";
import { launch } from "./harness.mjs";

const text = (page, value, options) => page.getByText(value, options).first().waitFor({ timeout: 15_000 });
const until = async (check, what, ms = 10_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`Timed out: ${what}`);
};
const composer = (page) => page.locator("textarea:visible, [contenteditable=true]:visible").first();

describe("guest", () => {
  let t;
  before(async () => {
    t = await launch();
  });
  after(async () => {
    await t.app.close();
    await t.server.close();
  });

  it("the window is isolated from Node and from the session", async () => {
    const env = await t.page.evaluate(() => ({ require: typeof window.require, process: typeof window.process, bridge: Object.keys(window.heyopen).sort(), cookie: document.cookie, origin: location.origin }));
    assert.equal(env.require, "undefined");
    assert.equal(env.process, "undefined");
    assert.equal(env.cookie, "");
    assert.ok(!env.bridge.includes("ipcRenderer"));
    const prefs = await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
    assert.deepEqual([prefs.sandbox, prefs.contextIsolation, prefs.nodeIntegration], [true, true, false]);
  });
  it("inline script is blocked", async () => {
    const ran = await t.page.evaluate(() => {
      const s = document.createElement("script");
      s.textContent = "window.__ran = true";
      document.head.append(s);
      return Boolean(window.__ran);
    });
    assert.equal(ran, false);
  });

  const screens = { "/chat": /^Good (morning|afternoon|evening)$/, "/agentic-chat": /^Good (morning|afternoon|evening)$/, "/ai-tools": "AI Writer", "/ai-tools/ai-humanizer": "AI Humanizer", "/history": "Last active", "/login": "Sign in to your", "/signup": "Create your" };
  for (const [path, words] of Object.entries(screens)) {
    it(`${path} opens without crashing`, async () => {
      await t.go(path);
      await until(async () => (await t.page.evaluate(() => location.pathname)) === path, `address ${path}`);
      await t.page.waitForTimeout(700);
      if (words) await text(t.page.locator("main, body"), words);
      assert.equal(await t.page.getByTestId("screen-error").count(), 0);
      assert.equal(await t.page.getByTestId("screen-not-found").count(), 0);
    });
  }
  const settings = { appearance: "Match system", memory: "Memory", storage: "Storage", usage: "Usage", desktop: "Open at login" };
  for (const [id, words] of Object.entries(settings)) {
    it(`settings: ${id} opens over the screen`, async () => {
      await t.go("/history");
      await t.go(`/settings/${id}`);
      await text(t.page.getByTestId(`settings-${id}`), words);
      assert.equal(await t.page.evaluate(() => location.pathname), "/history");
      await t.page.getByRole("button", { name: "Close settings" }).click();
    });
  }
  it("plans open over the screen", async () => {
    await t.go("/subscription");
    await text(t.page.getByRole("dialog", { name: "Plans" }), "Simple pricing");
    assert.equal(await t.page.evaluate(() => location.pathname), "/history");
    await t.page.keyboard.press("Escape");
    await until(async () => (await t.page.getByTestId("plans").count()) === 0, "plans close");
  });
  it("a guest asked for an account section gets one they can use", async () => {
    await t.go("/settings/billing");
    await t.page.getByTestId("settings-usage").waitFor();
    await t.page.keyboard.press("Escape");
  });
  describe("without an account", () => {
    const button = () => t.page.getByRole("button", { name: "Settings and help" });
    const menu = () => t.page.getByRole("menu", { name: "Settings and help" });
    const dark = () => t.page.evaluate(() => document.documentElement.classList.contains("dark"));
    it("the menu at the foot of the sidebar has everything that needs no sign-in, and nothing that does", async () => {
      await t.go("/chat");
      await button().click();
      assert.deepEqual(await menu().getByRole("menuitem").evaluateAll((all) => all.map((el) => el.querySelector("span").innerText)), ["Settings", "Language", "Memory", "Storage", "Keyboard shortcuts", "Help center", "Plans"]);
    });
    it("the theme changes from the menu, by mouse and by keyboard, and is remembered", async () => {
      await menu().getByRole("menuitemradio", { name: "Light" }).click();
      assert.equal(await dark(), false);
      assert.equal(await menu().count(), 1, "the menu stays, to show the result");
      await t.page.keyboard.press("ArrowRight");
      assert.equal(await dark(), true);
      assert.equal(await menu().getByRole("menuitemradio", { name: "Dark" }).getAttribute("aria-checked"), "true");
      await until(async () => (await t.app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)) === "dark", "the window follows");
      await t.page.keyboard.press("ArrowDown");
      assert.match(await t.page.evaluate(() => document.activeElement.innerText), /Language/);
      await t.page.keyboard.press("Escape");
      assert.equal(await menu().count(), 0);
      assert.equal(await button().evaluate((el) => el === document.activeElement), true);
    });
    it("each entry opens what it says", async () => {
      const pick = async (name) => {
        await button().click();
        await menu().getByRole("menuitem", { name }).click();
      };
      await pick("Settings");
      await t.page.getByTestId("settings-appearance").getByText("Match system").waitFor();
      await t.page.keyboard.press("Escape");
      for (const [name, id] of [["Memory", "memory"], ["Storage", "storage"]]) {
        await pick(name);
        await t.page.getByTestId(`settings-${id}`).waitFor();
        await t.page.keyboard.press("Escape");
      }
      await pick("Keyboard shortcuts");
      await t.page.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor();
      await t.page.keyboard.press("Escape");
      await pick("Plans");
      await t.page.getByRole("dialog", { name: "Plans" }).waitFor();
      await t.page.keyboard.press("Escape");
      await pick("Help center");
      await until(async () => (await t.opened()).some((u) => u.endsWith("/help")), "help in the browser");
    });
    it("Sign in is in the top bar and beside the menu", async () => {
      await t.page.locator(".wb-header").getByRole("button", { name: "Sign in" }).click();
      await until(async () => (await t.page.evaluate(() => location.pathname)) === "/login", "the sign-in screen");
      await t.go("/chat");
      await t.page.getByRole("button", { name: "Sign in / Sign up" }).click();
      await until(async () => (await t.page.evaluate(() => location.pathname)) === "/login", "the sign-in screen again");
      await t.go("/history");
    });
  });
  it("an unknown address says so", async () => {
    await t.go("/nowhere");
    await t.page.getByTestId("screen-not-found").waitFor();
  });
  it("a website page opens in the browser", async () => {
    await t.go("/terms");
    await until(async () => (await t.opened()).some((u) => u.endsWith("/terms")), "terms in the browser");
    const before = await t.page.evaluate(() => location.pathname);
    await t.go("/agents");
    await until(async () => (await t.opened()).some((u) => u.endsWith("/agents")), "a feature outside the app in the browser");
    assert.equal(await t.page.evaluate(() => location.pathname), before);
  });
  it("nothing in the UI logged a crash", () => {
    assert.deepEqual(t.errors.filter((e) => /TypeError|ReferenceError|Minified React|screen crashed/.test(e)), []);
  });
});

describe("signed in", () => {
  let t;
  let server;
  before(async () => {
    server = await startMockBackend();
    t = await launch({ backend: server });
  });
  after(async () => {
    await t.app.close();
    await server.close();
  });

  it("a wrong code is refused, the right one signs in", async () => {
    await t.go("/login?from=/chat");
    await t.page.locator("#login-email").fill("test@example.com");
    await t.page.getByTestId("login-email-continue").click();
    await text(t.page, "Enter your code");
    const enter = async (code) => {
      await t.page.locator("input:visible").first().click();
      await t.page.keyboard.type(code);
    };
    await enter("000000");
    await text(t.page, "That code isn’t right");
    await enter(CODE);
    await until(async () => (await t.page.evaluate(() => location.pathname)) === "/chat", "return to the chat");
    await t.page.getByRole("button", { name: "Enable this later" }).click(); // the first-sign-in question
    await t.page.getByRole("button", { name: "Account: test@example.com" }).waitFor();
  });
  it("the token never reaches the window", async () => {
    const found = await t.page.evaluate(async () => {
      const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
      const session = await (await fetch("/api/auth/session")).text();
      return /eyJ[\w-]+\.[\w-]+\./.test(stored + session + document.cookie);
    });
    assert.equal(found, false);
    const cookies = await t.app.evaluate(async ({ session }) => (await session.fromPartition("persist:heyopen").cookies.get({ name: "ethos_session" })).map((c) => c.httpOnly));
    assert.deepEqual(cookies, [true]);
  });

  it("Quick Chat streams an answer and keeps it", async () => {
    await t.go("/chat");
    await composer(t.page).fill("Hello from the test");
    await t.page.keyboard.press("Enter");
    await text(t.page, /word1 word2 .*word12/);
    await until(async () => /^\/chat\/.+/.test(await t.page.evaluate(() => location.pathname)), "the chat gets its address");
    await t.page.reload();
    await text(t.page, /word1 word2 .*word12/);
  });
  it("Stop ends the request at the backend", async () => {
    server.state.chatWords = 400;
    server.state.chatDelay = 40;
    await t.go("/ai-tools");
    await t.go("/quick-chat");
    await composer(t.page).fill("Tell me a long story");
    await t.page.keyboard.press("Enter");
    await text(t.page, /word3/);
    await t.page.keyboard.press("ControlOrMeta+.");
    await until(() => server.state.aborted > 0, "the backend sees the stop");
    server.state.chatWords = 12;
    server.state.chatDelay = 15;
  });
  it("Agentic Chat runs an agent and shows its answer", async () => {
    await t.go("/agentic-chat");
    await composer(t.page).fill("Do some research");
    await t.page.keyboard.press("Enter");
    await text(t.page, "Agent answer from the mock.");
  });
  it("offline says so, and recovers", async () => {
    server.state.offline = true;
    assert.equal(await t.page.evaluate(async () => (await fetch("/api/models")).status), 502);
    server.state.offline = false;
    assert.equal(await t.page.evaluate(async () => (await fetch("/api/models")).status), 200);
  });
  it("checkout opens in the browser and the window stays put", async () => {
    await t.go("/subscription");
    await text(t.page, "Simple pricing");
    await t.page.evaluate(() => window.location.assign("https://checkout.stripe.com/c/pay/cs_test_mock"));
    await until(async () => (await t.opened()).some((u) => u.startsWith("https://checkout.stripe.com/")), "checkout in the browser");
    await t.page.evaluate(() => history.replaceState(null, "", location.href)); // the test tool still waits for the page load the app refused
    await t.page.getByRole("dialog", { name: "Plans" }).waitFor();
  });
  it("paying opens above the plans, and Esc there never closes the plans behind it", async () => {
    const plans = t.page.getByTestId("plans");
    await plans.locator('[data-plan-card="pro"] .sp-act button').click();
    const pay = t.page.locator('[role="dialog"][aria-modal="true"]').last();
    await until(async () => (await t.page.locator('[aria-modal="true"]').count()) === 2, "the checkout opens");
    const onTop = await pay.evaluate((el) => {
      const b = (el.firstElementChild ?? el).getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
    });
    assert.equal(onTop, true);
    await t.page.keyboard.press("Escape");
    await plans.waitFor();
    await pay.locator("button").first().click(); // its own close button
    await until(async () => (await t.page.locator('[aria-modal="true"]').count()) === 1, "only the checkout closes");
    await plans.waitFor();
  });
  it("coming back from checkout reloads the plan", async () => {
    server.state.plan = "PRO";
    const asked = () => server.seen.filter((r) => r.path.endsWith("/subscriptions/me")).length;
    const before = asked();
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send("app:command", { name: "checkout-returned", status: "success" }));
    await until(() => asked() > before, "a fresh plan");
    await until(async () => (await t.page.getByTestId("account-plan").innerText()) === "Pro", "Pro beside the name");
  });
  it("a plain link to plans keeps the window as it is", async () => {
    await t.page.keyboard.press("Escape");
    await t.page.evaluate(() => {
      window.__same = true;
      const a = Object.assign(document.createElement("a"), { href: "/subscription" });
      document.body.append(a);
      a.click();
      a.remove();
    });
    await t.page.getByTestId("plans").waitFor();
    assert.equal(await t.page.evaluate(() => window.__same), true);
    await t.page.keyboard.press("Escape");
  });
  it("small and large windows keep the composer on screen", async () => {
    await t.go("/quick-chat");
    for (const [width, height] of [[640, 480], [900, 700], [1400, 860]]) {
      await t.app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setSize(...s), [width, height]);
      await t.page.waitForTimeout(500);
      const box = await composer(t.page).boundingBox();
      const view = await t.page.evaluate(() => [innerWidth, innerHeight, document.documentElement.scrollWidth]);
      assert.ok(box && box.x >= 0 && box.x + box.width <= view[0] && box.y + box.height <= view[1], `composer at ${width}x${height}`);
      assert.ok(view[2] <= view[0], `no sideways scroll at ${width}x${height}`);
    }
  });
  it("every backend call looked like a native client", () => {
    const api = server.seen.filter((r) => r.path.startsWith("/api/"));
    assert.ok(api.length > 20);
    assert.deepEqual(api.filter((r) => r.headers.origin || r.headers["sec-fetch-site"] === "cross-site").map((r) => r.path), []);
    assert.deepEqual(server.seen.filter((r) => /^\/(studio|base)\//.test(r.path) && /ethos_session/.test(r.headers.cookie || "")).map((r) => r.path), []);
  });

  it("the session, chats and settings survive a restart", async () => {
    await t.go("/settings/desktop");
    await t.page.getByRole("switch", { name: "Notifications" }).click();
    await t.app.close();
    t = await launch({ backend: server, profile: t.profile });
    await t.page.getByRole("button", { name: "Account: test@example.com" }).waitFor();
    await text(t.page.getByTestId("chat-list"), "Hello from the test");
    await t.go("/settings/desktop");
    await until(async () => (await t.page.getByRole("switch", { name: "Notifications" }).getAttribute("aria-checked")) === "false", "the saved switch");
  });
  it("quitting while an answer is being written asks first, and does what you say", async () => {
    const own = await launch();
    own.server.state.chatWords = 2000;
    await own.page.locator('[data-pane="main"]').locator("textarea:visible, [contenteditable=true]:visible").last().fill("A long one");
    await own.page.keyboard.press("Enter");
    await own.page.getByText(/word5 /).waitFor();
    await own.answer("Stay");
    await own.app.evaluate(({ app }) => app.quit());
    await until(async () => (await own.asked()).some((a) => a.message === "An answer is still being written"), "the question");
    await until(async () => /word60 /.test(await own.page.locator('[data-pane="main"]').innerText()), "the answer goes on");
    const closed = own.app.waitForEvent("close");
    await own.answer("Leave");
    await own.app.evaluate(({ app }) => app.quit()).catch(() => {});
    await closed;
    await own.server.close();
  });
  it("signing out clears the session here and at the backend", async () => {
    await t.page.getByRole("button", { name: "Close settings" }).click();
    await t.page.getByRole("button", { name: "Account: test@example.com" }).click();
    await t.page.getByRole("menuitem", { name: "Log Out" }).click();
    await t.page.getByRole("button", { name: "Sign in / Sign up" }).waitFor();
    const left = await t.app.evaluate(async ({ session }) => (await session.fromPartition("persist:heyopen").cookies.get({})).map((c) => c.name).filter((n) => n.startsWith("ethos_")));
    assert.deepEqual(left, []);
    assert.ok(server.seen.some((r) => r.method === "DELETE" && r.path === "/api/auth/session"));
  });
});
