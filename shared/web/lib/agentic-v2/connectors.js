/**
 * Connectors (Google, GitHub, Base, wallets, custom servers) — pure,
 * shared by the Connectors page and the BFF.
 * ------------------------------------------------------------------
 * The page lists CONNECTOR_ENTRIES in order. Each is live when Studio's
 * `catalog` says so (Google: `available`); otherwise it shows "Coming soon".
 *
 * Tokens never reach the browser or the agent service: Studio holds them.
 * The browser sees only publicConnector(): provider, status, a display
 * name/account (email, public wallet address) and, for apps, the id and
 * host it needs to manage them.
 */

import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { UUID_RE } from "./ids";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

export const CONNECTORS_PATH = `${AGENTIC_CHAT_PATH}/connectors`;

/** What a run may carry in `connectors` (the agent service's list). */
export const RUN_CONNECTORS = ["google", "wallets", "mcp"];

/** Wallet providers (a saved public address, our own read tools). */
export const WALLET_PROVIDERS = ["hyperliquid", "robinhood_chain"];
/** Remote app kinds (Studio holds the sign-in). */
export const MCP_KINDS = ["github", "base", "custom"];

/**
 * `type` picks the details panel: "google", "mcp" (sign in, then read-only
 * tools), "wallet" (a public address) or "custom" (any server you trust).
 * `key` is the entry's name in Studio's `catalog`.
 */
export const CONNECTOR_ENTRIES = [
  lazyText({
    id: "google",
    type: "google",
    key: "google",
    provider: "google",
    name: "Google",
    blurb: msg("agents:lib.connectors.google.blurb", "Gmail, Drive and Calendar"),
    icon: "Mail",
    what: msg("agents:lib.connectors.google.what", "Lets the assistant search and read your email, Drive files and calendar, and save a Gmail draft or add an event when you approve it."),
    steps: [
      msg("agents:lib.connectors.google.steps.1", "Sign in with Google and allow access."),
      msg("agents:lib.connectors.google.steps.2", "We add your email, Drive and calendar tools to Agentic Chat."),
      msg("agents:lib.connectors.google.steps.3", "Ask in chat, for example “Find emails about my flight”."),
    ],
    note: msg("agents:lib.connectors.google.note", "Read-only unless you approve a draft or event. Temporary chats never use it."),
  }),
  lazyText({
    id: "github",
    type: "mcp",
    key: "github",
    kind: "github",
    name: "GitHub",
    blurb: msg("agents:lib.connectors.github.blurb", "Repositories, issues and pull requests"),
    icon: "GitBranch",
    what: msg("agents:lib.connectors.github.what", "Read your repositories, issues and pull requests."),
    steps: [
      msg("agents:lib.connectors.github.steps.1", "Sign in with GitHub and allow access."),
      msg("agents:lib.connectors.github.steps.2", "We add read-only GitHub tools to Agentic Chat."),
      msg("agents:lib.connectors.github.steps.3", "Ask in chat, for example “Summarise open pull requests in my repo”."),
    ],
    note: msg("agents:lib.connectors.github.note", "Read-only. Temporary chats never use it."),
  }),
  lazyText({
    id: "base",
    type: "mcp",
    key: "base",
    kind: "base",
    name: "Base",
    blurb: msg("agents:lib.connectors.base.blurb", "Wallet balances and history"),
    icon: "Wallet",
    what: msg("agents:lib.connectors.base.what", "See your Coinbase Wallet balances, portfolio and history."),
    steps: [
      msg("agents:lib.connectors.base.steps.1", "Sign in with your Coinbase Wallet and allow access."),
      msg("agents:lib.connectors.base.steps.2", "We add read-only wallet tools to Agentic Chat."),
      msg("agents:lib.connectors.base.steps.3", "Ask in chat, for example “What's in my wallet?”."),
    ],
    note: msg("agents:lib.connectors.base.note", "Read-only. Sending, swapping and signing stay off. Temporary chats never use it."),
  }),
  lazyText({
    id: "hyperliquid",
    type: "wallet",
    key: "hyperliquid",
    provider: "hyperliquid",
    name: "Hyperliquid",
    blurb: msg("agents:lib.connectors.hyperliquid.blurb", "Prices, positions and orders"),
    icon: "ChartCandlestick",
    what: msg("agents:lib.connectors.hyperliquid.what", "See prices, your positions, open orders and recent fills."),
    note: msg("agents:lib.connectors.hyperliquid.note", "Read-only. No trades or transfers."),
  }),
  lazyText({
    id: "robinhood-chain",
    type: "wallet",
    key: "robinhood_chain",
    provider: "robinhood_chain",
    name: "Robinhood Chain",
    blurb: msg("agents:lib.connectors.robinhoodChain.blurb", "Balances and transactions"),
    icon: "Link",
    what: msg("agents:lib.connectors.robinhoodChain.what", "See your balances, tokens and recent transactions."),
    note: msg("agents:lib.connectors.robinhoodChain.note", "Read-only. No trades or transfers."),
  }),
  lazyText({
    id: "custom",
    type: "custom",
    key: "custom",
    kind: "custom",
    name: msg("agents:lib.connectors.custom.name", "Custom connector"),
    beta: true,
    blurb: msg("agents:lib.connectors.custom.blurb", "Add a server you trust"),
    icon: "Puzzle",
    what: msg("agents:lib.connectors.custom.what", "Add a remote tool server by its address."),
    note: msg("agents:lib.connectors.custom.note", "Only add servers you trust. Read-only unless you turn on actions; every action asks you first."),
  }),
];

