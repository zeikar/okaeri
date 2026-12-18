import type { TTSManager } from "@charivo/core";

type Gated = Required<
  Pick<TTSManager, "prepareAudio" | "setEventEmitter" | "dispose">
> &
  TTSManager;

/**
 * Her voice, held shut until the page may play sound. A browser plays none
 * before the user's first click or key on the page, and she greets them
 * before that: until it opens, her lines show as captions only. Nothing
 * touches audio meanwhile, since Charivo makes its audio contexts on first
 * use and a context made before that gesture stays suspended (its lip-sync
 * one is never resumed).
 */
export function gateVoice(tts: Gated): Gated & { readonly open: boolean } {
  let open = false;
  return {
    get open() {
      return open;
    },
    speak: (text, options) =>
      open ? tts.speak(text, options) : Promise.resolve(),
    stop: () => tts.stop(),
    setVoice: (voice) => tts.setVoice(voice),
    isSupported: () => tts.isSupported(),
    // Call from a gesture handler, or where the page may already play.
    prepareAudio: () => {
      open = true;
      return tts.prepareAudio();
    },
    setEventEmitter: (emitter) => tts.setEventEmitter(emitter),
    dispose: () => tts.dispose(),
  };
}

/**
 * Whether this page may play sound outside a gesture: Chrome after one was
 * made, or a shell that allows it (Electron with `autoplayPolicy:
 * "no-user-gesture-required"`). Chrome has no way to ask, so a throwaway
 * audio context is made and its state read. A gesture made before isn't
 * enough by itself: Safari plays only inside one, and its probe says so.
 */
export function mayPlayAudio(): boolean {
  const ask = (
    navigator as { getAutoplayPolicy?: (type: "audiocontext") => string }
  ).getAutoplayPolicy;
  if (ask) return ask.call(navigator, "audiocontext") === "allowed";
  const Context =
    window.AudioContext ??
    (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return false;
  let probe: AudioContext;
  try {
    probe = new Context();
  } catch (probeError) {
    console.warn("Can't tell whether sound may play:", probeError);
    return false;
  }
  const running = probe.state === "running";
  probe.close().catch((closeError: unknown) => {
    console.warn("Failed to close the audio probe:", closeError);
  });
  return running;
}
