/// <reference lib="webworker" />
// Kokoro (82M, Apache-2.0) text-to-speech running fully on this device.
// The model, voices and ONNX runtime ship inside the app under /kokoro/, so nothing is
// downloaded at read time and read-aloud works offline.
import { KokoroTTS } from 'kokoro-js';
import { env } from '@huggingface/transformers';

const HF_MODEL = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/';
const base = new URL('/kokoro/', self.location.origin).href;

// kokoro-js and transformers.js ask huggingface.co for files; serve the bundled copies instead.
const realFetch = self.fetch.bind(self);
self.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith(HF_MODEL)) {
    const rest = url.slice(HF_MODEL.length);
    const local = rest.startsWith('voices/') ? `${base}${rest}` : `${base}model/${rest}`;
    return realFetch(local, init);
  }
  if (/^https?:\/\//.test(url) && !url.startsWith(self.location.origin)) {
    return Promise.reject(new Error(`Offline voice blocked a network request: ${url}`));
  }
  return realFetch(input, init);
};

env.allowLocalModels = false;
env.useBrowserCache = false;
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = `${base}ort/`;
  env.backends.onnx.wasm.numThreads = 1; // multi-threaded ORT hangs in this app shell
  env.backends.onnx.wasm.proxy = false;
}

export type KokoroEngine = 'gpu-fp32' | 'cpu-q8';
let ttsPromise: Promise<KokoroTTS> | null = null;
let engineInUse: KokoroEngine | null = null;

async function gpuAvailable(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return Boolean(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

async function loadEngine(engine: KokoroEngine): Promise<KokoroTTS> {
  const id = 'onnx-community/Kokoro-82M-v1.0-ONNX';
  if (engine === 'cpu-q8') return KokoroTTS.from_pretrained(id, { dtype: 'q8', device: 'wasm' });
  // fp32 only on the GPU: fp16 produces silent (NaN) audio with this model.
  return KokoroTTS.from_pretrained(id, { dtype: 'fp32', device: 'webgpu' });
}

/** Graphics card (WebGPU) when the device has one, otherwise the compact CPU model. */
function load(preferred?: KokoroEngine): Promise<KokoroTTS> {
  if (!ttsPromise) {
    ttsPromise = (async () => {
      const order: KokoroEngine[] = preferred ? [preferred] : [];
      if (await gpuAvailable()) order.push('gpu-fp32');
      order.push('cpu-q8');
      let lastErr: unknown;
      for (const engine of [...new Set(order)]) {
        try {
          const tts = await loadEngine(engine);
          engineInUse = engine;
          return tts;
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr;
    })().catch((err) => {
      ttsPromise = null;
      throw err;
    });
  }
  return ttsPromise;
}

type Req =
  | { id: number; type: 'speak'; text: string; voice: string; speed: number; engine?: KokoroEngine }
  | { id: number; type: 'warm'; engine?: KokoroEngine };

self.onmessage = async (e: MessageEvent<Req>) => {
  const msg = e.data;
  try {
    const tts = await load(msg.engine);
    if (msg.type === 'warm') {
      // One tiny sentence compiles the GPU shaders, so the reader's first sentence is quick.
      await tts.generate('Ready.', { voice: 'af_heart' });
      (self as unknown as Worker).postMessage({ id: msg.id, ok: true, engine: engineInUse });
      return;
    }
    const audio = await tts.generate(msg.text, {
      voice: msg.voice as Parameters<KokoroTTS['generate']>[1] extends { voice?: infer V } ? V : never,
      speed: msg.speed,
    });
    const wav = audio.toWav();
    (self as unknown as Worker).postMessage({ id: msg.id, ok: true, wav }, [wav]);
  } catch (err) {
    (self as unknown as Worker).postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
