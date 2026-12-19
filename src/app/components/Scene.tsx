"use client";

import {
  useCallback,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { minutesOf, sceneAt, sceneWeatherOf } from "../lib/scene";
import type { Weather } from "../../server/weather";

const BACKGROUND_URL = "/api/character/background";

/** Her room as the page knows it; the image comes from the route. */
export interface Room {
  /** The lamp, as fractions of the image's width and height. */
  lamp?: { x: number; y: number };
}

/**
 * The world behind her, back to front: the sky at the time of day, her room
 * (its window panes transparent, so the sky shows through) tinted by the
 * same hour, the lamp's glow at night, then `children`, her canvas, in the
 * room's light. Without a room the sky fills the page.
 */
export function Scene({
  room,
  now,
  weather,
  children,
}: {
  room?: Room;
  /** Where the user is, when `OKAERI_LOCATION` is set; else a clear sky. */
  weather: Weather | null;
  /** Unset until the page has mounted: the server doesn't know the hour. */
  now: Date | null;
  children: ReactNode;
}) {
  // The image's aspect, once it has loaded, so the room can cover the page
  // like `object-fit: cover` while the tint and the lamp stay on it.
  const [ratio, setRatio] = useState<number | null>(null);
  const [roomFailed, setRoomFailed] = useState(false);
  const measure = useCallback((img: HTMLImageElement | null) => {
    if (!img?.complete) return;
    if (img.naturalWidth && img.naturalHeight) {
      setRatio(img.naturalWidth / img.naturalHeight);
    } else {
      // Settled before the page hydrated, so onError never came.
      setRoomFailed(true);
    }
  }, []);
  const light = now
    ? sceneAt(minutesOf(now), weather && sceneWeatherOf(weather))
    : null;
  const showRoom = room && !roomFailed;

  return (
    <div className="absolute inset-0 overflow-hidden [container-type:size]">
      <div
        aria-hidden
        className={`absolute inset-0 transition-opacity duration-[1400ms] ease-out motion-reduce:transition-none ${
          light ? "opacity-100" : "opacity-0"
        }`}
      >
        <div
          className="absolute inset-0"
          style={
            light
              ? {
                  background: `linear-gradient(to bottom, ${light.skyTop}, ${light.skyBottom})`,
                }
              : undefined
          }
        />
        <div
          className="absolute inset-0"
          style={{ backgroundImage: STARS, opacity: light?.stars ?? 0 }}
        />
        {light && light.clouds > 0 && (
          <div
            className="absolute inset-0"
            style={{
              opacity: light.clouds,
              backgroundImage: CLOUDS.map(
                ([size, at]) =>
                  `radial-gradient(${size} at ${at}, ${light.cloudColor}, transparent 70%)`,
              ).join(", "),
            }}
          />
        )}
        {light?.fall && (
          <>
            {/* One tile taller than the page, moved down a tile each loop,
                so only the compositor works. */}
            <div
              className="absolute inset-x-0 -top-[160px] bottom-0 animate-[okaeri-fall-far_var(--fall-far)_linear_infinite] will-change-transform motion-reduce:animate-none"
              style={
                {
                  "--fall-far": light.fall === "rain" ? "0.75s" : "11s",
                  backgroundImage: FALL[light.fall].far,
                  backgroundSize: "160px 160px",
                  opacity: light.fallStrength * 0.7,
                } as CSSProperties
              }
            />
            <div
              className="absolute inset-x-0 -top-[240px] bottom-0 animate-[okaeri-fall-near_var(--fall-near)_linear_infinite] will-change-transform motion-reduce:animate-none"
              style={
                {
                  "--fall-near": light.fall === "rain" ? "0.55s" : "8s",
                  backgroundImage: FALL[light.fall].near,
                  backgroundSize: "240px 240px",
                  opacity: light.fallStrength,
                } as CSSProperties
              }
            />
          </>
        )}
        {light && light.haze > 0 && (
          <div
            className="absolute inset-0 bg-linear-to-t from-white to-white/40"
            style={{ opacity: light.haze }}
          />
        )}

        {showRoom && (
          <div
            className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 ${
              ratio ? "" : "opacity-0"
            }`}
            style={{
              width: ratio ? `max(100cqw, calc(100cqh * ${ratio}))` : "100%",
              aspectRatio: ratio ?? undefined,
            }}
          >
            {/* A plain img: the route serves it, and CSS sizes it to cover. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={BACKGROUND_URL}
              alt=""
              className="absolute inset-0 size-full"
              // An image that loaded before the page hydrated fires no load
              // event, so it is measured when it mounts as well.
              ref={measure}
              onLoad={(event) => measure(event.currentTarget)}
              onError={() => setRoomFailed(true)}
            />
            {/* The hour's light, on the room only: masked by the image, so
                the sky in the window keeps its own colour. */}
            <div
              className="absolute inset-0 mix-blend-multiply"
              style={{
                background: light?.roomTint,
                maskImage: `url(${BACKGROUND_URL})`,
                maskSize: "100% 100%",
                WebkitMaskImage: `url(${BACKGROUND_URL})`,
                WebkitMaskSize: "100% 100%",
              }}
            />
            {room.lamp && (
              <div
                className="absolute aspect-square w-[46%] -translate-x-1/2 -translate-y-1/2 mix-blend-screen"
                style={{
                  left: `${room.lamp.x * 100}%`,
                  top: `${room.lamp.y * 100}%`,
                  opacity: light?.lamp ?? 0,
                  background:
                    "radial-gradient(circle, rgb(255 200 140 / 0.75), rgb(255 170 110 / 0.28) 22%, rgb(255 160 110 / 0.08) 45%, transparent 68%)",
                }}
              />
            )}
          </div>
        )}
      </div>

      <div
        className="absolute inset-0"
        // No filter at full light: it costs a pass over her canvas each frame.
        style={
          light && light.her < 1
            ? { filter: `brightness(${light.her})` }
            : undefined
        }
      >
        {children}
      </div>
    </div>
  );
}

/** A fixed field of small stars in the upper sky, sized in pixels. */
const STARS = (() => {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const stars: string[] = [];
  for (let i = 0; i < 90; i++) {
    const x = (random() * 100).toFixed(2);
    const y = (random() * 62).toFixed(2);
    const size = random() < 0.15 ? 1.6 : 1;
    const alpha = (0.45 + random() * 0.55).toFixed(2);
    stars.push(
      `radial-gradient(${size}px ${size}px at ${x}% ${y}%, rgb(255 252 240 / ${alpha}), transparent)`,
    );
  }
  return stars.join(", ");
})();

/** Soft clouds in the upper sky: each one's size and where it sits. */
const CLOUDS = [
  ["34% 9%", "18% 16%"],
  ["26% 7%", "52% 9%"],
  ["40% 10%", "80% 24%"],
  ["22% 6%", "35% 38%"],
  ["30% 8%", "70% 47%"],
] as const;

/**
 * A tile of drops or flakes as an SVG data URL. The drops are straight: the
 * layer moves only down, a whole tile per loop.
 */
function fallTile(kind: "rain" | "snow", size: number, count: number): string {
  let seed = kind === "rain" ? 11 : 23;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const marks: string[] = [];
  for (let i = 0; i < count; i++) {
    // Each mark stays inside the tile, so none is cut at its edge.
    if (kind === "rain") {
      const length = size * (0.08 + random() * 0.06);
      const x = (1 + random() * (size - 2)).toFixed(1);
      const y = 1 + random() * (size - length - 2);
      marks.push(
        `<line x1='${x}' y1='${y.toFixed(1)}' x2='${x}' y2='${(y + length).toFixed(1)}' stroke='rgb(225,232,255)' stroke-opacity='${(0.35 + random() * 0.35).toFixed(2)}' stroke-width='1' stroke-linecap='round'/>`,
      );
    } else {
      const r = 0.8 + random() * (size / 110);
      const x = (r + random() * (size - 2 * r)).toFixed(1);
      const y = (r + random() * (size - 2 * r)).toFixed(1);
      marks.push(
        `<circle cx='${x}' cy='${y}' r='${r.toFixed(1)}' fill='white' fill-opacity='${(0.55 + random() * 0.4).toFixed(2)}'/>`,
      );
    }
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'>${marks.join("")}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const FALL = {
  rain: { near: fallTile("rain", 240, 26), far: fallTile("rain", 160, 30) },
  snow: { near: fallTile("snow", 240, 14), far: fallTile("snow", 160, 22) },
};