export const entryById = (id) => CONNECTOR_ENTRIES.find((e) => e.id === id) || null;

const STATUSES = new Set(["active", "expired"]);
const EMAIL_RE = /^[^\s@<>]{1,64}@[^\s@<>]{1,255}$/;
const SLUG_RE = /^[a-z0-9-]{1,64}$/;

export const isConnectorId = (s) => typeof s === "string" && UUID_RE.test(s);

/** Plain, short display text (names come from the user or Studio). */
function cleanText(v, max = 60) {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}

/** A server URL → its host only (a URL may carry a token in its query). */
function hostOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u.hostname : null;
  } catch {
    return null;
  }
}

/**
 * One Studio row → what the browser may see (never tokens, scopes or
 * full server URLs), or null.
 */
export function publicConnector(row) {
  if (!row || typeof row !== "object" || typeof row.provider !== "string" || !/^[a-z][a-z0-9_-]{0,31}$/.test(row.provider)) return null;
  const status = STATUSES.has(row.status) ? row.status : "expired";
  const connected_at = typeof row.connected_at === "string" ? row.connected_at : null;
  if (row.provider === "mcp") {
    if (!isConnectorId(row.id) || !MCP_KINDS.includes(row.kind)) return null;
    return {
      provider: "mcp",
      id: row.id.toLowerCase(),
      slug: typeof row.slug === "string" && SLUG_RE.test(row.slug) ? row.slug : null,
      name: cleanText(row.name) || (row.kind === "github" ? "GitHub" : row.kind === "base" ? "Base" : tx("agents:lib.connectors.custom.name", "Custom connector")),
      kind: row.kind,
      account: cleanText(row.account, 100),
      host: hostOf(row.server_url),
      status,
      actions_enabled: row.actions_enabled === true,
      connected_at,
      // Added from Browse: a featured entry we checked shows "Verified".
      ...(row.verified === true ? { verified: true } : {}),
    };
  }
  if (WALLET_PROVIDERS.includes(row.provider)) {
    if (!isWalletAddress(row.account)) return null;
    return { provider: row.provider, account: row.account, status, connected_at };
  }
  const email = typeof row.account_email === "string" && EMAIL_RE.test(row.account_email.trim()) ? row.account_email.trim() : null;
  return { provider: row.provider, account_email: email, status, connected_at };
}

const CATALOG_KEYS = ["github", "base", "custom", "hyperliquid", "robinhood_chain"];

