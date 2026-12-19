import { NextResponse, type NextRequest } from "next/server";

// The routes are unauthenticated and the app is loopback-only, so a page on
// another origin must not be able to drive them from the user's browser. A
// non-browser caller sends no Origin, and a JSON content type cannot be sent
// cross-origin without a preflight, which no route here answers. The Host
// check refuses a page that rebinds its own domain name to 127.0.0.1.
const ALLOWED_HOSTS = new Set(["127.0.0.1:3003", "localhost:3003"]);
const ALLOWED_ORIGINS = new Set(
  [...ALLOWED_HOSTS].map((host) => `http://${host}`),
);

/** The response to refuse a POST with, or null when the caller may proceed. */
export function refuseCaller(request: NextRequest): NextResponse | null {
  const refusal = refuseForeignPage(request);
  if (refusal) return refusal;
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json\s*(;|$)/i.test(contentType)) {
    return NextResponse.json(
      { error: "Content-Type must be application/json" },
      { status: 415 },
    );
  }
  return null;
}

/**
 * The response to refuse a GET with, or null: the Host and Origin checks
 * alone, since a GET has no body and changes nothing.
 */
export function refuseForeignPage(request: NextRequest): NextResponse | null {
  const host = request.headers.get("host");
  if (host !== null && !ALLOWED_HOSTS.has(host)) {
    return NextResponse.json({ error: "Forbidden host" }, { status: 403 });
  }
  const origin = request.headers.get("origin");
  if (origin !== null && !ALLOWED_ORIGINS.has(origin)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }
  return null;
}
