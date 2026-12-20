import { NextRequest, NextResponse } from "next/server";

import { getApp } from "../../../server/app";
import { errorKind } from "../../../server/error-kind";
import { tabIdOf } from "../../../server/lease";
import { refuseCaller } from "../caller-check";

/**
 * The browser's visit events (docs/design.md 3, 4.1, 4.3), each from one tab.
 *
 * - `claim`, at the entry, takes the lease (`takeOver` takes it from another
 *   tab) and answers whether this tab holds it; `renew`, every few seconds,
 *   keeps it, and answers the same.
 * - `enter`, after a claim, closes a session an earlier tab left open,
 *   retries the memory step of earlier closes and answers with the cue for
 *   her greeting, or null when she stays quiet. `return`, a tab visible
 *   again after a while, `back`, the user seen by the camera again after
 *   stepping away, and `silence`, the app open and quiet a while, answer the
 *   same way.
 * - `leave`, sent on `pagehide`, closes this visit's session and frees the
 *   lease.
 *
 * Only the lease holder is served; another tab gets 409, and its `leave`
 * changes nothing, so it can't close the session of the tab that took over.
 * Only `claim` takes the lease; the rest only keep it (lease.ts).
 */
const EVENTS = [
  "claim",
  "renew",
  "enter",
  "return",
  "back",
  "silence",
  "leave",
] as const;
type VisitEvent = (typeof EVENTS)[number];

export async function POST(request: NextRequest) {
  const refusal = refuseCaller(request);
  if (refusal) return refusal;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const fields = (body ?? {}) as Record<string, unknown>;
  const event = fields.event as VisitEvent;
  const tab = tabIdOf(fields.tab);
  if (!EVENTS.includes(event) || tab === null) {
    return NextResponse.json(
      { error: `Expected { event: ${EVENTS.join(" | ")}, tab }` },
      { status: 400 },
    );
  }

  try {
    const { conversations, speaking, lease } = getApp();
    if (event === "claim" || event === "renew") {
      const held =
        event === "claim"
          ? lease.take(tab, fields.takeOver === true)
          : lease.keep(tab);
      return NextResponse.json({ success: true, held });
    }
    if (event === "leave") {
      // Only the tab whose visit it is closes it; a leave never takes the lease.
      if (lease.isLast(tab)) {
        conversations.left();
        lease.release(tab);
      }
      return NextResponse.json({ success: true });
    }
    if (!lease.keep(tab)) {
      return NextResponse.json(
        { error: "Open in another tab", elsewhere: true },
        { status: 409 },
      );
    }
    const cue =
      event === "enter"
        ? await speaking.enter()
        : event === "return"
          ? await speaking.returned()
          : event === "back"
            ? await speaking.back()
            : speaking.silence();
    return NextResponse.json({ success: true, cue });
  } catch (error) {
    console.error(`Failed to handle ${event}: ${errorKind(error)}`);
    return NextResponse.json({ error: "Failed to handle" }, { status: 500 });
  }
}
