// Who may call is settled before a route is reached: they are served on
// app://okaeri alone, with no port open, to the one window, which loads her
// page and nothing else (src/main/renderer-trust.ts). What is left to check
// is that a POST carries what the routes read.

/** The response to refuse a POST with, or null when it may proceed. */
export function refuseCaller(request: Request): Response | null {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json\s*(;|$)/i.test(contentType)) {
    return Response.json(
      { error: "Content-Type must be application/json" },
      { status: 415 },
    );
  }
  return null;
}
