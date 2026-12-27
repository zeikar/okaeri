/**
 * The visit (docs/design.md 3): one page's time with her. There is one
 * window, and `App.visit` is the id of the page that last claimed her, or
 * nothing. The conversation routes serve only that page.
 *
 * The id is still needed with one window: a reload's new page can claim her
 * before the old one's last requests arrive, and a request can arrive after
 * its visit ended. Neither may open, close or write in a session.
 */
import type { App } from "./app";

const TAB_ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * The face being picked for her line (api/chat/face), among `App.chats`. A new
 * input ends it, as a local server that answers one request at a time is
 * wanted for her reply.
 */
export const FACE_CALL = "face";

/** A page's id as it makes it at load (a UUID), or null. */
export function tabIdOf(value: unknown): string | null {
  return typeof value === "string" && TAB_ID.test(value) ? value : null;
}

/**
 * The one place a visit ends, if there is one: stops the model on the lines
 * nobody will hear now and closes the session.
 */
export function endVisit(app: App): void {
  if (app.visit === null) return;
  // First, so a close that throws still leaves no page served.
  app.visit = null;
  for (const call of app.chats.values()) call.abort();
  app.conversations.left();
}
