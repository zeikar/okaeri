import { defineConfig, type Plugin } from "vitest/config";

/**
 * vite-node 2.1.x strips the `node:` prefix from built-ins missing from Node's
 * legacy `builtinModules` list, which `sqlite` (Node 22.5+) is, so
 * `import "node:sqlite"` turns into an unresolvable bare `sqlite`. Next imports
 * it fine; this is a test-runner gap only. Drop once vitest resolves it.
 */
function nodeSqliteShim(): Plugin {
  const id = "\0node-sqlite-shim";
  return {
    name: "node-sqlite-shim",
    enforce: "pre",
    resolveId: (source) => (source === "sqlite" ? id : undefined),
    load: (source) =>
      source === id
        ? [
            `import { createRequire } from "node:module";`,
            `const sqlite = createRequire(import.meta.url)("node:sqlite");`,
            `export const DatabaseSync = sqlite.DatabaseSync;`,
            `export const StatementSync = sqlite.StatementSync;`,
          ].join("\n")
        : undefined,
  };
}

export default defineConfig({
  plugins: [nodeSqliteShim()],
  test: {
    globals: true,
    environment: "node",
  },
  // tsconfig says `jsx: "preserve"` because Next owns the transform and uses
  // the automatic runtime, so components never import React; without this,
  // esbuild falls back to the classic transform and every rendered component
  // throws "React is not defined".
  esbuild: { jsx: "automatic" },
  // postcss.config.mjs is for the page (Tailwind); tests load no CSS.
  css: { postcss: { plugins: [] } },
});
