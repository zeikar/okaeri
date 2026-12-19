import type { NextRequest } from "next/server";

import { getCharacter } from "../../../../character";
import { serveCharacterFile } from "../serve-file";

/** The room drawn behind her, when her folder has one. */
export async function GET(request: NextRequest) {
  return serveCharacterFile(request, getCharacter().background, "background");
}
