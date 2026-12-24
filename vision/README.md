# vision

The model of the camera's face detector (docs/design.md 4.9), served by the
app at `/api/vision` along with MediaPipe's runtime from
`node_modules/@mediapipe/tasks-vision/wasm`, so the page fetches nothing
from elsewhere. The library's own usage logging to Google is blocked by the
app's `connect-src` policy (`src/main/protocol.ts`).

- `blaze_face_short_range.tflite`: MediaPipe's BlazeFace short-range face
  detector, float16, from
  `https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite`
  (sha256 `b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f`).
  By Google, under the Apache License 2.0; see its
  [model card](https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20(Short%20Range).pdf).
