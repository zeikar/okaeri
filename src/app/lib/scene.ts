// The light of the scene behind her at a time of day: the sky in her window
// and the tint over her room. Dawn and dusk follow the sun's hours where the
// user is when the weather says them; without a location they sit at fixed
// hours, a little early in summer and late in winter. Clouds grey the sky and
// dim the room, and rain, snow and fog are drawn in the sky.

import type { Sky, Weather } from "../../server/weather";

type Rgb = readonly [number, number, number];

/** The weather the scene needs, its sun's hours in local minutes. */
export interface SceneWeather {
  sky: Sky;
  sunrise: number;
  sunset: number;
}

export interface SceneLight {
  /** The sky's gradient, top to horizon, as CSS colors. */
  skyTop: string;
  skyBottom: string;
  /** Multiplied over her room: white leaves it as drawn. */
  roomTint: string;
  /** 0 to 1: how much the stars, the lamp's glow and the clouds show. */
  stars: number;
  lamp: number;
  clouds: number;
  cloudColor: string;
  /** What falls past the window, and how thick (0 to 1). */
  fall: "rain" | "snow" | null;
  fallStrength: number;
  /** 0 to 1: fog over the sky. */
  haze: number;
  /** Her brightness, as a CSS filter factor: the room's light falls on her. */
  her: number;
}

interface Light {
  skyTop: Rgb;
  skyBottom: Rgb;
  roomTint: Rgb;
  stars: number;
  lamp: number;
  her: number;
}

const NIGHT: Light = {
  skyTop: [11, 16, 48],
  skyBottom: [37, 43, 92],
  roomTint: [74, 83, 144],
  stars: 1,
  lamp: 1,
  her: 0.82,
};
const DAY: Light = {
  skyTop: [125, 178, 236],
  skyBottom: [207, 228, 246],
  roomTint: [255, 255, 255],
  stars: 0,
  lamp: 0,
  her: 1,
};
const DAWN: Light = {
  skyTop: [45, 58, 120],
  skyBottom: [232, 169, 160],
  roomTint: [150, 140, 185],
  stars: 0.3,
  lamp: 0.6,
  her: 0.88,
};
const SUNRISE: Light = {
  skyTop: [111, 154, 216],
  skyBottom: [246, 209, 176],
  roomTint: [240, 222, 214],
  stars: 0,
  lamp: 0,
  her: 0.97,
};
const GOLDEN: Light = {
  skyTop: [110, 134, 201],
  skyBottom: [247, 194, 154],
  roomTint: [255, 226, 200],
  stars: 0,
  lamp: 0,
  her: 0.98,
};
const SUNSET: Light = {
  skyTop: [63, 62, 143],
  skyBottom: [240, 163, 154],
  roomTint: [233, 182, 176],
  stars: 0.1,
  lamp: 0.3,
  her: 0.93,
};
const BLUE_HOUR: Light = {
  skyTop: [26, 31, 77],
  skyBottom: [75, 74, 138],
  roomTint: [122, 128, 184],
  stars: 0.6,
  lamp: 0.9,
  her: 0.86,
};

const DAY_MINUTES = 24 * 60;
/** The sun's hours when the weather doesn't say them. */
export const DEFAULT_SUNRISE = 6 * 60 + 45;
export const DEFAULT_SUNSET = 18 * 60 + 15;

/** Each light, by minutes from sunrise or sunset. */
function keysFor(sunrise: number, sunset: number) {
  return [
    { at: 0, ...NIGHT },
    { at: sunrise - 120, ...NIGHT },
    { at: sunrise - 60, ...DAWN },
    { at: sunrise, ...SUNRISE },
    { at: sunrise + 75, ...DAY },
    { at: sunset - 135, ...DAY },
    { at: sunset - 60, ...GOLDEN },
    { at: sunset, ...SUNSET },
    { at: sunset + 60, ...BLUE_HOUR },
    { at: sunset + 120, ...NIGHT },
  ];
}

