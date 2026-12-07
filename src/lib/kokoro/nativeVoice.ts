// The Android native voice (1.0.5). Kokoro runs in the app's NativeVoice plugin through
// sherpa-onnx with 4 CPU threads, instead of in the WebView on one thread. This side turns text
// into phonemes and sends one request at a time, in the order asked for, as kokoroClient does.

/**
 * Speaker numbers of the English voices in sherpa-onnx's kokoro-multi-lang-v1_0 model. They are
 * the Kokoro voice names in alphabetical order (k2-fsa's model page).
 */
export const SHERPA_SPEAKERS: Readonly<Record<string, number>> = {
  af_alloy: 0,
  af_aoede: 1,
  af_bella: 2,
  af_heart: 3,
  af_jessica: 4,
  af_kore: 5,
  af_nicole: 6,
  af_nova: 7,
  af_river: 8,
  af_sarah: 9,
  af_sky: 10,
  am_adam: 11,
  am_echo: 12,
  am_eric: 13,
  am_fenrir: 14,
  am_liam: 15,
  am_michael: 16,
  am_onyx: 17,
  am_puck: 18,
  am_santa: 19,
  bf_alice: 20,
  bf_emma: 21,
  bf_isabella: 22,
  bf_lily: 23,
  bm_daniel: 24,
  bm_fable: 25,
  bm_george: 26,
  bm_lewis: 27,
};

/** UK voices get British phonemes, US voices American ones, as kokoro-js does. */
export const accentOf = (voice: string): 'a' | 'b' => (voice.startsWith('b') ? 'b' : 'a');

/** Kokoro reads at most 510 tokens at once; longer phoneme runs are split at a space or pause. */
export const PIECE_MAX = 400;

export function splitPhonemes(phonemes: string, max = PIECE_MAX): string[] {
  const out: string[] = [];
  let rest = [...phonemes.trim()];
  while (rest.length > max) {
    let cut = -1;
    for (let i = max; i > max * 0.4 && cut < 0; i--) if (/[.,;:!?—…]/.test(rest[i - 1]) && rest[i] === ' ') cut = i;
    for (let i = max; i > max * 0.4 && cut < 0; i--) if (rest[i] === ' ') cut = i;
    if (cut < 0) cut = max;
    const piece = rest.slice(0, cut).join('').trim();
    if (piece) out.push(piece);
    rest = [...rest.slice(cut).join('').trim()];
  }
  const last = rest.join('').trim();
  if (last) out.push(last);
  return out;
}

/** The NativeVoice plugin, as the web side sees it. */
export interface NativeVoiceBridge {
  init(): Promise<{ loadMs?: number; sampleRate?: number }>;
  synthesize(options: { phonemes: string[]; sid: number }): Promise<{ wav: string; makeMs?: number; seconds?: number }>;
}

export type Phonemize = (text: string, accent: 'a' | 'b') => Promise<string>;

function wavBlob(base64: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'audio/wav' });
}

const abortError = () => new DOMException('Aborted', 'AbortError');

interface Job {
  /** Started when the clip is asked for, so eSpeak works while the voice makes earlier clips. */
  phonemes: Promise<string>;
  sid: number;
  signal?: AbortSignal;
  resolve: (b: Blob) => void;
  reject: (e: Error) => void;
}

export interface NativeVoice {
  speak(text: string, voice: string, signal?: AbortSignal): Promise<Blob>;
  warm(): Promise<Blob>;
  queueState(): { waiting: number; running: boolean };
}

export function createNativeVoice(bridge: NativeVoiceBridge, phonemize: Phonemize): NativeVoice {
  const queue: Job[] = [];
  let running = false;
  let loading: Promise<unknown> | null = null;
  const load = () => {
    loading ??= bridge.init().catch((e: unknown) => {
      loading = null;
      throw e instanceof Error ? e : new Error(String(e));
    });
    return loading;
  };

  const pump = (): void => {
    if (running) return;
    let job = queue.shift();
    while (job && job.signal?.aborted) job = queue.shift();
    if (!job) return;
    running = true;
    const current = job;
    void (async () => {
      try {
        await load();
        const phonemes = await current.phonemes;
        if (current.signal?.aborted) throw abortError();
        const pieces = splitPhonemes(phonemes);
        if (!pieces.length) throw new Error('There is nothing to speak in this part.');
        const { wav } = await bridge.synthesize({ phonemes: pieces, sid: current.sid });
        current.resolve(wavBlob(wav));
      } catch (e) {
        current.reject(e instanceof Error ? e : new Error(String(e)));
      } finally {
        running = false;
        pump();
      }
    })();
  };

  const speak = (text: string, voice: string, signal?: AbortSignal): Promise<Blob> =>
    new Promise((resolve, reject) => {
      const sid = SHERPA_SPEAKERS[voice];
      if (sid === undefined) {
        reject(new Error(`The voice ${voice} is not in the offline voice model.`));
        return;
      }
      if (signal?.aborted) {
        reject(abortError());
        return;
      }
      const phonemes = phonemize(text, accentOf(voice));
      // A dropped job's phonemes are never awaited; keep their failure from going unhandled.
      phonemes.catch(() => undefined);
      const job: Job = { phonemes, sid, signal, resolve, reject };
      signal?.addEventListener(
        'abort',
        () => {
          const at = queue.indexOf(job);
          if (at >= 0) queue.splice(at, 1);
          // A clip already being made finishes there, but its caller stops waiting now.
          reject(abortError());
        },
        { once: true },
      );
      queue.push(job);
      pump();
    });

  return {
    speak,
    // Loads the model, then makes one tiny clip so the first real one is not the slowest.
    warm: () => load().then(() => speak('Ready.', 'af_heart')),
    queueState: () => ({ waiting: queue.length, running }),
  };
}
