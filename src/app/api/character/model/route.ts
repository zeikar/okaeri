import { getCharacter } from "../../../../character";
import { serveFile } from "../../serve-file";

/** The character's model, from its folder (characters/README.md). */
export async function GET() {
  return serveFile(
    { path: getCharacter().modelPath, type: "application/octet-stream" },
    "character's model",
  );
}
