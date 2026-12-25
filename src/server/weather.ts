/**
 * The weather where the user is, from Open-Meteo (open-meteo.com, no key),
 * for the sky in her window and for her to know. Only with
 * `OKAERI_LOCATION` set: unset, nothing is sent anywhere. Server-only.
 */
import { host } from "./host";

/** What the sky is doing, coarse enough to draw. */
export type Sky =
  | "clear"
  | "partly-cloudy"
  | "cloudy"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "storm";

export interface Weather {
  sky: Sky;
  temperatureC: number;
  /**
   * Today's sunrise and sunset there, in epoch ms: the page turns them into
   * its own local minutes.
   */
  sunrise: number;
  sunset: number;
}

export interface Location {
  latitude: number;
  longitude: number;
}

/** How long a reading is used before it is asked for again. */
export const WEATHER_TTL_MS = 15 * 60_000;
/** A reading older than this is dropped when a refresh fails. */
export const WEATHER_STALE_MS = 2 * 60 * 60_000;
/** After a failed ask, how long until the next. */
export const WEATHER_RETRY_MS = 60_000;
/** A line waits at most this long for the first reading. */
const FETCH_TIMEOUT_MS = 4_000;

/**
 * `OKAERI_LOCATION`, "latitude,longitude"; null when unset. A value that
 * isn't one is an error, so a typo doesn't turn the weather off unseen.
 */
export function readLocation(
  env: Record<string, string | undefined> = host().env(),
): Location | null {
  const raw = env.OKAERI_LOCATION?.trim();
  if (!raw) return null;
  const parts = raw.split(",").map((p) => p.trim());
  const [latitude, longitude] = parts.map(Number);
  if (
    parts.length !== 2 ||
    parts.some((p) => p === "") ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude!) > 90 ||
    Math.abs(longitude!) > 180
  ) {
    throw new Error(
      `OKAERI_LOCATION must be "latitude,longitude" in degrees, such as "38.72,-9.14", not "${raw}"`,
    );
  }
  return { latitude: latitude!, longitude: longitude! };
}

/** The sky for a WMO weather code, as Open-Meteo reports it. */
export function skyOf(code: number): Sky {
  if (code <= 1) return "clear";
  if (code === 2) return "partly-cloudy";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloudy";
}

/** A forecast response, or an error naming what it lacked. */
export function parseForecast(json: unknown): Weather {
  const body = json as {
    current?: { temperature_2m?: unknown; weather_code?: unknown };
    daily?: { sunrise?: unknown[]; sunset?: unknown[] };
  };
  const temperature = body?.current?.temperature_2m;
  const code = body?.current?.weather_code;
  // Unix seconds (`timeformat=unixtime`).
  const sunrise = body?.daily?.sunrise?.[0];
  const sunset = body?.daily?.sunset?.[0];
  if (
    typeof temperature !== "number" ||
    typeof code !== "number" ||
    typeof sunrise !== "number" ||
    typeof sunset !== "number"
  ) {
    throw new Error("The forecast lacked the current weather or the sun");
  }
  return {
    sky: skyOf(code),
    temperatureC: temperature,
    sunrise: sunrise * 1000,
    sunset: sunset * 1000,
  };
}

const SKY_WORDS: Record<Sky, string> = {
  clear: "clear",
  "partly-cloudy": "partly cloudy",
  cloudy: "overcast",
  fog: "foggy",
  drizzle: "drizzling",
  rain: "raining",
  snow: "snowing",
  storm: "a thunderstorm",
};

/** The line her situation gets. */
export function weatherLine(weather: Weather): string {
  return `The current weather where they are: ${SKY_WORDS[weather.sky]}, ${Math.round(weather.temperatureC)}°C. Mention it only when it fits, not as small talk.`;
}

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

/**
 * The current reading, kept for `WEATHER_TTL_MS`. Asked again after that, it
 * answers with the reading it has and refreshes behind it. Only the first
 * ask is waited for, up to a few seconds: after a failure the answer is
 * null at once, and the next ask goes out a minute later, so a network that
 * hangs doesn't hold up every line. A failed refresh keeps the last reading
 * for a while, so a dropped connection doesn't clear the sky.
 */
export class WeatherSource {
  private reading: { weather: Weather; at: number } | null = null;
  private pending: Promise<void> | null = null;
  private askedAt = Number.NEGATIVE_INFINITY;
  private asks = 0;

  constructor(
    private readonly options: {
      location: Location;
      now: () => number;
      fetch?: Fetch;
    },
  ) {}

  async current(): Promise<Weather | null> {
    const now = this.options.now();
    const fresh = this.reading && now - this.reading.at < WEATHER_TTL_MS;
    if (!fresh && !this.pending && now - this.askedAt >= WEATHER_RETRY_MS) {
      this.askedAt = now;
      this.asks++;
      this.pending = this.fetchReading().finally(() => {
        this.pending = null;
      });
    }
    if (!this.reading && this.pending && this.asks === 1) await this.pending;
    if (!this.reading) return null;
    return this.options.now() - this.reading.at < WEATHER_STALE_MS
      ? this.reading.weather
      : null;
  }

  private async fetchReading(): Promise<void> {
    // To about a kilometre: plenty for the weather, and no more of where
    // they are than that leaves the machine.
    const latitude = this.options.location.latitude.toFixed(2);
    const longitude = this.options.location.longitude.toFixed(2);
    const url =
      "https://api.open-meteo.com/v1/forecast" +
      `?latitude=${latitude}&longitude=${longitude}` +
      "&current=temperature_2m,weather_code" +
      "&daily=sunrise,sunset&timezone=auto&timeformat=unixtime&forecast_days=1";
    try {
      const response = await (this.options.fetch ?? fetch)(url, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`Open-Meteo answered ${response.status}`);
      }
      this.reading = {
        weather: parseForecast(await response.json()),
        at: this.options.now(),
      };
    } catch (error) {
      console.error(
        `Failed to read the weather: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
}
