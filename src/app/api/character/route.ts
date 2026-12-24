import { getCharacter } from "../../../character";

/**
 * Who she is, for the page to draw and speak as: what Charivo is given, the
 * language she speaks and, when her folder has a room, where its lamp is.
 */
export async function GET() {
  try {
    const { character, language, background } = getCharacter();
    return Response.json({
      character,
      language,
      room: background && { lamp: background.lamp },
    });
  } catch (error) {
    console.error("Failed to read the character:", error);
    return Response.json(
      { error: "Failed to read the character" },
      { status: 500 },
    );
  }
}