/** How much each sky clouds the light over (0 to 1). */
const OVERCAST: Record<Sky, number> = {
  clear: 0,
  "partly-cloudy": 0.3,
  cloudy: 0.85,
  fog: 0.9,
  drizzle: 0.75,
  rain: 0.9,
  snow: 0.8,
  storm: 1,
};

/**
 * The scene's light at `minutes` after local midnight, under `weather` when
 * it is known.
 */
export function sceneAt(
  minutes: number,
  weather: SceneWeather | null = null,
): SceneLight {
  const m = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const sunrise = weather?.sunrise ?? DEFAULT_SUNRISE;
  const sunset = weather?.sunset ?? DEFAULT_SUNSET;
  // A northern summer's dusk can run past midnight and its dawn start before
  // it: those keys are left out, and midnight's night joins the rest.
  let keys = keysFor(sunrise, sunset).filter(
    (k, i) => i === 0 || (k.at > 0 && k.at < DAY_MINUTES),
  );
  // A polar day or night, or a day too short for its dawn and dusk: the
  // fixed hours.
  if (
    sunset <= sunrise ||
    !keys.every((k, i) => i === 0 || k.at > keys[i - 1]!.at)
  ) {
    keys = keysFor(DEFAULT_SUNRISE, DEFAULT_SUNSET);
  }
  let i = keys.length - 1;
  while (keys[i]!.at > m) i--;
  const from = keys[i]!;
  const to = keys[i + 1] ?? { ...keys[0]!, at: DAY_MINUTES };
  const t = (m - from.at) / (to.at - from.at);
  const mix = (a: number, b: number) => a + (b - a) * t;
  const mixRgb = (a: Rgb, b: Rgb): Rgb =>
    [0, 1, 2].map((k) => mix(a[k]!, b[k]!)) as unknown as Rgb;
  const night = mix(from.stars, to.stars);

  const sky = weather?.sky ?? "clear";
  const overcast = OVERCAST[sky];
  const grey = (c: Rgb): Rgb => {
    const l = (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) * 0.9;
    return [0, 1, 2].map(
      (k) => c[k]! + (l - c[k]!) * overcast * 0.75,
    ) as unknown as Rgb;
  };
  const dim = (c: Rgb): Rgb =>
    c.map((v) => v * (1 - 0.18 * overcast)) as unknown as Rgb;

  return {
    skyTop: css(grey(mixRgb(from.skyTop, to.skyTop))),
    skyBottom: css(grey(mixRgb(from.skyBottom, to.skyBottom))),
    roomTint: css(dim(mixRgb(from.roomTint, to.roomTint))),
    stars: night * (1 - overcast),
    lamp: mix(from.lamp, to.lamp),
    clouds:
      sky === "partly-cloudy"
        ? 0.6
        : sky === "clear" || sky === "fog"
          ? 0
          : 0.35,
    cloudColor: css(
      [0, 1, 2].map(
        (k) => [255, 255, 255][k]! + ([92, 98, 130][k]! - 255) * night,
      ) as unknown as Rgb,
    ),
    fall:
      sky === "rain" || sky === "drizzle" || sky === "storm"
        ? "rain"
        : sky === "snow"
          ? "snow"
          : null,
    fallStrength: sky === "drizzle" ? 0.45 : sky === "storm" ? 1 : 0.75,
    haze: sky === "fog" ? 0.45 : 0,
    her: mix(from.her, to.her) * (1 - 0.06 * overcast),
  };
}

function css(c: Rgb): string {
  return `rgb(${c.map((v) => Math.round(v)).join(" ")})`;
}

/** The server's reading as the scene takes it, in this browser's hours. */
export function sceneWeatherOf(weather: Weather): SceneWeather {
  return {
    sky: weather.sky,
    sunrise: minutesOf(new Date(weather.sunrise)),
    sunset: minutesOf(new Date(weather.sunset)),
  };
}

/** Minutes after local midnight of `date`. */
export function minutesOf(date: Date): number {
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
}
