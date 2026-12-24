/**
 * Copies the shared source out of the web app.
 *
 *   npm run shared:sync                 copy, and rewrite shared/manifest.json
 *   npm run shared:check                report what changed upstream, copy nothing
 *   … -- --web ../openledger_chat       another location (or HEYOPEN_WEB_ROOT)
 *
 * READS the web app and never writes to it. Only files the desktop entry
 * really imports are copied (esbuild walks the import graph), so new imports
 * upstream arrive by themselves and unused code never does.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { GENERATED, ROOT, SHARED, resolveImport } from "./shared-resolver.mjs";
import { loadConfig, rendererDefines } from "./renderer-env.mjs";

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const flag = args.indexOf("--web");
const wanted = path.resolve(ROOT, flag >= 0 ? args[flag + 1] : (process.env.HEYOPEN_WEB_ROOT ?? "../openledger_chat"));
/* The real path: esbuild reports real paths, and through a link every file would look like an outsider. */
const WEB = fs.existsSync(wanted) ? fs.realpathSync(wanted) : wanted;
const MANIFEST = path.join(ROOT, "shared/manifest.json");

/** Small images the UI needs offline. Larger showcase media streams from the backend. */
const PUBLIC = ["Models", "menu-icons", "Icons", "souls", "auth", "heyopen_wordmark_white.svg", "Heyopen_wordmark_black.svg", "heyopen_icon_mark.svg", "heyopen_icon_mark_white.svg", "heyopen_icon_mark_black.svg", "heyopen_wallet_icon.png", "html-preview-frame.html"];
/** The desktop app has no server: nothing under these may ever be copied. */
const SERVER_ONLY = [/^app\/api\//, /^middleware\.js$/, /^lib\/tools-hub\/catalog(\/|\.js$)/, /^lib\/tools-hub\/server\//, /^lib\/ai\/gateway\.js$/, /^lib\/guest\/server\.js$/, /(^|\/)\.env/];

if (!fs.existsSync(path.join(WEB, "package.json"))) {
  console.error(`Web app not found at ${WEB}. Pass --web <path> or set HEYOPEN_WEB_ROOT.`);
  process.exit(1);
}
const hash = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 16);
const posix = (p) => p.split(path.sep).join("/");

const resolver = {
  name: "shared",
  setup(b) {
    b.onResolve({ filter: /.*/ }, ({ path: spec, importer, kind }) => {
      if (kind === "entry-point") return undefined;
      const file = resolveImport(spec, importer, WEB);
      if (file) return { path: file };
      if (kind === "url-token") return { path: spec, external: true };
      if (spec.startsWith("@/") || spec.startsWith("@landing/")) return { errors: [{ text: `Not in the web app: ${spec}` }] };
      if (spec.startsWith("@generated/")) return { path: spec, external: true };
      return spec.startsWith(".") || path.isAbsolute(spec) ? undefined : { path: spec, external: true };
    });
  },
};

async function trace() {
  const { metafile } = await build({
    entryPoints: [path.join(ROOT, "src/renderer/main.jsx")],
    bundle: true,
    write: false,
    metafile: true,
    splitting: true,
    format: "esm",
    outdir: path.join(ROOT, "out/trace"),
    absWorkingDir: WEB,
    loader: { ".js": "jsx", ".lottie": "file", ".css": "empty" },
    jsx: "automatic",
    define: rendererDefines(loadConfig(), "production"),
    plugins: [resolver],
    logLevel: "error",
  });
  if (process.env.TRACE_META) fs.writeFileSync(process.env.TRACE_META, JSON.stringify(metafile.inputs));
  return Object.keys(metafile.inputs).map(posix).filter((f) => !f.startsWith("..") && !f.startsWith("<") && !path.isAbsolute(f)).sort();
}

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === ".DS_Store" ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
function publicFiles() {
  return PUBLIC.map((p) => path.join(WEB, "public", p)).filter(fs.existsSync).flatMap((p) => (fs.statSync(p).isDirectory() ? walk(p) : [p])).map((p) => posix(path.relative(WEB, p))).sort();
}

