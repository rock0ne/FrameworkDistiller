// On-device Kokoro voice. The model, voices and ONNX runtime ship inside the app under
// /kokoro/, so read-aloud works offline and nothing is downloaded at read time.
// Runs in a dedicated worker (single CPU thread) so the page stays responsive.
let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (b: Blob) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./kokoroWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; wav?: ArrayBuffer; error?: string }>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.resolve(new Blob(e.data.wav ? [e.data.wav] : [], { type: 'audio/wav' }));
      else p.reject(new Error(`Offline voice failed: ${e.data.error}`));
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(`Offline voice failed to start: ${e.message}`));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

function call(msg: Record<string, unknown>, signal?: AbortSignal): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    signal?.addEventListener('abort', () => {
      if (pending.delete(id)) reject(new DOMException('Aborted', 'AbortError'));
    });
    getWorker().postMessage({ id, ...msg });
  });
}

/** Speaks text with a Kokoro voice (e.g. 'af_heart') on this device; returns a WAV blob. */
export function kokoroSpeak(text: string, voice: string, signal?: AbortSignal): Promise<Blob> {
  return call({ type: 'speak', text, voice, speed: 1 }, signal);
}

/** Test hook: loads a specific engine and reports which one is in use. */
export function kokoroWarm(engine?: 'gpu-fp32' | 'cpu-q8'): Promise<Blob> {
  return call({ type: 'warm', engine });
}
