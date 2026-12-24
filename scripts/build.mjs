/** Builds the renderer (Vite), the main process and the preload (esbuild) into out/app. */
import fs from "node:fs";
import path from "node:path";
import { build as esbuild } from "esbuild";
import { build as vite } from "vite";
import { loadConfig } from "./renderer-env.mjs";
import { ROOT, SHARED } from "./shared-resolver.mjs";

const mode = process.argv.includes("--dev") ? "development" : "production";
const OUT = path.join(ROOT, "out/app");
if (!fs.existsSync(path.join(SHARED, "app/globals.css"))) {
  console.error("shared/web is empty. Run: npm run shared:sync");
  process.exit(1);
}
const config = loadConfig();
/* Public addresses only. Anything named like a secret stops the build. */
const PUBLIC_KEYS = ["HEYOPEN_WEB_ORIGIN", "NEXT_PUBLIC_AI_STUDIO_NODE_SERVER_URL", "NEXT_PUBLIC_BASE_SERVER_URL", "NEXT_PUBLIC_REWARD_SERVER_URL", "NEXT_PUBLIC_CARD_SERVER_URL", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "HEYOPEN_OAUTH_REDIRECT", "HEYOPEN_MEDIA_HOSTS", "HEYOPEN_UPDATE_URL"];
const compiled = Object.fromEntries(PUBLIC_KEYS.filter((k) => config[k]).map((k) => [k, config[k]]));
if (/^sk_/.test(compiled.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "")) throw new Error("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY holds a secret key (sk_). Use the publishable key (pk_).");
const missing = ["NEXT_PUBLIC_AI_STUDIO_NODE_SERVER_URL", "NEXT_PUBLIC_BASE_SERVER_URL", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"].filter((k) => !compiled[k]);
if (missing.length && process.argv.includes("--release")) {
  console.error(`A release needs these in .env: ${missing.join(", ")}. Run npm run config:import.`);
  process.exit(1);
}
if (missing.length) console.warn(`Not set, so sign-in and guest chat won't work in this build: ${missing.join(", ")}. See .env.example.`);

await vite({ configFile: path.join(ROOT, "vite.config.mjs"), mode, logLevel: "warn" });
const common = { bundle: true, platform: "node", target: "node22", minify: mode === "production", external: ["electron", "electron-updater"], logLevel: "warning" };
await esbuild({ ...common, entryPoints: [path.join(ROOT, "src/main/index.js")], outfile: path.join(OUT, "main.mjs"), format: "esm", define: { __DESKTOP_CONFIG__: JSON.stringify(compiled) } });
await esbuild({ ...common, entryPoints: [path.join(ROOT, "src/preload/index.js")], outfile: path.join(OUT, "preload.cjs"), format: "cjs" });
fs.cpSync(path.join(ROOT, "build/tray"), path.join(OUT, "icons"), { recursive: true });
console.log(`Built ${mode} into out/app.`);
