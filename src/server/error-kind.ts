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
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current instanceof Error; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^E[A-Z]{2,30}$/.test(code)) return code;
    current = current.cause;
  }
  return undefined;
}
