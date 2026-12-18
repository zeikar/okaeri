import { NextRequest, NextResponse } from "next/server";

import { getApp } from "../../../server/app";
import { errorKind } from "../../../server/error-kind";
import {
  addItem,
  deleteConversation,
  deleteItem,
  deleteRequest,
  deleteSummary,
  deleteThread,
  OpenSessionError,
  readMemory,
  retrySession,
  setSpeakFirst,
} from "../../../server/memory-screen";
import { MAX_ITEM_CHARS } from "../../lib/memory-view";
import { refuseCaller } from "../caller-check";

const DELETABLE = {
  item: deleteItem,
  thread: deleteThread,
  request: deleteRequest,
  summary: deleteSummary,
  conversation: deleteConversation,
} as const;

/**
 * The memory screen (docs/plan.md 4.5). A POST, as every route here, so the
 * caller check covers reading too: what she remembers is the user's. Each
 * change answers with the screen's new contents.
 *
 * - `{op: "read"}`
 * - `{op: "add", text}`: a memory item
 * - `{op: "delete", kind, id}`: kind is item, thread, request, summary or
 *   conversation (a closed session's kept lines)
 * - `{op: "retry", id}`: a stuck session's memory step
 * - `{op: "speak-first", on}`
 *
 * Not tied to the lease: none of it is the visit's, and the session the
 * visit is in can't be deleted.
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
  const fields = (body ?? {}) as Record<string, unknown>;
  const change = parse(fields);
  if (typeof change === "string") {
    return NextResponse.json({ error: change }, { status: 400 });
  }

  try {
    const app = getApp();
    switch (change.op) {
      case "read":
        break;
      case "add":
        await addItem(app, change.text);
        break;
      case "delete":
        await DELETABLE[change.kind](app, change.id);
        break;
      case "retry":
        retrySession(app, change.id);
        break;
      case "speak-first":
        setSpeakFirst(app, change.on);
        break;
    }
    return NextResponse.json({ success: true, memory: await readMemory(app) });
  } catch (error) {
    if (error instanceof OpenSessionError) {
      return NextResponse.json(
        { error: "This conversation is still going on" },
        { status: 409 },
      );
    }
    console.error(
      `Failed the memory screen's ${change.op}: ${errorKind(error)}`,
    );
    return NextResponse.json({ error: "Failed to handle" }, { status: 500 });
  }
}

type Change =
  | { op: "read" }
  | { op: "add"; text: string }
  | { op: "delete"; kind: keyof typeof DELETABLE; id: string }
  | { op: "retry"; id: string }
  | { op: "speak-first"; on: boolean };

/** The change asked for, or what is wrong with it. */
function parse(fields: Record<string, unknown>): Change | string {
  const id =
    typeof fields.id === "string" && fields.id !== "" ? fields.id : null;
  switch (fields.op) {
    case "read":
      return { op: "read" };
    case "add": {
      const text = typeof fields.text === "string" ? fields.text.trim() : "";
      if (text === "") return "text is required";
      if (text.length > MAX_ITEM_CHARS) {
        return `text is at most ${MAX_ITEM_CHARS} characters`;
      }
      return { op: "add", text };
    }
    case "delete": {
      const kind = fields.kind;
      if (typeof kind !== "string" || !Object.hasOwn(DELETABLE, kind)) {
        return "kind is item, thread, request, summary or conversation";
      }
      if (id === null) return "id is required";
      return { op: "delete", kind: kind as keyof typeof DELETABLE, id };
    }
    case "retry":
      return id === null ? "id is required" : { op: "retry", id };
    case "speak-first":
      return typeof fields.on === "boolean"
        ? { op: "speak-first", on: fields.on }
        : "on must be true or false";
    default:
      return "op is read, add, delete, retry or speak-first";
  }
}
