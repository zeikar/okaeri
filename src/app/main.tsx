import type { Character } from "@charivo/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { Companion } from "./components/Companion";
import type { Room } from "./components/Scene";
import "./globals.css";

const root = createRoot(document.getElementById("root")!);

try {
  const response = await fetch("/api/character");
  if (!response.ok) throw new Error(`/api/character: ${response.status}`);
  const { character, language, room } = (await response.json()) as {
    character: Character;
    language: string;
    room?: Room;
  };
  // Before she is drawn: her voice is picked by it.
  document.documentElement.lang = language;
  root.render(
    <StrictMode>
      <Companion character={character} room={room} />
    </StrictMode>,
  );
} catch (error) {
  console.error("Failed to load the character:", error);
  root.render(
    <p className="p-8 text-white">Her folder couldn&apos;t be read.</p>,
  );
}
