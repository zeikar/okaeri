import { readFile, stat } from "node:fs/promises";

import { NextResponse, type NextRequest } from "next/server";

import { refuseForeignPage } from "./caller-check";

/**
 * A file from this machine (her model and room, the camera's face detector),
 * to her own page only. `what` names it in the log and the error.
 */
export async function serveFile(
  request: NextRequest,
  file: { path: string; type: string } | undefined,
  what: string,
): Promise<NextResponse> {
  const refusal = refuseForeignPage(request);
  if (refusal) return refusal;
  if (!file) {
    return NextResponse.json({ error: `No ${what} here` }, { status: 404 });
  }
  try {
    const { size, mtimeMs } = await stat(file.path);
    // Size and time together, matched exactly: a file swapped for one with
    // an older time (`cp -p`, an archive) is still a different file.
    const etag = `"${size}-${Math.floor(mtimeMs)}"`;
    const headers = {
      "Content-Type": file.type,
      // Edited in place, a file shows on the next load; unchanged, the
      // browser keeps its copy (the room is asked for twice, as the image
      // and as the mask its tint is cut to; the detector is 15 MB).
      "Cache-Control": "no-cache",
      ETag: etag,
      // An image or script request carries no Origin, so the caller check
      // can't stop another site's page from loading it; this does.
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
    };
    if (request.headers.get("if-none-match") === etag) {
      return new NextResponse(null, { status: 304, headers });
    }
    const body = await readFile(file.path);
    return new NextResponse(body, { headers });
  } catch (error) {
    console.error(`Failed to read the ${what}:`, error);
    return NextResponse.json(
      { error: `Failed to read the ${what}` },
      { status: 500 },
    );
  }
}
