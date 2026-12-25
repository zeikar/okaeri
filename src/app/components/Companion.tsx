import type { Character } from "@charivo/core";
import { useCallback, useEffect, useRef, useState } from "react";

import { useCompanion } from "../hooks/useCompanion";
import { useCameraSetting } from "../lib/camera-setting";
import { MessageInput } from "./MessageInput";
import type { Weather } from "../../server/weather";
import { Scene, type Room } from "./Scene";
import { SettingsSheet } from "./SettingsSheet";
import { UpdateButton } from "./UpdateButton";

/**
 * The page itself: her, in her room at this hour, her line under her, the
 * message input and the settings sheet.
 */
export function Companion({
  character,
  room,
  configured,
}: {
  character: Character;
  room?: Room;
  /** Whether a model is chosen; until then she can't come in. */
  configured: boolean;
}) {
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const [camera, setCamera] = useCameraSetting();
  const companion = useCompanion({
    canvasContainerRef,
    character,
    configured,
    camera,
  });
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

      {/* Above the cover: what she remembers can be looked at while she
          isn't in. */}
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
        <div className="flex items-center gap-2">
          <UpdateButton />
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="rounded-full border border-white/30 bg-white/10 px-4 py-1.5 text-[13px] text-white/90 backdrop-blur-md transition-colors hover:border-white/55 hover:bg-white/20 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Settings
          </button>
        </div>
      </header>

      {!companion.entered && (
        // Until she comes in by herself. Loaded, she waits only for the page
        // to be looked at; with no model chosen, for the user to choose one.
        <div className="absolute inset-0 z-[25] flex items-center justify-center bg-ink/40 backdrop-blur-sm">
          {!configured ? (
            <div className="flex flex-col items-center gap-4 px-5 text-center">
              <p className="text-[15px] text-white/80">
                {character.name} needs a model to talk with.
              </p>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="rounded-full bg-white px-5 py-2 text-[14px] text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Choose a model
              </button>
            </div>
          ) : (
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
            className="min-h-[1.45em] max-w-2xl text-center font-serif text-[21px] leading-[1.45] text-balance wrap-anywhere break-keep [text-shadow:0_1px_16px_rgb(29_24_56/0.7)] sm:text-[25px]"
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
 * (a hidden window's timers run late); unset on the first render, before
 * the clock is read.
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
