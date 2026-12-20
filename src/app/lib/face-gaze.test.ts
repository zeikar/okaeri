import { describe, expect, it } from "vitest";

import { createGazeSmoother, faceToGaze } from "./face-gaze";

describe("faceToGaze", () => {
  it("looks straight out for a face in the middle", () => {
    const gaze = faceToGaze(
      { originX: 140, originY: 100, width: 40, height: 40 },
      320,
      240,
    );
    expect(gaze.x).toBeCloseTo(0);
    expect(gaze.y).toBeCloseTo(0);
  });

  it("follows the user as a mirror would, y up", () => {
    // Left in the camera's frame is the user's right.
    const gaze = faceToGaze(
      { originX: 0, originY: 0, width: 80, height: 60 },
      320,
      240,
    );
    expect(gaze.x).toBeCloseTo(0.75);
    expect(gaze.y).toBeCloseTo(0.75);
  });

  it("stays in range, and straight out for a frame with no size", () => {
    expect(
      faceToGaze(
        { originX: -200, originY: 400, width: 10, height: 10 },
        320,
        240,
      ),
    ).toEqual({ x: 1, y: -1 });
    expect(
      faceToGaze({ originX: 1, originY: 1, width: 1, height: 1 }, 0, 0),
    ).toEqual({ x: 0, y: 0 });
  });
});

describe("createGazeSmoother", () => {
  it("starts at the first gaze and moves part of the way after", () => {
    const smooth = createGazeSmoother(0.5);
    expect(smooth({ x: 1, y: 0 })).toEqual({ x: 1, y: 0 });
    expect(smooth({ x: 0, y: 1 })).toEqual({ x: 0.5, y: 0.5 });
  });
});
