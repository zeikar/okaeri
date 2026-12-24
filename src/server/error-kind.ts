/**
 * What a route may log about an error. Its message and causes can carry a
 * provider's text, which can echo a key, or a user's words, so only its class
 * name and a system error code from its causes are logged.
 */
export function errorKind(error: unknown): string {
  return [errorName(error), systemErrorCode(error)].filter(Boolean).join(" ");
}

/** An error's class name, when it is one: never free text. */
function errorName(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  return /^[A-Za-z]{1,64}$/.test(error.name) ? error.name : undefined;
}

/** The first errno-style code (ECONNREFUSED) in an error's causes. */
function systemErrorCode(error: unknown): string | undefined {
  for (const { code } of withCauses(error)) {
    if (typeof code === "string" && /^E[A-Z]{2,30}$/.test(code)) return code;
  }
  return undefined;
}

/** The HTTP status the model's server answered with, if it did. */
export function upstreamStatus(error: unknown): number | undefined {
  for (const { status } of withCauses(error)) {
    if (typeof status === "number") return status;
  }
  return undefined;
}

function* withCauses(
  error: unknown,
): Generator<Error & { code?: unknown; status?: unknown }> {
  let current = error;
  for (let depth = 0; depth < 6 && current instanceof Error; depth++) {
    yield current;
    current = current.cause;
  }
}

/** System errors that mean the model's server isn't there, not that it failed. */
const UNREACHABLE_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

/** Answers that are about the key, the model's name or the account. */
const REFUSALS = new Map([
  [401, "The model's server refused the key. Check it in Settings."],
  [403, "The model's server refused the key. Check it in Settings."],
  // A base URL without its path answers this too.
  [
    404,
    "The model's server doesn't know that model, or the base URL is wrong. Check both in Settings.",
  ],
  [429, "The model's server has had too many requests, or no credit is left."],
]);

/**
 * What to tell the user when the model can't be used at all: a wrong setting,
 * no credit, or its server is down. Undefined for an error of the request's
 * own. A close that meets the first kind hasn't failed on its own content.
 */
export function modelProblem(error: unknown): string | undefined {
  if (error instanceof Error && error.name === "LLMConfigError") {
    return "The model isn't set up. Check it in Settings.";
  }
  const code = systemErrorCode(error);
  if (code !== undefined && UNREACHABLE_CODES.has(code)) {
    return "The model's server can't be reached. Is it running?";
  }
  return REFUSALS.get(upstreamStatus(error) ?? 0);
}
