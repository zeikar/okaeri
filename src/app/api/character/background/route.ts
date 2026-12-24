import { getCharacter } from "../../../../character";
import { serveFile } from "../../serve-file";

/** The room drawn behind her, when her folder has one. */
export async function GET() {
  return serveFile(getCharacter().background, "character's background");
}
