import type { NextRequest } from "next/server";

import { getCharacter } from "../../../../character";
import { serveFile } from "../../serve-file";

/** The character's model, from its folder (characters/README.md). */
export async function GET(request: NextRequest) {
  return serveFile(
    request,
    { path: getCharacter().modelPath, type: "application/octet-stream" },
    "character's model",
  );
}