/** Studio's `catalog` → {github, base, custom, hyperliquid, robinhood_chain} (booleans; missing = off). */
export function publicCatalog(raw) {
  const c = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return Object.fromEntries(CATALOG_KEYS.map((k) => [k, c[k] === true]));
}

/** Studio's GET /agentic/connectors body → {available, connectors[], catalog}. */
export function publicConnectorList(body) {
  const b = body?.data && typeof body.data === "object" && !Array.isArray(body.data) ? body.data : body || {};
  const rows = Array.isArray(b.connectors) ? b.connectors : [];
  return { available: b.available === true, connectors: rows.map(publicConnector).filter(Boolean), catalog: publicCatalog(b.catalog) };
}

/** What a run may use: "google", "wallets", "mcp" — active rows only. */
export function activeRunConnectors(list) {
  const rows = Array.isArray(list?.connectors) ? list.connectors : [];
  const active = rows.filter((r) => r?.status === "active" && typeof r.provider === "string");
  const has = {
    google: active.some((r) => r.provider === "google"),
    wallets: active.some((r) => WALLET_PROVIDERS.includes(r.provider)),
    mcp: active.some((r) => r.provider === "mcp"),
  };
  return RUN_CONNECTORS.filter((p) => has[p]);
}

// ---------------------------------------------------------------- wallets

export const SECRET_REFUSAL = "Never share a private key or recovery phrase. Paste your wallet's public address (0x…) instead.";
export const BAD_ADDRESS = "That isn't a wallet address. Paste a public address that starts with 0x and has 40 letters and numbers after it.";

/**
 * SECRET_REFUSAL / BAD_ADDRESS stay English: walletProblem() returns them
 * as VALUES (the page compares against SECRET_REFUSAL, the BFF sends them).
 * Show one through walletProblemText(), in the reader's language. Any
 * other sentence is returned unchanged.
 */
export function walletProblemText(problem) {
  if (problem === SECRET_REFUSAL) return tx("agents:lib.connectors.wallet.secretRefusal", "Never share a private key or recovery phrase. Paste your wallet's public address (0x…) instead.");
  if (problem === BAD_ADDRESS) return tx("agents:lib.connectors.wallet.badAddress", "That isn't a wallet address. Paste a public address that starts with 0x and has 40 letters and numbers after it.");
  return problem;
}

export const isWalletAddress = (s) => typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s);

/** Anything that looks like a private key (64 hex) or a recovery phrase (12–24 words). */
export function looksLikeSecret(input) {
  const s = String(input ?? "").trim();
  if (!s) return false;
  if (/[0-9a-fA-F]{64}/.test(s)) return true;
  const words = s.split(/[\s,]+/).filter(Boolean);
  return words.length >= 12 && words.length <= 24 && words.every((w) => /^[A-Za-z]{2,12}$/.test(w));
}

/** Why this wallet input can't be saved (a sentence), or null when it's a public address. */
export function walletProblem(input) {
  if (looksLikeSecret(input)) return SECRET_REFUSAL;
  return isWalletAddress(String(input ?? "").trim()) ? null : BAD_ADDRESS;
}

/** 0x1234…abcd */
export const shortAddress = (a) => (isWalletAddress(a) ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");

// ---------------------------------------------------------------- custom servers

export const MAX_CONNECTOR_NAME = 40;
export const MAX_CONNECTOR_TOKEN = 4096;

/** An https server address (no credentials in it), or null. */
export function cleanServerUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password) return null;
    u.hash = "";
    return u.href;
  } catch {
    return null;
  }
}

/**
 * A connector name as it is SENT and STORED: control characters and <, >
 * removed, whitespace collapsed; null when empty or over MAX_CONNECTOR_NAME.
 *
 * ⚠️ THE STRING CHECKED IS THE STRING SENT. The custom branch of the MCP
 * route used to validate this cleaned form but send the raw name (only
 * whitespace-collapsed), so markup and control characters reached Studio
 * and the length limit applied to a different string.
 */
export function cleanConnectorName(raw) {
  const n = cleanText(raw, 200);
  return n && n.length <= MAX_CONNECTOR_NAME ? n : null;
}

