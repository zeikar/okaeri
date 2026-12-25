import type {
  BuiltInTTSManager,
  CharivoEventEmitter,
  TTSOptions,
} from "@charivo/core";
import { createTTSManager } from "@charivo/tts";

const ENDPOINT = "/api/tts";
/** Long enough for the model to load on a busy Mac. */
export const TRIAL_TIMEOUT_MS = 25_000;
/** How often to ask for her voice while it is being downloaded. */
export const RETRY_MS = 30_000;

/**
 * Her voice, for this page load. Until her own is downloaded, and if it
 * doesn't work, Web Speech, told her language (a BCP 47 tag) so the browser
 * picks a voice for it rather than for its own.
 */
export async function loadVoice(
  signal: AbortSignal,
  lang: string,
): Promise<BuiltInTTSManager> {
  const trial = await tryOwnVoice(signal);
  if (trial === "works") return ownVoice();
  const { createWebTTSPlayer } = await import("@charivo/tts/web");
  const web = createTTSManager(createWebTTSPlayer({ lang }));
  if (trial === "fails") return web;
  const voice = new ReplaceableVoice(web);
  void waitForOwnVoice(signal).then((own) => {
    if (own) voice.replaceWith(own);
  });
  return voice;
}

async function ownVoice(): Promise<BuiltInTTSManager> {
  const { createRemoteTTSPlayer } = await import("@charivo/tts/remote");
  return createTTSManager(
    createRemoteTTSPlayer({ apiEndpoint: ENDPOINT, streaming: true }),
  );
}

async function waitForOwnVoice(
  signal: AbortSignal,
): Promise<BuiltInTTSManager | null> {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    if (signal.aborted) return null;
    const trial = await tryOwnVoice(signal);
    if (signal.aborted || trial === "fails") return null;
    if (trial === "works") return ownVoice();
  }
}

/**
 * Speaks a short line to nobody: a voice that is all here may still fail to
 * load, and loading it now spares the first line the wait.
 */
async function tryOwnVoice(
  signal: AbortSignal,
): Promise<"works" | "downloading" | "fails"> {
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hi." }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(TRIAL_TIMEOUT_MS)]),
    });
    const audio = await response.arrayBuffer();
    if (response.ok && audio.byteLength > 0) return "works";
    if (response.status === 503) return "downloading";
    console.warn(`Her voice failed (${response.status}): using Web Speech`);
  } catch (error) {
    if (!signal.aborted) {
      console.warn("Her voice failed: using Web Speech", error);
    }
  }
  return "fails";
}

/** A voice another takes over from at the next line. */
class ReplaceableVoice implements BuiltInTTSManager {
  private next: BuiltInTTSManager | undefined;
  private emitter: CharivoEventEmitter | undefined;

  constructor(private current: BuiltInTTSManager) {}

  replaceWith(next: BuiltInTTSManager): void {
    this.next = next;
  }

  speak(text: string, options?: TTSOptions): Promise<void> {
    if (this.next) {
      const old = this.current;
      this.current = this.next;
      this.next = undefined;
      if (this.emitter) this.current.setEventEmitter(this.emitter);
      // Not waited for, so that a stop of the new line finds it started.
      old
        .stop()
        .then(() => old.dispose())
        .catch((error: unknown) =>
          console.error("Failed to put the old voice away:", error),
        );
    }
    return this.current.speak(text, options);
  }

  stop(): Promise<void> {
    return this.current.stop();
  }

  setVoice(voice: string): void {
    this.current.setVoice(voice);
  }

  isSupported(): boolean {
    return this.current.isSupported();
  }

  prepareAudio(): Promise<void> {
    return this.current.prepareAudio();
  }

  setEventEmitter(emitter: CharivoEventEmitter): void {
    this.emitter = emitter;
    this.current.setEventEmitter(emitter);
  }

  dispose(): Promise<void> {
    return this.current.dispose();
  }
}
