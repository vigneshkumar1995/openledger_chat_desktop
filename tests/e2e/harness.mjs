/** Starts the built app against the mock backend, with its own empty profile. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { _electron } from "playwright-core";
import { startMockBackend } from "../mock-backend.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const electronPath = createRequire(import.meta.url)("electron");

export async function launch({ backend, profile } = {}) {
  const server = backend ?? (await startMockBackend());
  const dir = profile ?? fs.mkdtempSync(path.join(os.tmpdir(), "heyopen-e2e-"));
  const app = await _electron.launch({
    executablePath: process.env.HEYOPEN_E2E_BINARY || electronPath,
    args: process.env.HEYOPEN_E2E_BINARY ? [] : [ROOT],
    env: { ...process.env, HEYOPEN_USER_DATA: dir, HEYOPEN_WEB_ORIGIN: server.origin, NEXT_PUBLIC_AI_STUDIO_NODE_SERVER_URL: `${server.origin}/studio`, NEXT_PUBLIC_BASE_SERVER_URL: `${server.origin}/base`, HEYOPEN_DEV_CLERK_URL: server.origin },
  });
  /* Record what would leave the app instead of opening a browser. */
  await app.evaluate(({ shell, dialog, Menu }) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => void globalThis.opened.push(url);
    /* Native menus and dialogs can't be clicked from a test: record them, and answer with the next queued choice. */
    globalThis.asked = [];
    globalThis.answers = [];
    dialog.showMessageBox = async (_window, options) => {
      globalThis.asked.push({ kind: "dialog", message: options.message, buttons: options.buttons });
      return { response: options.buttons.indexOf(globalThis.answers.shift() ?? "Cancel") };
    };
    /* Unless a test says otherwise a window may close, or a test that ends mid-answer could never quit. */
    dialog.showMessageBoxSync = (_window, options) => {
      globalThis.asked.push({ kind: "dialog", message: options.message, buttons: options.buttons });
      return Math.max(0, options.buttons.indexOf(globalThis.answers.shift() ?? options.buttons[0]));
    };
    const build = Menu.buildFromTemplate;
    Menu.buildFromTemplate = (template) => {
      const flat = (items) => items.flatMap((i) => (i.submenu ? flat(i.submenu) : [i]));
      /* A real menu with only its popup replaced: the app may still be starting, and its menu bar comes through here too. */
      const menu = build.call(Menu, template);
      menu.popup = ({ callback } = {}) => {
        globalThis.asked.push({ kind: "menu", labels: flat(template).map((i) => i.label).filter(Boolean) });
        const wanted = globalThis.answers.shift();
        if (wanted) flat(template).find((i) => i.label === wanted)?.click(); // no answer: closed without a choice
        callback?.();
      };
      return menu;
    };
  });
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.waitForSelector("[data-pane=main]", { timeout: 30_000 });
  return { app, page, server, profile: dir, errors, opened: () => app.evaluate(() => globalThis.opened),
    answer: (...labels) => app.evaluate((_, next) => void globalThis.answers.push(...next), labels),
    asked: () => app.evaluate(() => globalThis.asked), go: (to) => app.evaluate(({ BrowserWindow }, path) => BrowserWindow.getAllWindows()[0].webContents.send("app:command", { name: "navigate", to: path }), to) };
}
