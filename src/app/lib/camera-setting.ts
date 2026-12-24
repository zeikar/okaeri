import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether the user turned the camera on, kept in the page's storage: the
 * camera is this machine's, and the setting goes with it, not with her memory.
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
  // Another page turning it on or off, should there be one: this event never
  // fires in the page that made the change.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useCameraSetting(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, read);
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
