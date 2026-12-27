/**
 * The routes her page calls, by method and path. Server-only.
 */
import { GET as background } from "../app/api/character/background/route";
import { GET as model } from "../app/api/character/model/route";
import { GET as character } from "../app/api/character/route";
import { POST as chat } from "../app/api/chat/route";
import { POST as face } from "../app/api/chat/face/route";
import { POST as settled } from "../app/api/chat/settled/route";
import { POST as memory } from "../app/api/memory/route";
import { POST as settings } from "../app/api/settings/route";
import { POST as tts } from "../app/api/tts/route";
import { GET as update, POST as installUpdate } from "../app/api/update/route";
import { GET as vision } from "../app/api/vision/[file]/route";
import { POST as visit } from "../app/api/visit/route";
import { GET as weather } from "../app/api/weather/route";

type Handler = (request: Request) => Promise<Response>;

const ROUTES = new Map<string, Handler>([
  ["GET /api/character", character],
  ["GET /api/character/background", background],
  ["GET /api/character/model", model],
  ["POST /api/chat", chat],
  ["POST /api/chat/face", face],
  ["POST /api/chat/settled", settled],
  ["POST /api/memory", memory],
  ["POST /api/settings", settings],
  ["POST /api/tts", tts],
  ["GET /api/update", update],
  ["POST /api/update", installUpdate],
  ["POST /api/visit", visit],
  ["GET /api/weather", weather],
]);

/**
 * The answer of the route the request is for, or null when there is none:
 * the modules the page imports from `src/app/api/` have addresses under
 * `/api/` too in dev, so the caller serves those as files.
 */
export function handleApi(request: Request): Promise<Response> | null {
  const { pathname } = new URL(request.url);
  if (request.method === "GET" && pathname.startsWith("/api/vision/")) {
    return vision(request);
  }
  return ROUTES.get(`${request.method} ${pathname}`)?.(request) ?? null;
}
