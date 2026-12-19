import { describe, expect, it } from "vitest";

import { minutesOf, sceneAt, sceneWeatherOf } from "./scene";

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

describe("sceneAt under the weather", () => {
  const sun = { sunrise: 7 * 60 + 41, sunset: 17 * 60 + 16 };

  it("puts dusk at the sun's hours where the user is", () => {
    // Sunset is 17:16 there, so at 16:50 the lamp is coming on; at the
    // fixed hours it is still day.
    const there = sceneAt(16 * 60 + 50, { sky: "clear", ...sun });
    expect(there.lamp).toBeGreaterThan(0.1);
    expect(at(16, 50).lamp).toBe(0);
  });

  it("keeps a northern summer's late dusk, cut at midnight", () => {
    // Helsinki in June: sunrise 03:55, sunset 22:50.
    const june = { sky: "clear" as const, sunrise: 235, sunset: 1370 };
    expect(sceneAt(21 * 60, june).lamp).toBe(0);
    expect(sceneAt(22 * 60 + 50, june).lamp).toBeGreaterThan(0.2);
    expect(sceneAt(23 * 60 + 59, june).stars).toBeGreaterThan(0.6);
    expect(sceneAt(3 * 60, june).stars).toBeGreaterThan(0.2);
  });

  it("falls back to the fixed hours for a polar day or night", () => {
    // Open-Meteo answers midnight for both.
    const polar = { sky: "clear" as const, sunrise: 0, sunset: 0 };
    expect(sceneAt(12 * 60, polar)).toEqual(at(12));
    const short = { sky: "clear" as const, sunrise: 11 * 60, sunset: 13 * 60 };
    expect(sceneAt(12 * 60, short)).toEqual(at(12));
  });

  it("greys the sky, hides the stars and draws what falls", () => {
    const rain = sceneAt(23 * 60, { sky: "rain", ...sun });
    expect(rain.fall).toBe("rain");
    expect(rain.stars).toBeLessThan(0.2);
    expect(sceneAt(23 * 60, { sky: "snow", ...sun }).fall).toBe("snow");
    expect(sceneAt(12 * 60, { sky: "fog", ...sun }).haze).toBeGreaterThan(0);
    const overcast = sceneAt(12 * 60, { sky: "cloudy", ...sun });
    expect(overcast.skyTop).not.toBe(at(12).skyTop);
    expect(overcast.roomTint).not.toBe("rgb(255 255 255)");
    expect(sceneAt(12 * 60, { sky: "clear", ...sun }).fall).toBeNull();
  });
});

describe("sceneWeatherOf", () => {
  it("puts the sun's times in this browser's local minutes", () => {
    const sunrise = new Date(2026, 11, 19, 7, 41).getTime();
    const sunset = new Date(2026, 11, 19, 17, 16).getTime();
    expect(
      sceneWeatherOf({ sky: "rain", temperatureC: 1, sunrise, sunset }),
    ).toEqual({ sky: "rain", sunrise: 461, sunset: 1036 });
  });
});

describe("minutesOf", () => {
  it("counts local minutes since midnight", () => {
    expect(minutesOf(new Date(2026, 11, 19, 19, 40, 30))).toBe(19 * 60 + 40.5);
  });
});
