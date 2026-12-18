"use client";

import { useRef } from "react";

import { MessageInput } from "./components/MessageInput";
import { useCompanion } from "./hooks/useCompanion";

export default function Home() {
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const companion = useCompanion({ canvasContainerRef });
  const loading = companion.status === "loading";

  return (
    <main className="mx-auto flex h-[100dvh] max-w-2xl flex-col gap-3 px-4 py-4">
      <section
        aria-label="Stage"
        className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-stone-200 bg-white"
      >
        {/* The hook puts the canvas in here; the Iki renderer fits her to
            this box. */}
        <div
          ref={canvasContainerRef}
          className="absolute inset-0 flex items-center justify-center"
        />

        {!companion.entered && (
          // The entry screen. Its click is the user gesture that unlocks audio,
          // so the first thing she says can be heard.
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-stone-50/80 backdrop-blur-sm">
            {companion.elsewhere && (
              <p className="text-[15px] text-stone-600">
                She&apos;s open in another tab.
              </p>
            )}
            <button
              type="button"
              className="rounded-full bg-stone-800 px-8 py-3 text-lg text-white disabled:bg-stone-300"
              disabled={loading}
              onClick={() => void companion.enter(companion.elsewhere)}
            >
              {loading
                ? "Loading…"
                : companion.elsewhere
                  ? "Open here"
                  : "ただいま"}
            </button>
          </div>
        )}

        {companion.error && (
          <p
            role="alert"
            className="absolute inset-x-3 top-3 z-20 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-red-700"
          >
            {companion.error}
          </p>
        )}

        {companion.entered && (
          <p
            aria-live="polite"
            className="absolute inset-x-3 bottom-3 z-20 min-h-6 text-center text-[15px] leading-relaxed text-stone-700"
          >
            {companion.status === "thinking" ? "…" : companion.caption}
          </p>
        )}
      </section>

      <MessageInput
        disabled={!companion.entered || loading}
        onSend={companion.send}
      />
    </main>
  );
}
