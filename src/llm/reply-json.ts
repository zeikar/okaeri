/**
 * Reading JSON out of a model's reply, defensively: local models have no
 * guaranteed JSON mode (docs/design.md 4.2), and wrap it in reasoning, a code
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
 * brackets, or an unclosed bracket, is looked past. A span that fails to
 * parse is tried once more with its stray quotes escaped: a model without a
 * JSON mode copies a quoted word into a string as it is, and an inch mark
 * leaves a quote unpaired.
 */
export function* jsonValues(text: string): Generator<unknown> {
  let from = 0;
  while (from < text.length) {
    const start = text.slice(from).search(/[[{]/);
    if (start === -1) return;
    const open = from + start;
    const close = balancedEnd(text, open);
    if (close !== -1) {
      const parsed = tryParse(text.slice(open, close + 1));
      if (parsed.ok) {
        yield parsed.value;
        from = close + 1;
        continue;
      }
    }
    // An unpaired quote also throws off where the brackets close, so the
    // repair finds the end itself.
    const repaired = repairedSpan(text, open);
    const parsed = repaired ? tryParse(repaired.json) : undefined;
    if (repaired && parsed?.ok) {
      yield parsed.value;
      from = repaired.end + 1;
      continue;
    }
    // Prose in brackets, or an unclosed bracket: the JSON may be inside or
    // after it.
    from = open + 1;
  }
}

function tryParse(json: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(json) };
  } catch {
    return { ok: false };
  }
}

/**
 * The balanced span from the bracket at `open`, with each quote inside a
 * string escaped unless it can end the string, and where the span ends in
 * `text`; undefined when it never closes.
 */
function repairedSpan(
  text: string,
  open: number,
): { json: string; end: number } | undefined {
  let json = "";
  let depth = 0;
  let inString = false;
  for (let i = open; i < text.length; i++) {
    const char = text[i]!;
    if (inString) {
      if (char === "\\") {
        json += char + (text[i + 1] ?? "");
        i += 1;
      } else if (char === '"' && !endsString(text, i + 1)) {
        json += '\\"';
      } else {
        if (char === '"') inString = false;
        json += char;
      }
      continue;
    }
    json += char;
    if (char === '"') {
      inString = true;
    } else if (char === "{" || char === "[") {
      depth += 1;
    } else if (char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return { json, end: i };
    }
  }
  return undefined;
}

/**
 * Whether a quote whose next character is at `from` can end a string: what
 * follows is `:` `}` `]`, the end, or a comma and then the start of a value
 * or key. `"Max", short for` is a quoted word; `"Max", "Rex"` two strings.
 */
function endsString(text: string, from: number): boolean {
  const next = nextNonSpace(text, from);
  if (next === -1) return true;
  const char = text[next]!;
  if (":}]".includes(char)) return true;
  if (char !== ",") return false;
  const after = nextNonSpace(text, next + 1);
  if (after === -1 || '"{[]}'.includes(text[after]!)) return true;
  // A bare value only when it is whole: `, then left` is prose.
  return /^(?:true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*[,}\]]/.test(
    text.slice(after, after + 40),
  );
}

function nextNonSpace(text: string, from: number): number {
  for (let i = from; i < text.length; i++) {
    if (!/\s/.test(text[i]!)) return i;
  }
  return -1;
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
