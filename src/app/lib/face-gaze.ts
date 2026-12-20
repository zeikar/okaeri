// From a face the camera found to where her eyes go, adapted from Charivo's
// examples/companion (lib/face-gaze.ts).
import type { GazeCoordinates } from "@charivo/core";

export interface FaceBox {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

/**
 * The face's centre in the camera's frame as a gaze, each axis -1 to 1, y
 * up. The camera sees the user mirrored, so x is turned around: a user who
 * moves to their left is looked at on her right, as a mirror would.
 */
export function faceToGaze(
  box: FaceBox,
  frameWidth: number,
  frameHeight: number,
): GazeCoordinates {
  if (frameWidth <= 0 || frameHeight <= 0) return { x: 0, y: 0 };
  const x = -(((box.originX + box.width / 2) / frameWidth) * 2 - 1);
  const y = -(((box.originY + box.height / 2) / frameHeight) * 2 - 1);
  return { x: clamp(x), y: clamp(y) };
}

/** Smooths a gaze over frames, so her eyes don't jitter with the detector. */
export function createGazeSmoother(
  alpha = 0.35,
): (next: GazeCoordinates) => GazeCoordinates {
  let last: GazeCoordinates | null = null;
  return (next) => {
    last =
      last === null
        ? next
        : {
            x: last.x + alpha * (next.x - last.x),
            y: last.y + alpha * (next.y - last.y),
          };
    return last;
  };
}

function clamp(value: number): number {
  return Math.max(-1, Math.min(1, value));
}
