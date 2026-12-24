/**
 * Her page's door into this process: `app://okaeri` serves the page, its
 * assets and `/api/*`, with no port open for anyone else to reach.
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { net, protocol } from "electron";

import { errorKind } from "../server/error-kind";
import { handleApi } from "../server/routes";
import { pageFile } from "./page-file";

const SCHEME = "app";
const HOST = "okaeri";
export const PAGE_URL = `${SCHEME}://${HOST}/`;

/** The built page, beside the built main process. */
const PAGE_DIR = join(__dirname, "../renderer");

/** Makes the scheme a secure origin like https; before `ready` only. */
export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
      },
    },
  ]);
}

export function handleScheme(): void {
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    if (url.host !== HOST) return new Response(null, { status: 404 });
    try {
      return await (handleApi(request) ?? servePage(url));
    } catch (error) {
      console.error(`Failed to answer ${url.pathname}: ${errorKind(error)}`);
      return new Response(null, { status: 500 });
    }
  });
}

/** The page and what it loads: from Vite in dev, else as it was built. */
async function servePage(url: URL): Promise<Response> {
  // Set by electron-vite in dev.
  const devServer = process.env.ELECTRON_RENDERER_URL;
  let response: Response;
  if (devServer) {
    // Without the page's headers, which net.fetch refuses some of; Vite needs
    // none of them.
    response = await net.fetch(
      new URL(url.pathname + url.search, devServer).href,
    );
  } else {
    const file = pageFile(PAGE_DIR, url.pathname);
    if (!file) return new Response(null, { status: 404 });
    response = await net.fetch(pathToFileURL(file).href);
  }
  if (!response.headers.get("content-type")?.startsWith("text/html")) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", contentSecurityPolicy(devServer));
  return new Response(response.body, { status: response.status, headers });
}

/**
 * The page talks to this process and nothing else: her model and the weather
 * are reached from here. A library in the page that phones home on its own
 * (MediaPipe's usage logging, docs/design.md 4.9) is stopped by this. data:
 * and blob: stay in the page (Iki reads her textures from data: URLs). In dev
 * Vite's client also talks to its server, for hot reload.
 */
function contentSecurityPolicy(devServer: string | undefined): string {
  const dev = devServer
    ? ` ${devServer} ${devServer.replace(/^http/, "ws")}`
    : "";
  return `connect-src 'self' data: blob:${dev}`;
}
