/**
 * Her voice: Supertonic 3, run here on the Mac (voice-worker.ts). Its files,
 * about 400 MB, are downloaded once, the first time she is opened. Server-only.
 */
import { createHash } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, rename, rm, statfs } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Worker } from "node:worker_threads";

import { getCharacter } from "../character";
import { host } from "./host";
import { VOICES } from "./voice-text";

export type VoiceSetup = {
  modelDir: string;
  resourcesDir: string;
  voice: string;
  /** Her language, as a tag. */
  language: string;
  /** Set to 1 once its thread ends. Shared, so a quit can wait on it. */
  rested: Int32Array;
};
export type VoiceRequest =
  | { id: number; text: string }
  | { stop: number }
  | { rest: true };
export type VoiceAnswer = { id: number } & (
  | { pcm: Uint8Array }
  | { done: true }
  | { error: string }
);

// Supertone's archive of a model it no longer works on, at a fixed revision.
const MODEL_URL =
  "https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46";

/** The model's files, by their SHA-256. */
const MODEL_FILES: Record<string, string> = {
  "onnx/duration_predictor.onnx":
    "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db",
  "onnx/text_encoder.onnx":
    "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff",
  "onnx/unicode_indexer.json":
    "9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f",
  "onnx/vector_estimator.onnx":
    "883ac868ea0275ef0e991524dc64f16b3c0376efd7c320af6b53f5b780d7c61c",
  "onnx/vocoder.onnx":
    "085de76dd8e8d5836d6ca66826601f615939218f90e519f70ee8a36ed2a4c4ba",
};
/** The files a voice needs, by their SHA-256. */
export function voiceFiles(voice: string): Record<string, string> {
  return { ...MODEL_FILES, [`voice_styles/${voice}.json`]: VOICES[voice] };
}

/** Asked for before a download, so it doesn't fill the disk her memory is on. */
const ROOM_BYTES = 1_000_000_000;

const modelDir = () => join(dirname(host().databasePath), "supertonic-3");

let downloading: Promise<void> | undefined;

/**
 * Whether she has her voice. If its files aren't all here yet, starts
 * downloading them, or goes on with it, and says no.
 */
export function voiceReady(): boolean {
  if (!host().voiceWorker) return false;
  const files = voiceFiles(getCharacter().voiceName);
  const missing = Object.entries(files).filter(
    ([path]) => !existsSync(join(modelDir(), path)),
  );
  if (missing.length === 0) return true;
  downloading ??= download(missing)
    // Her page asks again, and each file that arrived is kept.
    .catch((error) => {
      // fetch says only that it failed, and why in the cause.
      console.error(`Failed to download her voice: ${error.cause ?? error}`);
    })
    .finally(() => {
      downloading = undefined;
    });
  return false;
}

async function download(files: [path: string, sha256: string][]) {
  await mkdir(modelDir(), { recursive: true });
  const { bavail, bsize } = await statfs(modelDir());
  if (bavail * bsize < ROOM_BYTES) throw new Error("the disk is almost full");
  for (const [path, sha256] of files) {
    const target = join(modelDir(), path);
    const partial = `${target}.part`;
    await mkdir(dirname(target), { recursive: true });
    try {
      const response = await fetch(`${MODEL_URL}/${path}`);
      if (!response.ok || !response.body) {
        throw new Error(`${path}: HTTP ${response.status}`);
      }
      const hash = createHash("sha256");
      await pipeline(
        Readable.fromWeb(
          response.body as import("node:stream/web").ReadableStream,
        ),
        async function* (chunks: AsyncIterable<Uint8Array>) {
          for await (const chunk of chunks) {
            hash.update(chunk);
            yield chunk;
          }
        },
        createWriteStream(partial),
      );
      if (hash.digest("hex") !== sha256) {
        throw new Error(`${path} isn't the file expected`);
      }
      await rename(partial, target);
    } finally {
      await rm(partial, { force: true });
    }
  }
}

type Line = ReadableStreamDefaultController<Uint8Array>;
type Speaker = {
  worker: Worker;
  lines: Map<number, Line>;
  rested: Int32Array;
};

/** The longest a quit waits for her voice: a step takes far less. */
const QUIT_WAIT_MS = 3_000;

let speaker: Speaker | undefined;
/** Told to rest, and not gone yet. */
const resting = new Set<Speaker>();
let lastId = 0;

function startSpeaker(): Speaker {
  const { voiceName, language } = getCharacter();
  const { resourcesDir, voiceWorker } = host();
  const rested = new Int32Array(new SharedArrayBuffer(4));
  const workerData: VoiceSetup = {
    modelDir: modelDir(),
    resourcesDir,
    voice: voiceName,
    language,
    rested,
  };
  const worker = new Worker(voiceWorker!, { workerData });
  const started: Speaker = { worker, lines: new Map(), rested };
  worker.on("message", (answer: VoiceAnswer) => {
    const line = started.lines.get(answer.id);
    // One that was stopped.
    if (!line) return;
    if ("pcm" in answer) return line.enqueue(answer.pcm);
    started.lines.delete(answer.id);
    if ("done" in answer) line.close();
    else {
      console.error(`Her voice failed: ${answer.error}`);
      line.error(new Error(answer.error));
    }
  });
  worker.on("error", (error) => console.error(`Her voice failed: ${error}`));
  worker.on("exit", () => {
    if (speaker === started) speaker = undefined;
    resting.delete(started);
    for (const line of started.lines.values()) {
      line.error(new Error("Her voice stopped"));
    }
  });
  return started;
}

/**
 * Her line as 16-bit mono PCM at SAMPLE_RATE (voice-text.ts), a piece at a time as each is
 * made. Cancelling it stops the making. Only once `voiceReady`.
 */
export function speakLine(text: string): ReadableStream<Uint8Array> {
  const { worker, lines } = (speaker ??= startSpeaker());
  const id = ++lastId;
  const send = (request: VoiceRequest) => worker.postMessage(request);
  return new ReadableStream({
    start(line) {
      lines.set(id, line);
      send({ id, text });
    },
    cancel() {
      lines.delete(id);
      send({ stop: id });
    },
  });
}

/**
 * Frees the half gigabyte her voice holds, until she speaks again. It ends by
 * itself after the step it is on: terminated in the middle of one, ONNX
 * Runtime takes the whole app down with it.
 */
export function restVoice(): void {
  if (!speaker) return;
  const { worker, lines } = speaker;
  resting.add(speaker);
  speaker = undefined;
  worker.postMessage({ rest: true } satisfies VoiceRequest);
  for (const line of lines.values()) line.error(new Error("Her voice stopped"));
  lines.clear();
}

/**
 * For the app's quit, which ends her voice's thread wherever it is. It blocks,
 * since holding a quit back would also call off a shutdown of the Mac.
 */
export function restVoiceNow(): void {
  restVoice();
  const until = Date.now() + QUIT_WAIT_MS;
  for (const { rested } of resting) {
    Atomics.wait(rested, 0, 0, Math.max(0, until - Date.now()));
  }
}
