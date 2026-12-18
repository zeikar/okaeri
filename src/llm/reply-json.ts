/**
 * Reading JSON out of a model's reply, defensively: local models have no
 * guaranteed JSON mode (docs/plan.md 4.2), and wrap it in reasoning, a code
 * fence or prose.
 */

/**
 * The reply after its reasoning block (closed, or only its end, as some chat
 * templates open it in the prompt). Undefined when the reasoning was cut off
 * before its end, so the reply holds no answer.
 */
export function afterReasoning(reply: string): string | undefined {
  const lower = reply.toLowerCase();
  const thoughtEnd = lower.lastIndexOf("</think>");
  if (lower.lastIndexOf("<think>") > thoughtEnd) return undefined;
  return thoughtEnd === -1 ? reply : reply.slice(thoughtEnd + 8);
}

/**
 * Every balanced `{...}` or `[...]` in `text` that parses as JSON, in order.
 * A value that parses is yielded whole and not looked inside; prose in
 * brackets, or an unclosed bracket, is looked past.
 */
export function* jsonValues(text: string): Generator<unknown> {
  let from = 0;
  while (from < text.length) {
    const start = text.slice(from).search(/[[{]/);
    if (start === -1) return;
    const open = from + start;
    const close = balancedEnd(text, open);
    if (close === -1) {
      // An unclosed bracket in the prose: the JSON may still follow it.
      from = open + 1;
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.slice(open, close + 1));
    } catch {
      // Prose in brackets, not JSON: look inside it.
      from = open + 1;
      continue;
    }
    yield parsed;
    from = close + 1;
  }
}

/** Where the bracket opened at `open` closes, skipping strings; -1 if never. */
function balancedEnd(text: string, open: number): number {
  let depth = 0;
  let inString = false;
  for (let i = open; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (char === "\\") i += 1;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === "{" || char === "[") {
      depth += 1;
    } else if (char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Local time, which is the user's: the server runs on their machine.
 * `2026-12-18 Fri 09:30`.
 */
export function formatLocalTime(at: number): string {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, "0");
  const weekday = d.toLocaleDateString("en-US", { weekday: "short" });
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${weekday} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
