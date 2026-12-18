import { describe, expect, it, vi } from "vitest";

import { gateVoice } from "./audio-gate";

function fakeTTS() {
  return {
    speak: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    setVoice: vi.fn(),
    isSupported: vi.fn(() => true),
    prepareAudio: vi.fn(async () => {}),
    setEventEmitter: vi.fn(),
    dispose: vi.fn(async () => {}),
  };
}

describe("gateVoice", () => {
  it("says nothing aloud, and touches no audio, until it is opened", async () => {
    const tts = fakeTTS();
    const voice = gateVoice(tts);
    await voice.speak("왔구나!");
    expect(tts.speak).not.toHaveBeenCalled();
    expect(tts.prepareAudio).not.toHaveBeenCalled();
    expect(voice.open).toBe(false);

    await voice.prepareAudio();
    expect(voice.open).toBe(true);
    await voice.speak("오늘 어땠어?");
    expect(tts.speak).toHaveBeenCalledWith("오늘 어땠어?", undefined);
  });

  it("passes stopping and the rest through while shut", async () => {
    const tts = fakeTTS();
    const voice = gateVoice(tts);
    await voice.stop();
    voice.setVoice("v");
    await voice.dispose();
    expect(tts.stop).toHaveBeenCalled();
    expect(tts.setVoice).toHaveBeenCalledWith("v");
    expect(tts.dispose).toHaveBeenCalled();
  });
});
