/** The memory screen's calls to `/api/memory` (docs/design.md 4.5). */
import type { MemoryView } from "./memory-view";

export type MemoryChange =
  | { op: "read" }
  | { op: "add"; text: string }
  | {
      op: "delete";
      kind: "item" | "thread" | "request" | "summary" | "conversation";
      id: string;
    }
  | { op: "retry"; id: string }
  | { op: "speak-first"; on: boolean };

/** Makes the change and answers with what the screen shows after it. */
export async function changeMemory(change: MemoryChange): Promise<MemoryView> {
  const response = await fetch("/api/memory", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(change),
  });
  const body = (await response.json().catch(() => ({}))) as {
    memory?: MemoryView;
    error?: unknown;
  };
  if (!response.ok || !body.memory) {
    throw new Error(
      typeof body.error === "string"
        ? body.error
        : `The memory screen answered ${response.status}`,
    );
  }
  return body.memory;
}
