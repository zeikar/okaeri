"use client";

import { useEffect, useRef, useState } from "react";
import type { GazeCoordinates } from "@charivo/core";
// A type only: MediaPipe itself loads when the camera is first turned on.
import type { FaceDetector } from "@mediapipe/tasks-vision";

import { createGazeSmoother, faceToGaze } from "../lib/face-gaze";

/**
 * The camera, for where the user is (docs/design.md 4.9). Its frames go to a
 * face detector in this page and nowhere else; the detector's runtime and
 * model come from this server (`/api/vision`), not from the network.
 */
export type CameraStatus =
  | "off"
  | "starting"
  | "on"
  | "denied"
  | "unavailable"
  | "failed";

/** About 15 detections a second, enough for her eyes. */
const DETECT_EVERY_MS = 66;
/** A face missed this long is gone, not a blink of the detector. */
const LOST_AFTER_MS = 1_000;

/**
 * The detector, made once and kept for the page: hiding the tab or turning
 * the camera off stops the camera, not the 15 MB runtime and its GPU
 * context, which would be built anew each time. A failed load is tried again
 * the next time.
 */
let detectorPromise: Promise<FaceDetector> | null = null;
function getDetector(): Promise<FaceDetector> {
  detectorPromise ??= loadDetector().catch((error: unknown) => {
    detectorPromise = null;
    throw error;
  });
  return detectorPromise;
}

async function loadDetector(): Promise<FaceDetector> {
  const { FilesetResolver, FaceDetector } = await import(
    "@mediapipe/tasks-vision"
  );
  const files = await FilesetResolver.forVisionTasks("/api/vision");
  const make = (delegate: "GPU" | "CPU") =>
    FaceDetector.createFromOptions(files, {
      baseOptions: {
        modelAssetPath: "/api/vision/blaze_face_short_range.tflite",
        delegate,
      },
      runningMode: "VIDEO",
    });
  // Not every browser gives it the GPU.
  return make("GPU").catch(() => make("CPU"));
}

/**
 * While `enabled`, watches for the user's face: `onFace` gets where it is,
 * smoothed, on every detection that finds one, and `null` once when it has
 * been gone LOST_AFTER_MS. Off, the camera is released and `onFace` is not
 * called; what was seen last is the caller's to forget. Callbacks may change
 * between renders without restarting it.
 */
export function useCamera({
  enabled,
  onFace,
}: {
  enabled: boolean;
  onFace(gaze: GazeCoordinates | null): void;
}): CameraStatus {
  const [status, setStatus] = useState<CameraStatus>("off");
  const onFaceRef = useRef(onFace);
  useEffect(() => {
    onFaceRef.current = onFace;
  }, [onFace]);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let frame = 0;

    const run = async () => {
      setStatus("starting");
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: 320, height: 240 },
          audio: false,
        });
      } catch (error) {
        if (!stopped) setStatus(statusOf(error));
        return;
      }
      // Turned off or hidden while the browser was asking: let it go again.
      if (stopped) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      // Never shown: the frames are only read.
      const video = document.createElement("video");
      video.playsInline = true;
      video.muted = true;
      video.srcObject = stream;
      let detector: FaceDetector;
      try {
        await video.play();
        detector = await getDetector();
        if (stopped) return;
      } catch (error) {
        if (stopped) return;
        console.error("The camera's face detector didn't start:", error);
        setStatus("failed");
        return;
      }
      setStatus("on");

      const smooth = createGazeSmoother();
      let lastDetect = 0;
      let missingSince: number | null = null;
      let present = false;
      const tick = () => {
        frame = requestAnimationFrame(tick);
        const now = performance.now();
        if (video.videoWidth === 0 || now - lastDetect < DETECT_EVERY_MS) {
          return;
        }
        lastDetect = now;
        let box;
        try {
          box = detector.detectForVideo(video, now).detections[0]?.boundingBox;
        } catch (error) {
          // A lost GPU context, say: stop, rather than throw 15 times a
          // second with the switch still saying on. The camera goes off,
          // and turning it on again makes a new detector.
          cancelAnimationFrame(frame);
          stream?.getTracks().forEach((track) => track.stop());
          detectorPromise = null;
          console.error("The camera's face detector stopped:", error);
          setStatus("failed");
          return;
        }
        if (box) {
          missingSince = null;
          present = true;
          onFaceRef.current(
            smooth(faceToGaze(box, video.videoWidth, video.videoHeight)),
          );
          return;
        }
        missingSince ??= now;
        if (present && now - missingSince >= LOST_AFTER_MS) {
          present = false;
          onFaceRef.current(null);
        }
      };
      frame = requestAnimationFrame(tick);
    };
    void run();

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      setStatus("off");
    };
  }, [enabled]);

  return status;
}

/** Why the camera didn't open, by the browser's error name. */
function statusOf(error: unknown): CameraStatus {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "unavailable";
  }
  console.error("The camera didn't open:", error);
  return "failed";
}
