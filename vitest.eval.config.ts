import { defineConfig, mergeConfig } from "vitest/config";

import base from "./vitest.config";

/** `pnpm eval` (eval/evaluate.ts): real model calls, so apart from `pnpm test`. */
export default mergeConfig(
  base,
  defineConfig({
    test: {
      include: ["eval/**/*.eval.ts"],
      // A scenario closes its earlier visits, then plays and is judged.
      testTimeout: 10 * 60_000,
      maxConcurrency: 4,
      // One set after the other: a local server answers one at a time.
      fileParallelism: false,
    },
  }),
);
