import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, transformWithEsbuild } from "vite";
import { editShared, loadConfig, rendererDefines, rewritePublicLinks } from "./scripts/renderer-env.mjs";
import { ROOT, SHARED, resolveImport } from "./scripts/shared-resolver.mjs";

/** The shared source: resolution, .js files that hold JSX, and links that must name the website. */
export function sharedSource() {
  return {
    name: "heyopen-shared-source",
    enforce: "pre",
    resolveId(source, importer) {
      return resolveImport(source, importer?.split("?")[0]);
    },
    async transform(code, id) {
      const file = id.split("?")[0];
      if (!file.startsWith(SHARED) || !/\.m?jsx?$/.test(file)) return null;
      const relative = path.relative(SHARED, file).split(path.sep).join("/");
      const linked = editShared(relative, code) ?? rewritePublicLinks(relative, code) ?? code;
      return file.endsWith(".js") ? transformWithEsbuild(linked, file, { loader: "jsx", jsx: "automatic" }) : linked === code ? null : { code: linked, map: null };
    },
  };
}
/** The web app serves these from public/. */
function sharedPublic() {
  const dir = path.join(SHARED, "public");
  return { name: "heyopen-shared-public", closeBundle: () => fs.cpSync(dir, path.join(ROOT, "out/app/renderer"), { recursive: true }) };
}

export default defineConfig(({ mode }) => ({
  root: path.join(ROOT, "src/renderer"),
  publicDir: path.join(ROOT, "src/renderer/public"),
  plugins: [sharedSource(), react(), tailwindcss(), sharedPublic()],
  define: rendererDefines(loadConfig(), mode),
  assetsInclude: ["**/*.lottie"],
  build: {
    outDir: path.join(ROOT, "out/app/renderer"),
    emptyOutDir: true,
    target: "chrome150",
    sourcemap: mode !== "production",
    chunkSizeWarningLimit: 4000,
    modulePreload: { polyfill: false },
  },
}));
