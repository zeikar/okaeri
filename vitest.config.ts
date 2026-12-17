import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
  },
  // tsconfig says `jsx: "preserve"` because Next owns the transform and uses
  // the automatic runtime, so components never import React; without this,
  // esbuild falls back to the classic transform and every rendered component
  // throws "React is not defined".
  esbuild: { jsx: "automatic" },
  // postcss.config.mjs is for Next (Tailwind); tests load no CSS.
  css: { postcss: { plugins: [] } },
});
