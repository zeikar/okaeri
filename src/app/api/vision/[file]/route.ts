import { join } from "node:path";

import { host } from "../../../../server/host";
import { serveFile } from "../../serve-file";

/**
 * What the camera's face detector loads (docs/design.md 4.9), served from
 * this machine so nothing is fetched from elsewhere: MediaPipe's runtime from
 * its package, and the model from vision/.
 */
function files(): Record<string, { path: string; type: string }> {
  const { resourcesDir } = host();
  const runtime = join(
    resourcesDir,
    "node_modules",
    "@mediapipe",
    "tasks-vision",
    "wasm",
  );
  return {
    "vision_wasm_internal.js": {
      path: join(runtime, "vision_wasm_internal.js"),
      type: "text/javascript",
    },
    "vision_wasm_internal.wasm": {
      path: join(runtime, "vision_wasm_internal.wasm"),
      type: "application/wasm",
    },
    "blaze_face_short_range.tflite": {
      path: join(resourcesDir, "vision", "blaze_face_short_range.tflite"),
      type: "application/octet-stream",
    },
  };
}

export async function GET(request: Request) {
  // The [file] of this route, read off the address the handler is given.
  const { pathname } = new URL(request.url);
  const file = pathname.slice(pathname.lastIndexOf("/") + 1);
  const table = files();
  return serveFile(
    request,
    Object.hasOwn(table, file) ? table[file] : undefined,
    "face detector file",
  );
}
