import { readFile } from "node:fs/promises";

/**
 * A file from this machine (her model and room, the camera's face detector).
 * `what` names it in the log and the error.
 */
export async function serveFile(
  file: { path: string; type: string } | undefined,
  what: string,
): Promise<Response> {
  if (!file) {
    return Response.json({ error: `No ${what} here` }, { status: 404 });
  }
  try {
    return new Response(await readFile(file.path), {
      headers: {
        "Content-Type": file.type,
        // Edited in place, a file shows on the next load.
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error(`Failed to read the ${what}:`, error);
    return Response.json(
      { error: `Failed to read the ${what}` },
      { status: 500 },
    );
  }
}
