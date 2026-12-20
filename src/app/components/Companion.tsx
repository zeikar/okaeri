"use client";

import type { Character } from "@charivo/core";
import { useCallback, useEffect, useRef, useState } from "react";

import { useCompanion } from "../hooks/useCompanion";
import { useCameraSetting } from "../lib/camera-setting";
import { MessageInput } from "./MessageInput";
import type { Weather } from "../../server/weather";
import { Scene, type Room } from "./Scene";
import { SettingsSheet } from "./SettingsSheet";

/**
 * The page itself: her, in her room at this hour, her line under her, the
 * message input and the settings sheet.
 */
export function Companion({
  character: given,
  room,
}: {
  character: Character;
  room?: Room;
}) {
  // The server hands over a new object at each render of the page (a dev
  // reload of a module it imports), and the stage is rebuilt for a new one:
  // the same character, in a new object, keeps the one there is.
  const [character, setCharacter] = useState(given);
  if (given !== character && !sameCharacter(given, character)) {
    setCharacter(given);
  }
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const [camera, setCamera] = useCameraSetting();
  const companion = useCompanion({ canvasContainerRef, character, camera });
  const loading = companion.status === "loading";
  const [settingsOpen, setSettingsOpen] = useState(false);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const now = useNow();
  const weather = useWeather();

  return (
    <main className="relative h-[100dvh] overflow-hidden text-white">
      <Scene room={room} now={now} weather={weather}>
        {/* The hook puts the canvas in here, and the Iki renderer fits her
            to this box: square like the models, standing on the bottom edge
            so a bust never ends mid-page, with some room above her head. */}
        <div
          ref={canvasContainerRef}
          className="absolute bottom-0 left-1/2 aspect-square h-[min(91cqh,130cqw)] -translate-x-1/2"
        />
      </Scene>

      {/* Shades that keep the words legible on a bright day's wall. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 z-10 h-36 bg-linear-to-b from-ink/60 via-ink/25 to-transparent"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[50%] bg-linear-to-t from-ink/85 via-ink/50 to-transparent"
      />

      {/* Above the cover: what she remembers can be looked at while she is
          open in another tab. */}
      <header className="absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-4 px-5 pt-4 sm:px-8 sm:pt-6">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 [text-shadow:0_1px_10px_rgb(29_24_56/0.45)]">
          <h1 className="font-serif text-[26px] leading-none">okaeri</h1>
          {now && (
            <time
              dateTime={now.toISOString()}
              className="text-[13px] text-white"
            >
              {formatNow(now)}
            </time>
          )}
        </div>
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="rounded-full border border-white/30 bg-white/10 px-4 py-1.5 text-[13px] text-white/90 backdrop-blur-md transition-colors hover:border-white/55 hover:bg-white/20 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Settings
        </button>
      </header>

      {!companion.entered && (
        // Until she comes in by herself: loading, or open in another tab.
        <div className="absolute inset-0 z-[25] flex flex-col items-center justify-center gap-4 bg-ink/40 backdrop-blur-sm">
          {companion.elsewhere ? (
            <>
              <p className="text-[15px] text-white/85">
                {character.name} is open in another tab.
              </p>
              <button
                type="button"
                className="rounded-full bg-white px-7 py-2.5 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                onClick={() => void companion.enter(true)}
              >
                Open here
              </button>
            </>
          ) : (
            // Loaded, she waits only for the page to be looked at.
            loading && (
              <p className="text-[15px] text-white/80">
                {companion.error ? "Reload to try again." : "Loading…"}
              </p>
            )
          )}
        </div>
      )}

      {companion.error && (
        <div className="absolute inset-x-0 top-20 z-30 mx-auto max-w-xl px-5">
          <p
            role="alert"
            className="rounded-2xl border border-red-300/40 bg-red-950/60 px-4 py-3 text-[13px] leading-relaxed text-red-50 backdrop-blur-md"
          >
            {companion.error}
          </p>
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-5 px-5 pb-6 sm:pb-9">
        {companion.entered && (
          <p
            aria-live="polite"
            className="min-h-[1.45em] max-w-2xl text-center font-serif text-[21px] leading-[1.45] text-balance [text-shadow:0_1px_16px_rgb(29_24_56/0.7)] sm:text-[25px]"
          >
            {companion.status === "thinking" ? "…" : companion.caption}
          </p>
        )}
        <MessageInput
          name={character.name}
          disabled={!companion.entered || loading}
          onSend={companion.send}
          onTyping={companion.setTyping}
        />
      </div>

      <SettingsSheet
        name={character.name}
        open={settingsOpen}
        onClose={closeSettings}
        camera={{ on: camera, status: companion.camera, set: setCamera }}
      />
    </main>
  );
}

/**
 * The time, updated as each minute turns and when the page is looked at again
 * (a background tab's timers run late); unset on the server and the first
 * render, which don't know the user's hour.
 */
function useNow(): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const date = new Date();
      setNow(date);
      clearTimeout(timer);
      timer = setTimeout(tick, 60_000 - (date.getTime() % 60_000) + 50);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return now;
}

/**
 * How often the page asks for the weather: the server's own reading is kept
 * 15 minutes, and asking at a third of that keeps the sky within half an hour
 * of the weather outside.
 */
const WEATHER_POLL_MS = 5 * 60_000;

/**
 * The weather where the user is, from the server: null without a location,
 * and the last reading kept through a failed ask.
 */
function useWeather(): Weather | null {
  const [weather, setWeather] = useState<Weather | null>(null);
  useEffect(() => {
    let asked = 0;
    const ask = async () => {
      asked = Date.now();
      try {
        const response = await fetch("/api/weather");
        if (!response.ok) return;
        const body = (await response.json()) as { weather: Weather | null };
        setWeather(body.weather);
      } catch {
        // Offline or restarting: the sky keeps the last reading.
      }
    };
    const onVisible = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - asked >= WEATHER_POLL_MS
      ) {
        void ask();
      }
    };
    void ask();
    const timer = setInterval(() => void ask(), WEATHER_POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return weather;
}

/** In the user's own locale: the clock is theirs, whatever she speaks. */
function formatNow(now: Date): string {
  return now.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function sameCharacter(a: Character, b: Character): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
