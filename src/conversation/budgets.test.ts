import { describe, expect, it } from "vitest";

import { closeBudgets } from "./budgets";

describe("closeBudgets", () => {
  it.each([4_096, 8_192, 128_000])(
    "leaves room for the instructions and the reply in %i tokens",
    (context) => {
      const b = closeBudgets(context);
      expect(
        b.chunkTokens + b.factTokens + b.contextTokens,
      ).toBeLessThanOrEqual(context - 2_500);
      expect(b.partTokens + b.threadTokens).toBeLessThanOrEqual(
        context - 2_500,
      );
      expect(b.chunkTokens).toBeGreaterThan(500);
    },
  );
});
