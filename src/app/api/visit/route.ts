import { getApp } from "../../../server/app";
import { errorKind } from "../../../server/error-kind";
import { endVisit, tabIdOf } from "../../../server/visit";
import { refuseCaller } from "../caller-check";

/**
 * The page's visit events (docs/design.md 3, 4.1, 4.3).
 *
 * - `claim`, at the entry, makes this page the visit, in place of any other:
 *   the newest page is the one the user is looking at.
 * - `enter`, after a claim, closes a session an earlier page left open,
 *   retries the memory step of earlier closes and answers with the cue for
 *   her greeting, or null when she stays quiet. `return`, a window visible
 *   again after a while, `back`, the user seen by the camera again after
 *   stepping away, and `silence`, the app open and quiet a while, answer the
 *   same way.
 * - `leave`, sent on `pagehide`, ends the visit (visit.ts).
 *
 * Only `claim` starts a visit. A page that isn't the visit gets 409, and its
 * `leave` changes nothing, so a page a reload replaced can't end the visit
 * of the one that replaced it.
 */
const EVENTS = [
  "claim",
  "enter",
  "return",
  "back",
  "silence",
  "leave",
] as const;
type VisitEvent = (typeof EVENTS)[number];

export async function POST(request: Request) {
  const refusal = refuseCaller(request);
  if (refusal) return refusal;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const fields = (body ?? {}) as Record<string, unknown>;
  const event = fields.event as VisitEvent;
  const tab = tabIdOf(fields.tab);
  if (!EVENTS.includes(event) || tab === null) {
    return Response.json(
      { error: `Expected { event: ${EVENTS.join(" | ")}, tab }` },
      { status: 400 },
    );
  }

  try {
    const app = getApp();
    if (event === "claim") {
      app.visit = tab;
      return Response.json({ success: true });
    }
    const isVisit = () => app.visit === tab;
    if (event === "leave") {
      if (isVisit()) endVisit(app);
      return Response.json({ success: true });
    }
    if (!isVisit()) {
      return Response.json(
        { error: "This page is not the visit" },
        { status: 409 },
      );
    }
    const { speaking } = app;
    const cue =
      event === "enter"
        ? await speaking.enter(isVisit)
        : event === "return"
          ? await speaking.returned(isVisit)
          : event === "back"
            ? await speaking.back(isVisit)
            : speaking.silence();
    return Response.json({ success: true, cue });
  } catch (error) {
    console.error(`Failed to handle ${event}: ${errorKind(error)}`);
    return Response.json({ error: "Failed to handle" }, { status: 500 });
  }
}
