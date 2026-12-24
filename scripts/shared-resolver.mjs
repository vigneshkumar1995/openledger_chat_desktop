/**
 * How an import finds its file. One implementation for the sync script
 * (esbuild) and the app build (Vite), so what is traced is what is built.
 *
 *   next/*, wallet and cookie packages  -> small desktop implementations
 *   @/…  and @landing/…                 -> the shared web source, unless
 *                                          src/renderer/overrides has the file
 *   relative imports inside shared code -> the same override rule
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SHARED = path.join(ROOT, "shared/web");
export const GENERATED = path.join(ROOT, "shared/generated");
const RENDERER = path.join(ROOT, "src/renderer");
const OVERRIDES = path.join(RENDERER, "overrides");

const appkit = path.join(RENDERER, "vendor/appkit.js");
export const REPLACED = Object.freeze({
  "next/link": path.join(RENDERER, "next/link.jsx"),
  "next/navigation": path.join(RENDERER, "next/navigation.js"),
  "next/dynamic": path.join(RENDERER, "next/dynamic.jsx"),
  "next/image": path.join(RENDERER, "next/image.jsx"),
  "next/script": path.join(RENDERER, "next/script.jsx"),
  "server-only": path.join(RENDERER, "next/server-only.js"),
  "cookies-next": path.join(RENDERER, "vendor/cookies-next.js"),
  "@reown/appkit/react": appkit,
  "@reown/appkit/networks": appkit,
  "@reown/appkit-controllers/react": appkit,
  wagmi: appkit,
});

const EXTENSIONS = ["", ".js", ".jsx", ".mjs", ".json", ".css", "/index.js", "/index.jsx"];
const isFile = (p) => fs.existsSync(p) && fs.statSync(p).isFile();
const findFile = (base) => EXTENSIONS.map((ext) => base + ext).find(isFile) ?? null;
const inside = (file, dir) => file.startsWith(dir + path.sep);

function sharedFile(relative, webRoot) {
  return findFile(path.join(OVERRIDES, relative)) ?? findFile(path.join(webRoot, relative));
}

/** Translations only the website draws. They resolve to an empty file, so none are copied or shipped. */
const WEBSITE_TEXT = /\/locales\/[a-z]{2}\/(landing|legal|models|modelsContent|seoContent|pagesContent|campaignTerms|docs|help|home|marketingPages|private|api)\.json$/;

/** @returns {string | null} an absolute file, or null for the bundler's own resolution */
export function resolveImport(specifier, importer, webRoot = SHARED) {
  if (Object.hasOwn(REPLACED, specifier)) return REPLACED[specifier];
  if (WEBSITE_TEXT.test(specifier)) return path.join(RENDERER, "next/empty.json");
  if (specifier.startsWith("@desktop/")) return findFile(path.join(RENDERER, specifier.slice("@desktop/".length)));
  if (specifier.startsWith("@generated/")) return findFile(path.join(GENERATED, specifier.slice("@generated/".length)));
  if (specifier.startsWith("@landing/")) return sharedFile(path.join("src/landing", specifier.slice("@landing/".length)), webRoot);
  if (specifier.startsWith("@/")) return sharedFile(specifier.slice(2), webRoot);
  if (specifier.startsWith(".") && importer && inside(importer, webRoot)) {
    return sharedFile(path.relative(webRoot, path.resolve(path.dirname(importer), specifier)), webRoot);
  }
  return null;
}
