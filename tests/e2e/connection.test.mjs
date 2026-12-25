/** Losing the connection and getting it back, in every part of the app. The backend is cut off for real: open answers break, new requests fail. */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { CODE, startMockBackend } from "../mock-backend.mjs";
import { launch } from "./harness.mjs";

const until = async (check, what, ms = 15_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  assert.fail(`Timed out: ${what}`);
};

describe("no connection, and back again", () => {
  let server;
  let t;
  let p;
  const main = () => p.locator('[data-pane="main"]');
  const status = () => p.getByTestId("connection").last();
  const says = (state) => until(async () => (await status().getAttribute("data-state")) === state, `the bar says ${state}`);
  const lost = async () => {
    server.cut();
    await p.evaluate(() => window.heyopen.connection.check());
    await says("reconnecting");
  };
  const back = async () => {
    server.restore();
    await until(async () => ["back", "online"].includes(await status().getAttribute("data-state")), "the connection is back by itself");
  };
  const box = () => main().getByRole("textbox").last();
  const send = async (text) => {
    await box().fill(text);
    await p.keyboard.press("Enter");
  };
  const posts = (path) => server.seen.filter((r) => r.method === "POST" && r.path === path).length;
  const boot = async (profile) => {
    t = await launch({ backend: server, profile });
    p = t.page;
    p.setDefaultTimeout(10_000);
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 880));
  };

  before(async () => {
    server = await startMockBackend();
    Object.assign(server.state, { plan: "PRO", features: true });
    await boot();
    await t.go("/login?from=/chat");
    await p.locator("#login-email").fill("a@example.com");
    await p.getByTestId("login-email-continue").click();
    await p.getByText("Enter your code").waitFor();
    await p.locator("input:visible").first().click();
    await p.keyboard.type(CODE);
    await p.getByRole("button", { name: "Enable this later" }).click();
    await p.getByTestId("chat-list").getByRole("treeitem").first().waitFor();
  });
  after(async () => {
    await t.app.close();
    await server.close();
  });

  it("says nothing while all is well, and one failed request is not a lost connection", async () => {
    assert.equal(await status().innerText(), "");
    server.state.offline = true;
    const failed = p.evaluate(async () => (await fetch("/api/models")).status);
    server.state.offline = false;
    await failed;
    await p.evaluate(() => window.heyopen.connection.check());
    assert.equal(await status().getAttribute("data-state"), "online");
  });
  it("tells no network from no answer, and Try now asks at once", async () => {
    await t.app.evaluate(({ net }) => {
      globalThis.realOnline = net.isOnline;
      net.isOnline = () => false;
    });
    await p.evaluate(() => window.dispatchEvent(new Event("offline")));
    await says("offline");
    await status().getByText("Offline").waitFor();
    await t.app.evaluate(({ net }) => void (net.isOnline = globalThis.realOnline));
    await status().getByRole("button", { name: "Try now" }).click();
    await status().getByText("Back online").waitFor();
    await says("online");
    assert.equal(await status().innerText(), "");
  });

  it("Quick Chat: a broken answer keeps its words and offers Retry; nothing is sent again by itself", async () => {
    Object.assign(server.state, { chatWords: 200, chatDelay: 30 });
    await t.go("/chat");
    await send("Tell me about tea");
    await main().getByText(/word5 /).waitFor();
    const sent = posts("/api/chat");
    server.cut();
    await main().getByText("The connection dropped before the answer finished.").waitFor();
    await says("reconnecting");
    assert.ok(await main().getByText(/word5 /).count(), "what had arrived stays");
    Object.assign(server.state, { chatWords: 12, chatDelay: 10 });
    await back();
    await new Promise((r) => setTimeout(r, 1000));
    assert.equal(posts("/api/chat"), sent, "no question is asked twice without the reader");
    await main().getByTestId("connection-retry").click();
    await main().getByText(/word12/).waitFor();
    assert.equal(await main().getByTestId("connection-retry").count(), 0);
    assert.equal(await main().getByText("Tell me about tea").count(), 1);
  });
  it("Quick Chat: a question asked without a connection fails at once and can be retried", async () => {
    await lost();
    await send("Second question");
    await main().getByText("Could not reach HeyOpen. Check your connection and try again.").waitFor();
    await back();
    await main().getByTestId("connection-retry").click();
    await until(async () => (await main().getByText(/word12/).count()) === 2, "it is answered");
  });
  it("Agentic Chat: a run broken off is picked up where it was, once", async () => {
    server.state.runDelay = 700;
    await t.go("/agentic-chat");
    await send("Plan a trip");
    await main().getByText(/Agent answer/).waitFor();
    const runs = posts("/api/agentic/v2/runs");
    server.cut();
    await says("reconnecting");
    await new Promise((r) => setTimeout(r, 1500));
    await back();
    await main().getByText("Agent answer from the mock.", { exact: true }).waitFor({ timeout: 20_000 });
    assert.equal(posts("/api/agentic/v2/runs"), runs, "the run is read again, not started again");
    server.state.runDelay = 30;
  });
  it("Agentic Chat: the question stays in the box when it can't be sent", async () => {
    await t.go("/library");
    await t.go("/agentic-chat");
    await box().waitFor();
    await lost();
    await send("Plan a second trip");
    await main().getByText("You seem to be offline.").waitFor();
    assert.match(await box().evaluate((el) => el.value ?? el.innerText), /Plan a second trip/);
    await back();
    await box().press("Enter");
    await main().getByText("Agent answer from the mock.", { exact: true }).waitFor();
  });
  it("Agentic Chat: a saved chat opened without a connection is read when there is one", async () => {
    await t.go("/library");
    await lost();
    await t.go("/agentic-chat/th-launch");
    await main().getByText("Could not load this conversation.").waitFor();
    await back();
    await until(async () => (await main().getByText("Could not load this conversation.").count()) === 0, "it is loaded");
  });
  it("Compare: failed models say why and can be asked again one by one", async () => {
    await t.go("/compare-mode");
    await main().getByTitle("Choose the models for this comparison").click();
    for (const label of ["Claude Opus 5", "Gemini 2.5 Pro"]) await p.getByRole("switch", { name: `Add ${label} to Compare` }).click();
    await p.keyboard.press("Escape");
    await lost();
    await main().getByRole("textbox", { name: "Ask Compare Mode" }).fill("Is water wet?");
    await p.keyboard.press("Enter");
    await until(async () => (await main().getByText("Could not reach HeyOpen.").count()) === 2, "both say why");
    await back();
    await main().getByRole("button", { name: "Regenerate Claude Opus 5" }).click();
    await main().getByText("claude-opus-5 says yes to: Is water wet?").waitFor();
  });
  it("Tool workspaces: the form stays, the result says what happened, and it runs again", async () => {
    server.state.toolDelay = 3000;
    await t.go("/ai-tools/ai-writer");
    const tool = p.getByTestId("tool-page");
    await tool.getByRole("textbox").first().fill("A post about tea");
    await p.keyboard.press("ControlOrMeta+Enter");
    await tool.locator(".ws-octo-load").waitFor();
    server.cut();
    await tool.getByText("The connection dropped before the result finished. Try again.").waitFor();
    server.state.toolDelay = 50;
    await tool.getByRole("button", { name: "Generate" }).click();
    await tool.getByText("You seem to be offline. Check your connection and try again.").waitFor();
    assert.equal(await tool.getByRole("textbox").first().inputValue(), "A post about tea");
    await back();
    await tool.getByRole("button", { name: "Generate" }).click();
    await tool.getByText("Line 40 of the tool's answer.").waitFor();
  });

  for (const [name, path, failure, content] of [
    ["Library", "/library", "Could not load your library.", /Roadmap 2027|Logo sketch|Mountain|items$/],
    ["Community Feed", "/feed", "Could not load feed", /24\+ creations/],
    ["Souls", "/soul", "Could not load Souls.", /4 Souls/],
    ["Scheduled", "/agentic-chat/scheduled", "Could not load your reminders", /Call mum/],
    ["Meeting notes", "/agentic-chat/notes", "couldn’t be loaded", /Monday standup/],
  ]) {
    it(`${name}: loads by itself when the connection is back`, async () => {
      await t.go("/ai-tools");
      await p.getByTestId("tools-page").waitFor();
      await lost();
      await t.go(path);
      await main().getByText(failure).first().waitFor();
      await back();
      await main().getByText(content).first().waitFor();
      assert.equal(await main().getByText(failure).count(), 0);
    });
  }
  for (const [id, failure, content] of [["usage", "Could not reach HeyOpen.", "Credits left"], ["billing", "Could not reach HeyOpen.", "Invoices"], ["credits", "Could not reach HeyOpen.", "No credit activity yet"]]) {
    it(`Settings, ${id}: the sheet says it too, and loads by itself`, async () => {
      await t.go("/ai-tools");
      await lost();
      await t.go(`/settings/${id}`);
      const sheet = p.getByRole("dialog", { name: "Settings" });
      await sheet.getByText(failure).first().waitFor();
      await sheet.getByTestId("connection").getByText("Reconnecting…").waitFor();
      await back();
      await until(async () => (await sheet.getByText(failure).count()) === 0, "it is loaded");
      await sheet.getByText(content).first().waitFor();
      await p.keyboard.press("Escape");
    });
  }
  for (const [name, path, title, words] of [["Account", "/settings/account", "Settings", "test@example.com"], ["Privacy", "/settings/privacy", "Settings", "Delete all my data"], ["Plans", "/subscription", "Plans", "Simple pricing"]]) {
    it(`${name}: opens without a connection, says so, and still works after`, async () => {
      await t.go("/ai-tools");
      await lost();
      await t.go(path);
      const sheet = p.getByRole("dialog", { name: title });
      await sheet.getByTestId("connection").getByText("Reconnecting…").waitFor();
      await sheet.getByText(words).first().waitFor();
      await back();
      await sheet.getByText(words).first().waitFor();
      await p.keyboard.press("Escape");
    });
  }
  it("Settings: a note being typed is not lost when the connection returns", async () => {
    await t.go("/ai-tools");
    await lost();
    await t.go("/settings/memory");
    const note = p.getByRole("dialog", { name: "Settings" }).getByRole("textbox").last();
    await note.fill("I drink tea");
    await back();
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(await note.inputValue(), "I drink tea");
    await p.keyboard.press("Escape");
  });
  it("the bar leaves room for the title in the smallest window", async () => {
    await t.go("/agentic-chat/th-launch");
    await lost();
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(640, 480));
    await until(() => p.evaluate(() => innerWidth <= 640), "a small window");
    assert.equal(await status().getByRole("button").isVisible(), false);
    const header = await p.locator(".wb-header").evaluate((el) => el.scrollWidth <= el.clientWidth);
    assert.equal(header, true, "nothing is pushed out of the bar");
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 880));
    await back();
  });
  it("started without a connection: chats kept here open, and all works once it is back", async () => {
    const { profile } = t;
    await t.app.close();
    server.state.offline = true;
    await boot(profile);
    await says("reconnecting");
    await p.getByTestId("chat-list").getByRole("treeitem", { name: /Tell me about tea/ }).click();
    await main().getByText(/word12/).first().waitFor();
    await back();
    await p.getByTestId("chat-list").getByRole("treeitem", { name: /Launch plan/ }).waitFor();
    await t.go("/chat");
    await until(async () => {
      if (await main().getByText(/word12/).count()) return true;
      if (await box().isVisible()) await send("Hello again");
      await new Promise((r) => setTimeout(r, 1500));
      return false;
    }, "a question is answered");
  });
  it("Sign in: says HeyOpen can't be reached, and works once it can", async () => {
    await t.app.close();
    await boot();
    await t.go("/login?from=/chat");
    await p.locator("#login-email").fill("b@example.com");
    server.cut();
    await p.getByTestId("login-email-continue").click();
    await p.getByText("Could not reach HeyOpen. Check your connection and try again.").waitFor();
    await back();
    await p.getByTestId("login-email-continue").click();
    await p.getByText("Enter your code").waitFor();
  });
});
