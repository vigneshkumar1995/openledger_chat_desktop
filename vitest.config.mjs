import { defineConfig } from "vitest/config";
import { loadConfig, rendererDefines } from "./scripts/renderer-env.mjs";
import { sharedSource } from "./vite.config.mjs";

export default defineConfig({
  plugins: [sharedSource()],
  define: rendererDefines(loadConfig(), "test"),
  esbuild: { jsx: "automatic" },
  test: { include: ["tests/unit/**/*.test.{js,jsx}"], environment: "node" },
});
