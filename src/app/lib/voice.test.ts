import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const remote = vi.hoisted(() => vi.fn(() => "own"));
const web = vi.hoisted(() => vi.fn(() => "web"));
type FakeManager = Record<
  "speak" | "stop" | "dispose" | "setEventEmitter",
  ReturnType<typeof vi.fn>
>;
const managers = vi.hoisted(() => ({}) as Record<string, FakeManager>);
vi.mock("@charivo/tts/remote", () => ({ createRemoteTTSPlayer: remote }));
vi.mock("@charivo/tts/web", () => ({ createWebTTSPlayer: web }));
vi.mock("@charivo/tts", () => ({
  createTTSManager: (player: string) =>
    (managers[player] = {
      speak: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      dispose: vi.fn(async () => {}),
      setEventEmitter: vi.fn(),
    }),
}));

import { loadVoice, RETRY_MS, TRIAL_TIMEOUT_MS } from "./voice";

const trial = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.clearAllMocks();
  delete managers.own;
  delete managers.web;
  vi.stubGlobal("fetch", trial);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("loadVoice", () => {
  it("streams her own voice when a trial line comes back", async () => {
    trial.mockImplementation(async () => new Response("pcm"));
    expect(await loadVoice(new AbortController().signal, "ko")).toBe(
      managers.own,
    );
    expect(remote.mock.calls).toEqual([
      [{ apiEndpoint: "/api/tts", streaming: true }],
    ]);
    expect(web).not.toHaveBeenCalled();
    const [url, init] = trial.mock.calls[0]!;
    expect(url).toBe("/api/tts");
    expect(init).toMatchObject({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"text":"Hi."}',
    });
  });

  it.each<[string, () => Promise<Response>]>([
    ["is refused", async () => new Response("{}", { status: 500 })],
    ["is empty", async () => new Response("")],
    ["times out", () => Promise.reject(new DOMException("", "TimeoutError"))],
    [
      "breaks off",
      async () =>
        new Response(
          new ReadableStream({
            start: (controller) => controller.error(new Error("broken")),
          }),
        ),
    ],
  ])("uses Web Speech when the trial line %s", async (_, answer) => {
    trial.mockImplementation(answer);
    expect(await loadVoice(new AbortController().signal, "ko")).toBe(
      managers.web,
    );
    expect(web).toHaveBeenCalledWith({ lang: "ko" });
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("speaks with Web Speech until her own is downloaded, then with that", async () => {
    vi.useFakeTimers();
    trial.mockImplementation(async () => new Response("", { status: 503 }));
    const voice = await loadVoice(new AbortController().signal, "ko");
    const emitter = { emit: vi.fn() };
    voice.setEventEmitter(emitter);
    await voice.speak("one");
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    await voice.speak("two");
    expect(managers.web!.speak.mock.calls.map(([t]) => t)).toEqual([
      "one",
      "two",
    ]);

    trial.mockImplementation(async () => new Response("pcm"));
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    await vi.dynamicImportSettled();
    // Not in the middle of a line.
    expect(managers.web!.stop).not.toHaveBeenCalled();
    await voice.speak("three");
    expect(managers.own!.setEventEmitter).toHaveBeenCalledWith(emitter);
    expect(managers.own!.speak).toHaveBeenCalledWith("three", undefined);
    await vi.waitFor(() => expect(managers.web!.dispose).toHaveBeenCalled());
    await voice.speak("four");
    expect(managers.own!.speak).toHaveBeenCalledTimes(2);

    const asked = trial.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * RETRY_MS);
    expect(trial).toHaveBeenCalledTimes(asked);
  });

  it("stops asking when the page is gone", async () => {
    vi.useFakeTimers();
    trial.mockImplementation(async () => new Response("", { status: 503 }));
    const page = new AbortController();
    await loadVoice(page.signal, "ko");
    page.abort();
    await vi.advanceTimersByTimeAsync(10 * RETRY_MS);
    expect(trial).toHaveBeenCalledTimes(1);
  });

  it("gives up with the page, without a warning, or after the timeout", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    trial.mockImplementation(
      (_url, init) =>
        new Promise((_, reject) =>
          init!.signal!.addEventListener("abort", () =>
            reject(init!.signal!.reason),
          ),
        ),
    );
    const page = new AbortController();
    const loading = loadVoice(page.signal, "ko");
    expect(timeout).toHaveBeenCalledWith(TRIAL_TIMEOUT_MS);
    page.abort();
    await loading;
    expect(remote).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });
});
