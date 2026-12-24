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
  "components/agentic-v2/share-dialog.jsx",
  "components/souls/directory.jsx",
  "lib/referral/store.js",
]);
export function rewritePublicLinks(relative, code) {
  if (!PUBLIC_LINK_FILES.includes(relative)) return null;
  const out = code.replaceAll("window.location.origin", "__WEB_ORIGIN__");
  if (out === code) throw new Error(`${relative}: window.location.origin not found. Update PUBLIC_LINK_FILES in scripts/renderer-env.mjs.`);
  return out;
}
