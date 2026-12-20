"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether the user turned the camera on, kept in this browser: the camera
 * is this machine's, and the setting goes with it, not with her memory.
 */
const KEY = "okaeri.camera";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    // Storage blocked: the camera stays off.
    return false;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab turning it on or off.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useCameraSetting(): [boolean, (on: boolean) => void] {
  // Off on the server, so the page renders the same before it hydrates.
  const on = useSyncExternalStore(subscribe, read, () => false);
  const set = useCallback((next: boolean) => {
    try {
      if (next) localStorage.setItem(KEY, "on");
      else localStorage.removeItem(KEY);
    } catch (error) {
      console.error("Couldn't keep the camera setting:", error);
    }
    for (const listener of listeners) listener();
  }, []);
  return [on, set];
}
