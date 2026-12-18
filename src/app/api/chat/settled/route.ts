import { NextRequest, NextResponse } from "next/server";

import { getApp } from "../../../../server/app";
import { errorKind } from "../../../../server/error-kind";
import { refuseCaller } from "../../caller-check";

const MAX_INPUT_ID_CHARS = 128;

/**
 * The browser reports how a turn settled: `heard` when her line played (in
 * full, or cut after playback began) or its speech failed after her caption
 * showed it (docs/plan.md 4.1). The reply text is the one /api/chat kept.
 */
export async function POST(request: NextRequest) {
  const refusal = refuseCaller(request);
  if (refusal) return refusal;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const { inputId, heard } = (body ?? {}) as Record<string, unknown>;
  if (
    typeof inputId !== "string" ||
    inputId.length === 0 ||
    inputId.length > MAX_INPUT_ID_CHARS ||
    typeof heard !== "boolean"
  ) {
    return NextResponse.json(
      { error: "Expected { inputId: string, heard: boolean }" },
      { status: 400 },
    );
  }

  try {
    const { conversations, speaking } = getApp();
    speaking.settled(inputId, conversations.settled(inputId, heard));
  } catch (error) {
    console.error(`Failed to write her line: ${errorKind(error)}`);
    return NextResponse.json({ error: "Failed to write" }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
