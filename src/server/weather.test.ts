import { describe, expect, it, vi } from "vitest";

import {
  parseForecast,
  readLocation,
  skyOf,
  WEATHER_RETRY_MS,
  WEATHER_STALE_MS,
  WEATHER_TTL_MS,
  weatherLine,
  WeatherSource,
} from "./weather";

const FORECAST = {
  current: { temperature_2m: -1.4, weather_code: 61 },
  // Unix seconds: 2026-12-19 07:41 and 17:16 in Seoul.
  daily: { sunrise: [1797633660], sunset: [1797668160] },
};

describe("readLocation", () => {
  it("reads latitude,longitude, and nothing when unset", () => {
    expect(readLocation({})).toBeNull();
    expect(readLocation({ OKAERI_LOCATION: " " })).toBeNull();
    expect(readLocation({ OKAERI_LOCATION: "37.57, 126.98" })).toEqual({
      latitude: 37.57,
      longitude: 126.98,
    });
  });

  it("refuses a value that isn't a place", () => {
    for (const value of ["seoul", "37.5", "91,0", "0,181", "1,2,3", ",5"]) {
      expect(() => readLocation({ OKAERI_LOCATION: value })).toThrow(
        /OKAERI_LOCATION/,
      );
    }
  });
});

describe("parseForecast", () => {
  it("reads the sky, the temperature and the sun's hours", () => {
    expect(parseForecast(FORECAST)).toEqual({
      sky: "rain",
      temperatureC: -1.4,
      sunrise: 1797633660_000,
      sunset: 1797668160_000,
    });
  });

  it("refuses a response without them", () => {
    expect(() => parseForecast({})).toThrow();
    expect(() =>
      parseForecast({
        ...FORECAST,
        daily: { sunrise: ["2026-12-19T07:41"], sunset: [] },
      }),
    ).toThrow();
  });

  it("sorts WMO codes into skies", () => {
    expect([0, 2, 3, 45, 53, 81, 73, 95, 99].map(skyOf)).toEqual([
      "clear",
      "partly-cloudy",
      "cloudy",
      "fog",
      "drizzle",
      "rain",
      "snow",
      "storm",
      "storm",
    ]);
  });
});

describe("weatherLine", () => {
  it("tells her the weather, rounded", () => {
    expect(weatherLine(parseForecast(FORECAST))).toMatch(
      /^The weather where they are: raining, -1°C\./,
    );
  });
});

describe("WeatherSource", () => {
  const location = { latitude: 37.57, longitude: 126.98 };
  const ok = () =>
    Promise.resolve(new Response(JSON.stringify(FORECAST), { status: 200 }));

  it("waits for the first reading, then keeps it until it is due", async () => {
    let now = 0;
    const fetch = vi.fn((_url: string, _init: { signal: AbortSignal }) => ok());
    const source = new WeatherSource({ location, now: () => now, fetch });
    expect((await source.current())?.sky).toBe("rain");
    now = WEATHER_TTL_MS - 1;
    await source.current();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toContain(
      "latitude=37.57&longitude=126.98",
    );
  });

  it("answers with the old reading while a due one is fetched", async () => {
    let now = 0;
    const fetch = vi
      .fn()
      .mockImplementationOnce(ok)
      // The refresh never settles: the answer mustn't wait for it.
      .mockImplementationOnce(() => new Promise<Response>(() => {}));
    const source = new WeatherSource({ location, now: () => now, fetch });
    await source.current();
    now = WEATHER_TTL_MS;
    expect((await source.current())?.sky).toBe("rain");
    expect((await source.current())?.sky).toBe("rain");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps the last reading through a failure for a while, then drops it", async () => {
    let now = 0;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi
      .fn()
      .mockImplementationOnce(ok)
      .mockResolvedValue(new Response("", { status: 503 }));
    const source = new WeatherSource({ location, now: () => now, fetch });
    await source.current();
    now = WEATHER_TTL_MS;
    await source.current();
    await Promise.resolve();
    expect((await source.current())?.sky).toBe("rain");
    now = WEATHER_STALE_MS;
    expect(await source.current()).toBeNull();
    expect(errors).toHaveBeenCalledWith(expect.stringMatching(/503/));
    errors.mockRestore();
  });

  it("rounds where they are to about a kilometre", async () => {
    const fetch = vi.fn((_url: string, _init: { signal: AbortSignal }) => ok());
    await new WeatherSource({
      location: { latitude: 37.566535, longitude: 126.977969 },
      now: () => 0,
      fetch,
    }).current();
    expect(fetch.mock.calls[0]![0]).toContain(
      "latitude=37.57&longitude=126.98",
    );
  });

  it("waits only for the first ask, and asks again a minute after a failure", async () => {
    let now = 0;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(ok);
    const source = new WeatherSource({ location, now: () => now, fetch });
    expect(await source.current()).toBeNull();
    now = WEATHER_RETRY_MS - 1;
    expect(await source.current()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);

    now = WEATHER_RETRY_MS;
    // Asked again, but not waited for.
    expect(await source.current()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.waitFor(async () =>
      expect((await source.current())?.sky).toBe("rain"),
    );
    errors.mockRestore();
  });

  it("is null when the first reading fails", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const source = new WeatherSource({
      location,
      now: () => 0,
      fetch: () => Promise.reject(new Error("offline")),
    });
    expect(await source.current()).toBeNull();
    errors.mockRestore();
  });
});