/** Runs the web app's own publicTool() here, at build time, and keeps only its output. */
async function publicToolsCatalog() {
  const { outputFiles } = await build({
    stdin: { contents: `import { liveTools, publicTool } from "@/lib/tools-hub/catalog"; const live = liveTools(); export default { tools: live.map((t) => ({ ...publicTool(t), keywords: t.keywords })), aliases: Object.fromEntries(live.flatMap((t) => t.aliases.map((a) => [a, t.slug]))) };`, resolveDir: ROOT },
    bundle: true, write: false, format: "esm", platform: "node",
    plugins: [{ name: "web", setup(b) { b.onResolve({ filter: /^@\// }, ({ path: s }) => ({ path: resolveImport(s, null, WEB) })); b.onResolve({ filter: /^zod$/ }, () => ({ path: path.join(ROOT, "node_modules/zod/index.js") })); b.onResolve({ filter: /^server-only$/ }, () => ({ path: "x", namespace: "empty" })); b.onLoad({ filter: /.*/, namespace: "empty" }, () => ({ contents: "" })); } }],
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`)).default;
}

function sourceCommit() {
  try {
    return execFileSync("git", ["-C", WEB, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

/** A partial trace must never look like a small, successful sync. */
const EXPECTED = ["components/chat/chat-screen.jsx", "components/agentic-v2/agentic-v2-screen.jsx", "components/tools-hub/workspaces/index.jsx", "components/subscription/subscription-plans.jsx", "components/council/council-screen.jsx", "components/souls/directory.jsx", "components/agentic-v2/library-screen.jsx", "components/feed/feed.jsx", "lib/chat/conversation-repository.js"];
const files = ["app/globals.css", ...(await trace()), ...publicFiles()];
const absent = EXPECTED.filter((f) => !files.includes(f));
if (absent.length) {
  console.error(`The import trace is incomplete; nothing was copied. Missing: ${absent.join(", ")}`);
  process.exit(1);
}
const leaked = files.filter((f) => SERVER_ONLY.some((re) => re.test(f)));
if (leaked.length) {
  console.error("Server-only files are reachable from the desktop UI. Import a public equivalent instead:\n  " + leaked.join("\n  "));
  process.exit(1);
}

const previous = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : { files: {} };
const next = Object.fromEntries(files.map((f) => [f, hash(path.join(WEB, f))]));
const added = files.filter((f) => !(f in previous.files));
const changed = files.filter((f) => f in previous.files && previous.files[f] !== next[f]);
const removed = Object.keys(previous.files).filter((f) => !(f in next));
/* A shared file edited here would be lost by the copy: say so and stop. */
const edited = Object.keys(previous.files).filter((f) => fs.existsSync(path.join(SHARED, f)) && hash(path.join(SHARED, f)) !== previous.files[f]);
if (edited.length && !args.includes("--force")) {
  console.error("Edited in shared/web (move the change to src/renderer/overrides, or pass --force):\n  " + edited.join("\n  "));
  process.exit(1);
}

console.log(`${files.length} shared files: ${added.length} new, ${changed.length} changed, ${removed.length} no longer used.`);
if (checkOnly) {
  for (const [label, list] of [["new", added], ["changed", changed], ["removed", removed]]) for (const f of list.slice(0, 200)) console.log(`  ${label.padEnd(8)}${f}`);
  process.exit(added.length + changed.length + removed.length ? 2 : 0);
}
fs.rmSync(SHARED, { recursive: true, force: true });
for (const f of files) {
  fs.mkdirSync(path.dirname(path.join(SHARED, f)), { recursive: true });
  fs.copyFileSync(path.join(WEB, f), path.join(SHARED, f));
}
fs.mkdirSync(GENERATED, { recursive: true });
const catalog = await publicToolsCatalog();
fs.writeFileSync(path.join(GENERATED, "tools-catalog.json"), JSON.stringify(catalog));
fs.writeFileSync(MANIFEST, JSON.stringify({ source: "openledger_chat", commit: sourceCommit(), syncedAt: new Date().toISOString(), files: next }, null, 1) + "\n");
console.log(`Copied to shared/web. ${catalog.tools.length} tools in the public catalogue.`);
