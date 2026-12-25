/**
 * Her voice, on a thread of its own: Supertonic 3 through ONNX Runtime, whose
 * `run` holds its thread until it is done. After Supertonic's own example
 * (licenses/supertonic.txt).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";

import type { Tensor } from "onnxruntime-node";

import type { VoiceAnswer, VoiceRequest, VoiceSetup } from "./voice";
import {
  SAMPLE_RATE,
  speechPieces,
  textIds,
  voiceLanguage,
} from "./voice-text";

// What the pinned model's `tts.json` says.
const SAMPLES_PER_FRAME = 512 * 6;
const FRAME_SIZE = 24 * 6;

/** Supertonic's defaults. */
const STEPS = 8;
const SPEED = 1.05;
const PAUSE_SECONDS = 0.3;

const {
  modelDir,
  resourcesDir,
  voice,
  language: tag,
} = workerData as VoiceSetup;
const language = voiceLanguage(tag);

// Shipped beside the app and not in it: its native library can't be loaded
// from the archive.
const ort = createRequire(join(resourcesDir, "node_modules", "_"))(
  "onnxruntime-node",
) as typeof import("onnxruntime-node");

const readJson = (path: string) =>
  JSON.parse(readFileSync(join(modelDir, path), "utf8"));
const model = (name: string) =>
  ort.InferenceSession.create(join(modelDir, "onnx", `${name}.onnx`));
const floats = (data: Float32Array | number[], dims: number[]) =>
  new ort.Tensor("float32", Float32Array.from(data), dims);
const ones = (length: number) =>
  floats(new Float32Array(length).fill(1), [1, 1, length]);

type Style = { data: number[][][]; dims: number[] };

async function load() {
  const [duration, encoder, estimator, vocoder] = await Promise.all(
    ["duration_predictor", "text_encoder", "vector_estimator", "vocoder"].map(
      model,
    ),
  );
  const style = readJson(`voice_styles/${voice}.json`) as {
    style_ttl: Style;
    style_dp: Style;
  };
  return {
    duration,
    encoder,
    estimator,
    vocoder,
    indexer: readJson("onnx/unicode_indexer.json") as number[],
    styleTtl: floats(style.style_ttl.data.flat(2), style.style_ttl.dims),
    styleDp: floats(style.style_dp.data.flat(2), style.style_dp.dims),
  };
}

const loading = load();
// Reported to each request that waits for it.
loading.catch(() => {});

const stopped = new Set<number>();

/** Normally distributed noise (Box-Muller), which the steps make speech of. */
function noise(frames: number): Tensor {
  const values = Float32Array.from(
    { length: FRAME_SIZE * frames },
    () =>
      Math.sqrt(-2 * Math.log(1 - Math.random())) *
      Math.cos(2 * Math.PI * Math.random()),
  );
  return floats(values, [1, FRAME_SIZE, frames]);
}

/** The piece's samples; null when its line is stopped on the way. */
async function synthesize(
  id: number,
  piece: string,
): Promise<Float32Array | null> {
  const m = await loading;
  const ids = textIds(piece, language, m.indexer);
  const text = {
    text_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [
      1,
      ids.length,
    ]),
    text_mask: ones(ids.length),
  };
  const { duration } = await m.duration.run({ ...text, style_dp: m.styleDp });
  const seconds = (duration.data as Float32Array)[0] / SPEED;
  const { text_emb } = await m.encoder.run({ ...text, style_ttl: m.styleTtl });

  const frames = Math.ceil((seconds * SAMPLE_RATE) / SAMPLES_PER_FRAME);
  let latent = noise(frames);
  for (let step = 0; step < STEPS; step++) {
    if (stopped.has(id)) return null;
    ({ denoised_latent: latent } = await m.estimator.run({
      noisy_latent: latent,
      text_emb,
      style_ttl: m.styleTtl,
      text_mask: text.text_mask,
      latent_mask: ones(frames),
      total_step: floats([STEPS], [1]),
      current_step: floats([step], [1]),
    }));
  }
  const { wav_tts } = await m.vocoder.run({ latent });
  return wav_tts.data as Float32Array;
}

/** 16-bit little-endian samples, after `pause` seconds of silence. */
function pcm(wave: Float32Array, pause: number): Uint8Array {
  const silence = Math.round(pause * SAMPLE_RATE);
  const samples = new Int16Array(silence + wave.length);
  for (let i = 0; i < wave.length; i++) {
    samples[silence + i] = Math.max(-1, Math.min(1, wave[i])) * 32767;
  }
  return new Uint8Array(samples.buffer);
}

const answer = (message: VoiceAnswer) => parentPort!.postMessage(message);

async function speak(id: number, text: string): Promise<void> {
  try {
    const pieces = speechPieces(text, language);
    // Her page takes a line without a sound for a failed one.
    if (pieces.length === 0) {
      answer({ id, pcm: pcm(new Float32Array(), PAUSE_SECONDS) });
    }
    for (const [i, piece] of pieces.entries()) {
      const wave = await synthesize(id, piece);
      if (!wave) break;
      answer({ id, pcm: pcm(wave, i === 0 ? 0 : PAUSE_SECONDS) });
    }
    answer({ id, done: true });
  } catch (error) {
    answer({ id, error: String(error) });
  } finally {
    stopped.delete(id);
  }
}

// One line at a time: two at once would only slow each other.
let last = Promise.resolve();
parentPort!.on("message", (request: VoiceRequest) => {
  if ("stop" in request) stopped.add(request.stop);
  else last = last.then(() => speak(request.id, request.text));
});
