/**
 * Fills .env from the web app's settings file.
 *   npm run config:import -- ../openledger_chat/.env.production
 *
 * Copies NEXT_PUBLIC_* keys only: the web app already sends those to every
 * browser. Every other line is ignored and never printed.
 */
import fs from "node:fs";
import path from "node:path";
import { readEnvFile } from "./renderer-env.mjs";
import { ROOT } from "./shared-resolver.mjs";

const source = process.argv[2];
if (!source || !fs.existsSync(source)) {
  console.error("Usage: npm run config:import -- <path to the web app's .env file>");
  process.exit(1);
}
const SECRET = /^(sk_|whsec_|rk_)|-----BEGIN|^postgres(ql)?:|^redis(s)?:/;
/** Website-only, or replaced by the desktop app's own values. */
const SKIP = /GTM|PIXEL|CAMPAIGN|WAITLIST|COUNTDOWN|ONE_TAP|REOWN|TELEGRAM_FINISH|BURN_|COOKIE_DOMAIN|ENVIRONMENT$|ENABLE_APP$|_WALLET_/;
const values = readEnvFile(source);
const picked = Object.entries(values).filter(([k, v]) => k.startsWith("NEXT_PUBLIC_") && !SKIP.test(k) && v);
const bad = picked.filter(([, v]) => SECRET.test(v)).map(([k]) => k);
if (bad.length) {
  console.error(`These public keys hold what looks like a secret. Fix them in the web app first: ${bad.join(", ")}`);
  process.exit(1);
}
const out = new Map(Object.entries({ HEYOPEN_WEB_ORIGIN: "https://www.heyopen.ai", HEYOPEN_OAUTH_REDIRECT: "heyopen://sso-callback", ...readEnvFile(path.join(ROOT, ".env")) }));
for (const [k, v] of picked) out.set(k, v);
const url = values.NEXT_PUBLIC_APP_URL;
if (url?.startsWith("https://")) out.set("HEYOPEN_WEB_ORIGIN", new URL(url).origin);
if (values.NEXT_PUBLIC_MEDIA_HOSTS && !out.get("HEYOPEN_MEDIA_HOSTS")) out.set("HEYOPEN_MEDIA_HOSTS", values.NEXT_PUBLIC_MEDIA_HOSTS);
fs.writeFileSync(path.join(ROOT, ".env"), `# Written by npm run config:import. Public values only.\n${[...out].filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join("\n")}\n`);
console.log(`Wrote .env with ${picked.length} public values: ${picked.map(([k]) => k).join(", ")}`);
for (const k of ["NEXT_PUBLIC_AI_STUDIO_NODE_SERVER_URL", "NEXT_PUBLIC_BASE_SERVER_URL", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]) if (!out.get(k)) console.warn(`Missing: ${k}`);
