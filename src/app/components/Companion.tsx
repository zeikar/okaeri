"use client";

import type { Character } from "@charivo/core";
import { useCallback, useRef, useState } from "react";

import { useCompanion } from "../hooks/useCompanion";
import { MemorySheet } from "./MemorySheet";
import { MessageInput } from "./MessageInput";

/** The page itself: her stage, the message input and the memory sheet. */
export function Companion({ character: given }: { character: Character }) {
  // The server hands over a new object at each render of the page (a dev
  // reload of a module it imports), and the stage is rebuilt for a new one:
  // the same character, in a new object, keeps the one there is.
  const [character, setCharacter] = useState(given);
  if (given !== character && !sameCharacter(given, character)) {
    setCharacter(given);
  }
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const companion = useCompanion({ canvasContainerRef, character });
  const loading = companion.status === "loading";
  const [memoryOpen, setMemoryOpen] = useState(false);
  const closeMemory = useCallback(() => setMemoryOpen(false), []);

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
          // Until she comes in by herself: loading, or open in another tab.
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-stone-50/80 backdrop-blur-sm">
            {companion.elsewhere ? (
              <>
                <p className="text-[15px] text-stone-600">
                  {character.name} is open in another tab.
                </p>
                <button
                  type="button"
                  className="rounded-full bg-stone-800 px-8 py-3 text-lg text-white"
                  onClick={() => void companion.enter(true)}
                >
                  Open here
                </button>
              </>
            ) : (
              // Loaded, she waits only for the page to be looked at.
              loading && (
                <p className="text-[15px] text-stone-500">
                  {companion.error ? "Reload to try again." : "Loading…"}
                </p>
              )
            )}
          </div>
        )}

        {/* Above the cover too: what she remembers can be looked at while
            she is open in another tab. */}
        <button
          type="button"
          onClick={() => setMemoryOpen(true)}
          className="absolute top-3 right-3 z-30 rounded-full border border-stone-200 bg-white/90 px-3.5 py-1.5 text-[13px] text-stone-600 hover:border-stone-300 hover:text-stone-800 focus-visible:outline-2 focus-visible:outline-stone-800"
        >
          Memory
        </button>

        {companion.error && (
          <p
            role="alert"
            className="absolute inset-x-3 top-14 z-20 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-red-700"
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

      <MemorySheet
        name={character.name}
        open={memoryOpen}
        onClose={closeMemory}
      />
    </main>
  );
}

function sameCharacter(a: Character, b: Character): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
