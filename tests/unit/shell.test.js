import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { isPackaged: true }, BrowserWindow: class {}, Menu: {}, clipboard: {}, screen: {}, shell: {} }));
const { classifyUrl, usableBounds } = await import("../../src/main/windows.js");
const { parseDeepLink } = await import("../../src/main/deep-links.js");
const { readConfig } = await import("../../src/main/config.js");
const { redact } = await import("../../src/main/log.js");
const { createPreferences, DEFAULTS } = await import("../../src/main/preferences.js");
const { menuTemplate } = await import("../../src/main/menu.js");
const { COMMANDS } = await import("../../src/common/commands.js");
const { cleanConfirm, cleanMenuItems } = await import("../../src/common/menu-items.js");

describe("deep links", () => {
  it("accepts the shapes the backend sends", () => {
    expect(parseDeepLink("heyopen://checkout?status=success&session_id=cs_test_1")).toEqual({ type: "checkout", status: "success" });
    expect(parseDeepLink("heyopen://sso-callback?rotating_token_nonce=n").type).toBe("oauth");
    expect(parseDeepLink("heyopen://open/chat/abc")).toEqual({ type: "open", to: "/chat/abc" });
  });
  it.each(["https://heyopen.ai", "heyopen://open/api/auth/session", "heyopen://open//evil.test", "heyopen://open/login", "heyopen://auth-email?heyopen_session=a.b.c", "heyopen://checkout?status=refund", "nonsense", `heyopen://sso-callback?x=${"a".repeat(5000)}`])("ignores %s", (link) => expect(parseDeepLink(link)).toBeNull());
});

it.each([
  ["heyopen-app://app/chat", "app"],
  ["heyopen-app://app/terms", "web"],
  ["https://checkout.stripe.com/x", "external"],
  ["mailto:a@b.c", "external"],
  ["file:///etc/passwd", "blocked"],
  ["javascript:alert(1)", "blocked"],
  ["heyopen-app://evil/chat", "blocked"],
  ["http://insecure.test", "blocked"],
  ["ms-settings:", "blocked"],
])("%s is %s", (url, kind) => expect(classifyUrl(url)).toBe(kind));

it("restores a window only where a screen shows it", () => {
  const displays = [{ workArea: { x: 0, y: 0, width: 1440, height: 900 } }];
  expect(usableBounds({ x: 10, y: 10, width: 900, height: 700 }, displays)).toMatchObject({ x: 10, y: 10 });
  expect(usableBounds({ x: 5000, y: 10, width: 900, height: 700 }, displays)).toEqual({ width: 900, height: 700 });
  expect(usableBounds(null, displays)).toEqual({ width: 1360, height: 880 });
});

it("a packaged app ignores environment overrides and insists on https", () => {
  const defaults = { HEYOPEN_WEB_ORIGIN: "https://www.heyopen.ai" };
  expect(readConfig({ packaged: true, env: { HEYOPEN_WEB_ORIGIN: "https://evil.test" }, defaults }).webOrigin).toBe("https://www.heyopen.ai");
  expect(readConfig({ packaged: false, env: { HEYOPEN_WEB_ORIGIN: "http://localhost:3008/x" }, defaults }).webOrigin).toBe("http://localhost:3008");
  expect(() => readConfig({ packaged: true, env: {}, defaults: { HEYOPEN_WEB_ORIGIN: "http://a.test" } })).toThrow("https");
});

it("the log hides tokens, codes and addresses", () => {
  const line = redact("aaaaaaaaaa.bbbbbbbbbb.cccccccccc me@example.com https://x/?rotating_token_nonce=abc&ok=1");
  expect(line).not.toMatch(/bbbbbbbbbb|me@example|abc/);
  expect(line).toContain("ok=1");
});

it("preferences keep known switches only and survive a broken file", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "prefs-")), "p.json");
  createPreferences(file).set({ notifications: false, evil: true, autoUpdate: "yes" });
  expect(createPreferences(file).get()).toEqual({ ...DEFAULTS, notifications: false });
  fs.writeFileSync(file, "{");
  expect(createPreferences(file).get()).toEqual(DEFAULTS);
});

it.each([true, false])("the menu has no duplicate shortcuts (mac: %s)", (mac) => {
  const flat = (items) => items.flatMap((i) => (Array.isArray(i.submenu) ? flat(i.submenu) : [i]));
  const items = flat(menuTemplate({ command() {}, openWeb() {}, checkForUpdates() {}, mac, dev: false }));
  /* Off macOS, Ctrl and CmdOrCtrl are one key. */
  const keys = items.map((i) => (mac ? i.accelerator : i.accelerator?.replace(/^Ctrl\+/, "CmdOrCtrl+"))).filter(Boolean);
  expect(new Set(keys).size).toBe(keys.length);
  /* Every command is in the menus, so each can be found with the mouse. */
  for (const c of COMMANDS) expect(items.filter((i) => i.id === c.id), c.id).toHaveLength(1);
});

describe("menus and questions the window asks for", () => {
  it("only labels, ids and check marks get through", () => {
    const chosen = [];
    const [open, sub, line] = cleanMenuItems([{ id: "open", label: "R&D  notes", role: "quit", accelerator: "Cmd+Q", click: () => chosen.push("theirs") }, { label: "Move", items: [{ id: "f1", label: "Finance", checked: true }] }, { type: "separator" }, { label: "no id" }, null, { id: "x" }], (id) => chosen.push(id));
    expect(Object.keys(open).sort()).toEqual(["click", "enabled", "label"]);
    expect(open.label).toBe("R&&D notes");
    expect(sub.submenu[0]).toMatchObject({ type: "checkbox", checked: true, label: "Finance" });
    expect(line).toEqual({ type: "separator" });
    open.click();
    sub.submenu[0].click();
    expect(chosen).toEqual(["open", "f1"]);
  });
  it("refuses shapes it does not know, and bounds size and depth", () => {
    expect(cleanMenuItems("nope", () => {})).toEqual([]);
    expect(cleanMenuItems(Array.from({ length: 500 }, (_, i) => ({ id: `${i}`, label: "x" })), () => {})).toHaveLength(60);
    const deep = cleanMenuItems([{ label: "a", items: [{ label: "b", items: [{ id: "c", label: "c" }] }] }], () => {});
    expect(deep[0].submenu[0].submenu).toEqual([]);
    expect(cleanConfirm({ message: "m".repeat(900), danger: "yes" })).toMatchObject({ confirm: "OK", danger: false, message: "m".repeat(200) });
  });
});
