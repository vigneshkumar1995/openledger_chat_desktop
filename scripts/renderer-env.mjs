/**
 * The NEXT_PUBLIC_* values compiled into the shared code.
 * Service addresses become local paths: the main process forwards them
 * (src/main/backend-proxy.js), so the UI never calls another origin.
 */
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./shared-resolver.mjs";

export function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(
    fs
      .readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((line) => /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(line))
      .filter(Boolean)
      .map(([, key, raw]) => [key, raw.trim().replace(/^(["'])(.*)\1$/, "$2")]),
  );
}

/** .env (defaults for everyone), then .env.local (this machine), then the shell. */
export const loadConfig = () => ({ ...readEnvFile(path.join(ROOT, ".env")), ...readEnvFile(path.join(ROOT, ".env.local")), ...process.env });

const FIXED = Object.freeze({
  NEXT_PUBLIC_AI_STUDIO_NODE_SERVER_URL: "/__service/studio",
  NEXT_PUBLIC_BASE_SERVER_URL: "/__service/base",
  NEXT_PUBLIC_REWARD_SERVER_URL: "/__service/reward",
  NEXT_PUBLIC_CARD_SERVER_URL: "/__service/card",
  NEXT_PUBLIC_ENVIRONMENT: "production",
  NEXT_PUBLIC_ENABLE_APP: "true",
  NEXT_PUBLIC_WAITLIST_MODE: "false",
  // Never in the desktop app: advertising and website-only features.
  NEXT_PUBLIC_ENABLE_GTM: "false",
  NEXT_PUBLIC_ENABLE_CAMPAIGN: "false",
  NEXT_PUBLIC_REOWN_PROJECT_ID: "",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "",
});

export function rendererDefines(config, mode) {
  const names = Object.keys(config).filter((k) => k.startsWith("NEXT_PUBLIC_"));
  const values = { ...Object.fromEntries(names.map((k) => [k, config[k]])), NEXT_PUBLIC_AGENTIC_V2: config.NEXT_PUBLIC_AGENTIC_V2 ?? "1", ...FIXED };
  values.NEXT_PUBLIC_APP_URL = config.HEYOPEN_WEB_ORIGIN || "https://www.heyopen.ai";
  return {
    ...Object.fromEntries(Object.entries(values).map(([k, v]) => [`process.env.${k}`, JSON.stringify(v)])),
    "process.env.NODE_ENV": JSON.stringify(mode),
    "process.env": "{}",
    __WEB_ORIGIN__: JSON.stringify(values.NEXT_PUBLIC_APP_URL),
  };
}

/**
 * Links meant for other people must name the website, not this app's own
 * scheme. Each entry must still match, or the build stops: a silent miss
 * would hand out dead links.
 */
export const PUBLIC_LINK_FILES = Object.freeze([
  "components/chat/chat-screen.jsx",
  "lib/referral/store.js",
]);
export function rewritePublicLinks(relative, code) {
  if (!PUBLIC_LINK_FILES.includes(relative)) return null;
  const out = code.replaceAll("window.location.origin", "__WEB_ORIGIN__");
  if (out === code) throw new Error(`${relative}: window.location.origin not found. Update PUBLIC_LINK_FILES in scripts/renderer-env.mjs.`);
  return out;
}

/**
 * Small changes to shared files that have no seam to override. Copying a whole
 * file for one tag would leave a stale copy behind; these fail the build
 * instead when the web app changes the line they rely on.
 */
const VIDEO = (code) => (/<video\b(?=[^>]*?\bcontrols\b)/s.test(code) ? `import { VideoPlayer as DesktopVideo } from "@desktop/kit/player";\n${code.replace(/<video\b(?=[^>]*?\bcontrols\b)/gs, "<DesktopVideo").replaceAll("</video>", "</DesktopVideo>")}` : code);
const CHAT_HEADER = /<div( className="[^"]*" data-testid="chat-header")>(.*?)\n        <\/div>/s;
/* Without a connection the proxy answers for the server (code "offline"). That is not a config that switches Agentic Chat off. */
const CONFIG_ANSWER = '.then((r) => r.json());\n  configSlots';
const CONFIG_OR_FAIL = '.then((r) => (r.status === 502 ? Promise.reject(new Error("offline")) : r.json()));\n  configSlots';
const FAILURE_WORDS = 'import { isConnectionFailure } from "../../../../src/common/connection.js";';
/** Every one of `pairs`, or none: a half-made edit must fail the build. */
const swap = (code, before, pairs) => (pairs.every(([a]) => code.includes(a)) ? `${before}\n${pairs.reduce((out, [a, b]) => out.replace(a, b), code)}` : code);
export const SHARED_EDITS = Object.freeze({
  /* The chat's own bar (Synced, Share, the Soul) goes to the window's top bar. */
  "components/agentic-v2/agentic-v2-screen.jsx": (code) => (CHAT_HEADER.test(code) && code.includes("<ChatModeSelect ") ? `import { ShareIcon, TitleChatMode, WindowBar } from "@desktop/workbench/window-bar";\n${code.replace(CHAT_HEADER, "<WindowBar$1>$2\n        </WindowBar>").replace("<ChatModeSelect ", "<TitleChatMode ").replace("icon={Share2}", "icon={ShareIcon}").replace(CONFIG_ANSWER, CONFIG_OR_FAIL)}` : code),
  /* …where its menu opens to the right, not over the sidebar. */
  "components/agentic-v2/chat-mode-select.jsx": (code) => code.replace('placement="bottom end"', 'placement="bottom start"'),
  /* A connection that broke is said as such, with a way to ask again: in Quick Chat, Compare, Agentic Chat and the tools. */
  "components/chat/thread.jsx": (code) =>
    swap(code, 'import { ConnectionRetry } from "@desktop/workbench/connection-retry";', [
      ['<ErrorPrimitive.Message className="block whitespace-pre-wrap" />\n        </ErrorNotice>', '<ErrorPrimitive.Message className="block whitespace-pre-wrap" />\n        </ErrorNotice>\n        <ConnectionRetry />'],
      ["    return <ErrorNotice>{text}</ErrorNotice>;", "    return <><ErrorNotice>{text}</ErrorNotice><ConnectionRetry text={text} /></>;"],
    ]),
  "components/council/council-turn.jsx": (code) => swap(code, FAILURE_WORDS, [[") : failed ? (\n            /**", ") : failed && !isConnectionFailure(member.error) ? (\n            /**"]]),
  "lib/agentic-v2/friendly-error.js": (code) => swap(code, "", [["return err?.status === 0 && err?.code == null;", 'return err?.code === "offline" || (err?.status === 0 && err?.code == null);']]),
  "lib/tools-hub/client/errors.js": (code) => swap(code, "", [["  const code = body?.error?.code;\n", '  if (body?.code === "offline") return banner("offline");\n  const code = body?.error?.code;\n']]),
  /* Usage names a tool by its id; people know its name. */
  "components/modals/usage-history-section.jsx": (code) => swap(code, 'import { findTool } from "@desktop/app/tools-catalog";', [["  const detail = [kind", '  const tool = entry.product === "tool" && entry.title ? findTool(entry.title) : null;\n  if (tool) return `${tm(t, PRODUCT_LABELS.tool)} · ${tool.name}`;\n  const detail = [kind']]),
  /* Every video plays in the desktop player. */
  "components/chat/generated-video.jsx": VIDEO,
  "components/chat/request-image.jsx": VIDEO,
  "components/agentic-v2/cards/media-job-card.jsx": VIDEO,
  "components/agentic-v2/cards/video-proposal-card.jsx": VIDEO,
  "components/tools-hub/workspaces/outputs/media-output.jsx": VIDEO,
});
export function editShared(relative, code) {
  const edit = SHARED_EDITS[relative];
  if (!edit) return null;
  const out = edit(code);
  if (out === code) throw new Error(`${relative}: the part the desktop app changes was not found. Update SHARED_EDITS in scripts/renderer-env.mjs.`);
  /* "use client" must stay the first statement. */
  return out.replace(/^(import [^\n]*\n)((?:\s|\/\*.*?\*\/)*"use client";\n)/s, "$2$1");
}
