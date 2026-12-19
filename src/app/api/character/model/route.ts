import { readFile } from "node:fs/promises";

import { NextResponse, type NextRequest } from "next/server";

import { getCharacter } from "../../../../character";
import { refuseForeignPage } from "../../caller-check";

/** The character's model, from its folder (characters/README.md). */
export async function GET(request: NextRequest) {
  const refusal = refuseForeignPage(request);
  if (refusal) return refusal;
  try {
    const model = await readFile(getCharacter().modelPath);
    return new NextResponse(model, {
      headers: {
        "Content-Type": "application/octet-stream",
        // Edited in place, a model shows on the next load.
        "Cache-Control": "no-cache",
      },
    });
  } catch (error) {
    console.error("Failed to read the character's model:", error);
    return NextResponse.json(
      { error: "Failed to read the character's model" },
      { status: 500 },
    );
  }
}
