import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { workers } = vi.hoisted(() => ({ workers: [] as FakeWorker[] }));
type FakeWorker = EventEmitter & {
  postMessage: ReturnType<typeof vi.fn>;
};
vi.mock("node:worker_threads", () => ({
  Worker: function () {
    const worker = Object.assign(new EventEmitter(), {
      postMessage: vi.fn(),
    });
    workers.push(worker);
    return worker;
  },
}));
const room = vi.hoisted(() => ({ bavail: 0, bsize: 4096 }));
vi.mock("node:fs/promises", async (original) => ({
  ...(await original<typeof import("node:fs/promises")>()),
  statfs: async () => room,
}));
// The files are 400 MB, so here a file's contents are its hash.
vi.mock("node:crypto", () => ({
  createHash: () => {
    let contents = "";
    return {
      update: (chunk: Uint8Array) => {
        contents += Buffer.from(chunk).toString();
      },
      digest: () => contents,
    };
  },
}));
vi.mock("../character", () => ({
  getCharacter: () => ({ voiceName: "F1", language: "ko" }),
}));

import { host, setHost } from "./host";
import {
  restVoice,
  restVoiceNow,
  speakLine,
  voiceFiles,
  voiceReady,
} from "./voice";
import { VOICES } from "./voice-text";

const original = host();
let dir: string;
const download = vi.fn<typeof fetch>();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "okaeri-voice-"));
  setHost({
    ...original,
    databasePath: join(dir, "okaeri.db"),
    voiceWorker: "voice-worker.js",
  });
  workers.length = 0;
  room.bavail = 1_000_000;
  download.mockReset();
  vi.stubGlobal("fetch", download);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  restVoice();
  for (const worker of workers) worker.emit("exit", 0);
  setHost(original);
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settled = () =>
  vi.waitFor(() => expect(console.error).toHaveBeenCalled(), 4_000);

describe("voiceReady", () => {
  it("knows a file for each voice", () => {
    for (const voice of Object.keys(VOICES)) {
      const files = Object.entries(voiceFiles(voice));
      expect(files).toHaveLength(6);
      for (const [, sha256] of files) expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("downloads nothing where she has nothing to speak with", () => {
    setHost({ ...host(), voiceWorker: undefined });
    expect(voiceReady()).toBe(false);
    expect(download).not.toHaveBeenCalled();
  });

  it("keeps no file but the one expected, and asks again the next time", async () => {
    download.mockImplementation(async () => new Response("another file"));
    expect(voiceReady()).toBe(false);
    // Asked again while it runs, it goes on with the same download.
    expect(voiceReady()).toBe(false);
    await settled();
    expect(download).toHaveBeenCalledTimes(1);
    const [url] = download.mock.calls[0]!;
    const path = String(url)
      .split("/resolve/")[1]!
      .replace(/^[0-9a-f]+\//, "");
    expect(Object.keys(voiceFiles("F1"))).toContain(path);
    expect(existsSync(join(dir, "supertonic-3", path))).toBe(false);
    expect(existsSync(join(dir, "supertonic-3", `${path}.part`))).toBe(false);

    await vi.waitFor(() => {
      if (download.mock.calls.length < 2) voiceReady();
      expect(download).toHaveBeenCalledTimes(2);
    });
    // Over before the next test, which it would download into.
    await vi.waitFor(() => expect(console.error).toHaveBeenCalledTimes(2));
  });

  it("is ready once every file has arrived", async () => {
    download.mockImplementation(async (url) => {
      const file = Object.entries(voiceFiles("F1")).find(([path]) =>
        String(url).endsWith(`/${path}`),
      );
      return new Response(file![1]);
    });
    expect(voiceReady()).toBe(false);
    await vi.waitFor(() => expect(voiceReady()).toBe(true));
    expect(download).toHaveBeenCalledTimes(6);
    for (const [path, sha256] of Object.entries(voiceFiles("F1"))) {
      expect(readFileSync(join(dir, "supertonic-3", path), "utf8")).toBe(
        sha256,
      );
    }
  });

  it("downloads nothing onto a disk almost full", async () => {
    room.bavail = 1;
    expect(voiceReady()).toBe(false);
    await settled();
    expect(download).not.toHaveBeenCalled();
  });

  it("logs a failed answer and stays not ready", async () => {
    download.mockImplementation(async () => new Response("", { status: 500 }));
    expect(voiceReady()).toBe(false);
    await settled();
    expect(String(vi.mocked(console.error).mock.calls[0])).toContain(
      "HTTP 500",
    );
  });
});

describe("speakLine", () => {
  it("streams the pieces of its own line", async () => {
    const one = speakLine("하나");
    const two = speakLine("둘");
    const [worker] = workers;
    expect(workers).toHaveLength(1);
    const [a, b] = worker!.postMessage.mock.calls.map(([m]) => m.id);
    worker!.emit("message", { id: b, pcm: new Uint8Array([9]) });
    worker!.emit("message", { id: a, pcm: new Uint8Array([1, 2]) });
    worker!.emit("message", { id: a, pcm: new Uint8Array([3]) });
    worker!.emit("message", { id: a, done: true });
    worker!.emit("message", { id: b, error: "no model" });
    expect(new Uint8Array(await new Response(one).arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    await expect(new Response(two).arrayBuffer()).rejects.toThrow();
  });

  it("stops the making of a cancelled line, whose late pieces are dropped", async () => {
    const line = speakLine("하나");
    const [worker] = workers;
    const { id } = worker!.postMessage.mock.calls[0]![0];
    await line.cancel();
    expect(worker!.postMessage).toHaveBeenLastCalledWith({ stop: id });
    worker!.emit("message", { id, pcm: new Uint8Array([1]) });
    worker!.emit("message", { id, done: true });
  });

  it("breaks a line off when she rests, and starts again for the next", async () => {
    const line = speakLine("하나");
    restVoice();
    await expect(new Response(line).arrayBuffer()).rejects.toThrow();
    // Told, not terminated, which would take the app down in mid-step.
    expect(workers[0]!.postMessage).toHaveBeenLastCalledWith({ rest: true });
    speakLine("둘");
    expect(workers).toHaveLength(2);
  });

  it("waits at a quit only for a voice that isn't at rest yet", () => {
    const wait = vi.spyOn(Atomics, "wait").mockReturnValue("ok");
    restVoiceNow();
    expect(wait).not.toHaveBeenCalled();
    speakLine("하나");
    restVoice();
    restVoiceNow();
    expect(wait).toHaveBeenCalledTimes(1);
    workers[0]!.emit("exit", 0);
    restVoiceNow();
    expect(wait).toHaveBeenCalledTimes(1);
  });
});
