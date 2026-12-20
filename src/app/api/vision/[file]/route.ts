import { join } from "node:path";

import type { NextRequest } from "next/server";

import { serveFile } from "../../serve-file";

/**
 * What the camera's face detector loads (docs/design.md 4.9), served from
 * this machine so nothing is fetched from elsewhere: MediaPipe's runtime from
 * its package, and the model from vision/.
 */
const RUNTIME = join(
  process.cwd(),
  "node_modules",
  "@mediapipe",
  "tasks-vision",
  "wasm",
);
const FILES: Record<string, { path: string; type: string }> = {
  "vision_wasm_internal.js": {
    path: join(RUNTIME, "vision_wasm_internal.js"),
    type: "text/javascript",
  },
  "vision_wasm_internal.wasm": {
    path: join(RUNTIME, "vision_wasm_internal.wasm"),
    type: "application/wasm",
  },
  "blaze_face_short_range.tflite": {
    path: join(process.cwd(), "vision", "blaze_face_short_range.tflite"),
    type: "application/octet-stream",
  },
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  return serveFile(
    request,
    Object.hasOwn(FILES, file) ? FILES[file] : undefined,
    "face detector file",
  );
}
