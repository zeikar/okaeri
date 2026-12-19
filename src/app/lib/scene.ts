// The light of the scene behind her at a time of day: the sky in her window
// and the tint over her room. The page has no location, so dawn and dusk
// sit at fixed hours, a little early in summer and late in winter.

type Rgb = readonly [number, number, number];

export interface SceneLight {
  /** The sky's gradient, top to horizon, as CSS colors. */
  skyTop: string;
  skyBottom: string;
  /** Multiplied over her room: white leaves it as drawn. */
  roomTint: string;
  /** 0 to 1: how much the stars and the lamp's glow show. */
  stars: number;
  lamp: number;
  /** Her brightness, as a CSS filter factor: the room's light falls on her. */
  her: number;
}

interface Key {
  /** Minutes after midnight. */
  at: number;
  skyTop: Rgb;
  skyBottom: Rgb;
  roomTint: Rgb;
  stars: number;
  lamp: number;
  her: number;
}

const NIGHT = {
  skyTop: [11, 16, 48],
  skyBottom: [37, 43, 92],
  roomTint: [74, 83, 144],
  stars: 1,
  lamp: 1,
  her: 0.82,
} as const;
const DAY = {
  skyTop: [125, 178, 236],
  skyBottom: [207, 228, 246],
  roomTint: [255, 255, 255],
  stars: 0,
  lamp: 0,
  her: 1,
} as const;

const h = (hours: number, minutes = 0) => hours * 60 + minutes;

/** In order of `at`, from midnight to midnight; the last wraps to the first. */
const KEYS: readonly Key[] = [
  { at: h(0), ...NIGHT },
  { at: h(4, 45), ...NIGHT },
  {
    at: h(5, 45),
    skyTop: [45, 58, 120],
    skyBottom: [232, 169, 160],
    roomTint: [150, 140, 185],
    stars: 0.3,
    lamp: 0.6,
    her: 0.88,
  },
  {
    at: h(6, 45),
    skyTop: [111, 154, 216],
    skyBottom: [246, 209, 176],
    roomTint: [240, 222, 214],
    stars: 0,
    lamp: 0,
    her: 0.97,
  },
  { at: h(8), ...DAY },
  { at: h(16), ...DAY },
  {
    at: h(17, 15),
    skyTop: [110, 134, 201],
    skyBottom: [247, 194, 154],
    roomTint: [255, 226, 200],
    stars: 0,
    lamp: 0,
    her: 0.98,
  },
  {
    at: h(18, 15),
    skyTop: [63, 62, 143],
    skyBottom: [240, 163, 154],
    roomTint: [233, 182, 176],
    stars: 0.1,
    lamp: 0.3,
    her: 0.93,
  },
  {
    at: h(19, 15),
    skyTop: [26, 31, 77],
    skyBottom: [75, 74, 138],
    roomTint: [122, 128, 184],
    stars: 0.6,
    lamp: 0.9,
    her: 0.86,
  },
  { at: h(20, 15), ...NIGHT },
];

const DAY_MINUTES = 24 * 60;

/** The scene's light at `minutes` after midnight, local time. */
export function sceneAt(minutes: number): SceneLight {
  const m = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  let i = KEYS.length - 1;
  while (KEYS[i]!.at > m) i--;
  const from = KEYS[i]!;
  const to = KEYS[i + 1] ?? { ...KEYS[0]!, at: DAY_MINUTES };
  const t = (m - from.at) / (to.at - from.at);
  const mix = (a: number, b: number) => a + (b - a) * t;
  const color = (a: Rgb, b: Rgb) =>
    `rgb(${a.map((v, k) => Math.round(mix(v, b[k]!))).join(" ")})`;
  return {
    skyTop: color(from.skyTop, to.skyTop),
    skyBottom: color(from.skyBottom, to.skyBottom),
    roomTint: color(from.roomTint, to.roomTint),
    stars: mix(from.stars, to.stars),
    lamp: mix(from.lamp, to.lamp),
    her: mix(from.her, to.her),
  };
}

/** Minutes after local midnight of `date`. */
export function minutesOf(date: Date): number {
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
}