/**
 * Why an optional access token/key can't be used (a sentence), or null.
 * Empty or missing is fine. `noun` keeps each screen's own word
 * ("token" on the custom form, "key" in Browse).
 */
export function connectorTokenProblem(token, noun = "token") {
  if (token == null || (typeof token === "string" && !token.trim())) return null;
  if (typeof token !== "string" || token.trim().length > MAX_CONNECTOR_TOKEN || !/^[\x21-\x7e]+$/.test(token.trim())) return noun === "token" ? tx("agents:lib.connectors.customProblem.token", "That access token doesn't look right.") : `That access ${noun} doesn't look right.`;
  return null;
}

/** Why a custom server can't be added (a sentence), or null. */
export function customProblem({ name, url, token } = {}) {
  if (!cleanText(name, 200)) return tx("agents:lib.connectors.customProblem.name", "Give the server a name.");
  if (!cleanConnectorName(name)) return tx("agents:lib.connectors.customProblem.nameLong", "Keep the name under {{max}} characters.", { max: MAX_CONNECTOR_NAME });
  if (!cleanServerUrl(url)) return tx("agents:lib.connectors.customProblem.url", "Add the server's address, starting with https://.");
  return connectorTokenProblem(token);
}

/** An app's sign-in page from Studio: https only (GitHub's on github.com). */
export function isAuthorizeUrl(url, kind) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password) return false;
    if (kind === "github") return u.hostname === "github.com";
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- steps

export const WALLET_TOOLS = new Set(["hyperliquid_prices", "hyperliquid_account", "hyperliquid_fills", "chain_balances", "chain_transactions"]);

/** A step's tool → "wallet" | "app" | null (for its icon). */
export function connectorToolKind(tool) {
  if (typeof tool !== "string") return null;
  if (WALLET_TOOLS.has(tool)) return "wallet";
  if (tool.startsWith("mcp__")) return "app";
  return null;
}

/** OAuth `state` and `code` as Google returns them: short, URL-safe text. */
export const isOAuthState = (s) => typeof s === "string" && /^[A-Za-z0-9._~-]{8,256}$/.test(s);
export const isOAuthCode = (s) => typeof s === "string" && s.length >= 4 && s.length <= 2048 && /^[\x21-\x7e]+$/.test(s);

/** The only places the callbacks ever redirect to (our own page, relative). */
export const connectedPath = (provider) => `${CONNECTORS_PATH}?connected=${encodeURIComponent(provider)}`;
export const connectErrorPath = () => `${CONNECTORS_PATH}?error=1`;

const CONNECTED_NOTES = {
  google: msg("agents:lib.connectors.connected.google", "Google is connected. Ask about your email, Drive or calendar in any saved chat."),
  github: msg("agents:lib.connectors.connected.github", "GitHub is connected. Ask about your repositories, issues or pull requests in any saved chat."),
  base: msg("agents:lib.connectors.connected.base", "Base is connected. Ask about your wallet in any saved chat."),
  custom: msg("agents:lib.connectors.connected.custom", "Your server is connected. Ask about it in any saved chat."),
};

/** The entry a ?connected=<kind> points at, or null. */
export function connectedEntryId(search) {
  const k = new URLSearchParams(typeof search === "string" ? search : "").get("connected");
  return k && CONNECTED_NOTES[k] ? k : null;
}

/** The page's note from its query string: {tone, text} or null. */
export function connectNotice(search) {
  const q = new URLSearchParams(typeof search === "string" ? search : "");
  if (q.get("error")) return { tone: "danger", text: tx("agents:lib.connectors.connectFailed", "Couldn't connect. Try again.") };
  const k = q.get("connected");
  if (k && CONNECTED_NOTES[k]) return { tone: "success", text: tx(CONNECTED_NOTES[k].key, CONNECTED_NOTES[k].defaultValue) };
  return null;
}

/** A Google consent URL from Studio, accepted only on Google's own host. */
export function isGoogleConsentUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "accounts.google.com";
  } catch {
    return false;
  }
}
