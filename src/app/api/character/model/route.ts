import type { NextRequest } from "next/server";

import { getCharacter } from "../../../../character";
import { serveCharacterFile } from "../serve-file";

/** The character's model, from its folder (characters/README.md). */
export async function GET(request: NextRequest) {
  return serveCharacterFile(
    request,
    { path: getCharacter().modelPath, type: "application/octet-stream" },
    "model",
  );
}
