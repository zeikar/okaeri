import { describe } from "vitest";

import { InMemoryMemory } from "./in-memory-memory";
import { memoryContract } from "./memory.contract";

describe("InMemoryMemory: the Memory contract", () => {
  memoryContract(() => new InMemoryMemory());
});
