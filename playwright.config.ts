import { defineConfig } from "@playwright/test";

/** `pnpm test:e2e`: the built app, against a stub model (e2e/stub-llm.ts). */
export default defineConfig({
  testDir: "./e2e",
  // One of her at a time: the specs share one app and its memory.
  workers: 1,
  timeout: 30_000,
  reporter: "list",
});
