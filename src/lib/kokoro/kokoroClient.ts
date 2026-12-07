// On-device Kokoro voice. The model, voices and ONNX runtime ship inside the app under
// /kokoro/, so read-aloud works offline and nothing is downloaded at read time.
// Runs in a dedicated worker (single CPU thread) so the page stays responsive.
//
// Requests go to the worker ONE AT A TIME, in the order they were asked for (1.0.4: Listen
// took too long to start). Sending several at once made them share the single thread, so
// the sentence you were waiting for finished only when the ones after it did. A request
// whose reader was stopped is dropped before it reaches the worker.
//
// 1.0.5: on Android the voice runs natively instead (nativeVoice.ts, NativeVoicePlugin), with
// 4 CPU threads rather than the WebView's one. The Android app no longer carries the web copy.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { createNativeVoice, type NativeVoice, type NativeVoiceBridge } from './nativeVoice';

let native: NativeVoice | null | undefined;
function nativeVoice(): NativeVoice | null {
  if (native === undefined) {
    native =
      Capacitor.getPlatform() === 'android'
        ? createNativeVoice(registerPlugin<NativeVoiceBridge>('NativeVoice'), async (text, accent) =>
            (await import('./phonemes')).textToPhonemes(text, accent),
          )
        : null;
  }
  return native;
}

let worker: Worker | null = null;
let nextId = 1;

interface Job {
  id: number;
  msg: Record<string, unknown>;
  signal?: AbortSignal;
  resolve: (b: Blob) => void;
  reject: (e: Error) => void;
}
const queue: Job[] = [];
let running: Job | null = null;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./kokoroWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; wav?: ArrayBuffer; error?: string }>) => {
      const job = running;
      if (!job || job.id !== e.data.id) return;
      running = null;
      if (e.data.ok) job.resolve(new Blob(e.data.wav ? [e.data.wav] : [], { type: 'audio/wav' }));
      else job.reject(new Error(`Offline voice failed: ${e.data.error}`));
      pump();
    };
    worker.onerror = (e) => {
      const failed = [running, ...queue.splice(0)].filter(Boolean) as Job[];
      running = null;
      for (const j of failed) j.reject(new Error(`Offline voice failed to start: ${e.message}`));
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

function pump(): void {
  if (running) return;
  let job = queue.shift();
  while (job && job.signal?.aborted) {
    job.reject(new DOMException('Aborted', 'AbortError'));
    job = queue.shift();
  }
  if (!job) return;
  running = job;
  getWorker().postMessage({ id: job.id, ...job.msg });
}

function call(msg: Record<string, unknown>, signal?: AbortSignal): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const job: Job = { id: nextId++, msg, signal, resolve, reject };
    signal?.addEventListener('abort', () => {
      const at = queue.indexOf(job);
      if (at >= 0) queue.splice(at, 1);
      // A job already in the worker finishes there, but its caller stops waiting now.
      reject(new DOMException('Aborted', 'AbortError'));
    });
    queue.push(job);
    pump();
  });
}

/** Speaks text with a Kokoro voice (e.g. 'af_heart') on this device; returns a WAV blob. */
export function kokoroSpeak(text: string, voice: string, signal?: AbortSignal): Promise<Blob> {
  const n = nativeVoice();
  if (n) return n.speak(text, voice, signal);
  return call({ type: 'speak', text, voice, speed: 1 }, signal);
}

/** Loads the voice model (and, for one tiny sentence, warms it up); reports the engine used. */
export function kokoroWarm(engine?: 'gpu-fp32' | 'cpu-q8'): Promise<Blob> {
  const n = nativeVoice();
  if (n) return n.warm();
  return call({ type: 'warm', engine });
}

/** Test hook: how many requests are waiting, and whether one is in the worker. */
export function kokoroQueueState(): { waiting: number; running: boolean } {
  const n = nativeVoice();
  if (n) return n.queueState();
  return { waiting: queue.length, running: Boolean(running) };
}
