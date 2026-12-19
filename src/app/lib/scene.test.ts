import { describe, expect, it } from "vitest";

import { minutesOf, sceneAt } from "./scene";

const at = (hours: number, minutes = 0) => sceneAt(hours * 60 + minutes);

describe("sceneAt", () => {
  it("leaves the room as drawn by day, with no stars or lamp", () => {
    const noon = at(12);
    expect(noon.roomTint).toBe("rgb(255 255 255)");
    expect(noon.stars).toBe(0);
    expect(noon.lamp).toBe(0);
    expect(noon.her).toBe(1);
  });

  it("darkens the room and lights the lamp at night", () => {
    const night = at(23);
    expect(night.stars).toBe(1);
    expect(night.lamp).toBe(1);
    expect(night.her).toBeLessThan(1);
    expect(night.roomTint).not.toBe("rgb(255 255 255)");
  });

  it("is the same night on both sides of midnight", () => {
    expect(at(23, 59)).toEqual(at(0, 1));
    expect(sceneAt(24 * 60)).toEqual(at(0));
    expect(sceneAt(-60)).toEqual(at(23));
  });

  it("moves through dusk a little at a time", () => {
    const before = at(18, 30);
    const after = at(18, 31);
    expect(after.lamp).toBeGreaterThan(before.lamp);
    expect(after.lamp - before.lamp).toBeLessThan(0.05);
    expect(at(18, 30).skyTop).not.toBe(at(12).skyTop);
  });
});

describe("minutesOf", () => {
  it("counts local minutes since midnight", () => {
    expect(minutesOf(new Date(2026, 11, 19, 19, 40, 30))).toBe(19 * 60 + 40.5);
  });
});
