import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApp, type App } from "../../../server/app";
import { WeatherSource } from "../../../server/weather";

const holder: { app?: App } = {};
vi.mock("../../../server/app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/app")>()),
  getApp: () => holder.app!,
}));

const { GET } = await import("./route");

const get = (host = "127.0.0.1:3003") =>
  GET(
    new NextRequest("http://127.0.0.1:3003/api/weather", { headers: { host } }),
  );

afterEach(() => {
  holder.app?.db.close();
  holder.app = undefined;
});

describe("GET /api/weather", () => {
  it("is null without a location", async () => {
    holder.app = createApp({ databasePath: ":memory:" });
    expect(await (await get()).json()).toEqual({ weather: null });
  });

  it("answers with the reading when there is one", async () => {
    holder.app = createApp({
      databasePath: ":memory:",
      weather: new WeatherSource({
        location: { latitude: 0, longitude: 0 },
        now: () => 0,
        fetch: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({
                current: { temperature_2m: 20, weather_code: 0 },
                daily: { sunrise: [21600], sunset: [64800] },
              }),
            ),
          ),
      }),
    });
    expect(await (await get()).json()).toEqual({
      weather: {
        sky: "clear",
        temperatureC: 20,
        sunrise: 21_600_000,
        sunset: 64_800_000,
      },
    });
  });

  it("refuses a page on another host", async () => {
    holder.app = createApp({ databasePath: ":memory:" });
    expect((await get("evil.example:3003")).status).toBe(403);
  });
});
