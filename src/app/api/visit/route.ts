import { NextRequest, NextResponse } from "next/server";

import { getApp } from "../../../server/app";
import { errorKind } from "../../../server/error-kind";
import { refuseCaller } from "../caller-check";

/**
 * The browser's visit events (docs/plan.md 4.1, 4.3): `enter` at the entry
 * click closes a session an earlier tab left open, retries the memory step
 * of earlier closes and answers with the cue for her greeting, or null when
 * she stays quiet; `leave`, sent on `pagehide`, closes this one.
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
  const event = (body as { event?: unknown } | null)?.event;
  if (event !== "enter" && event !== "leave") {
    return NextResponse.json(
      { error: 'event must be "enter" or "leave"' },
      { status: 400 },
    );
  }

  try {
    const { conversations, speaking } = getApp();
    if (event === "enter") {
      const cue = await speaking.enter();
      return NextResponse.json({ success: true, cue });
    }
    conversations.left();
  } catch (error) {
    console.error(`Failed to handle ${event}: ${errorKind(error)}`);
    return NextResponse.json({ error: "Failed to handle" }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
