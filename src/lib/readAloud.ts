// Read-aloud for any text in the app (TL;DR, summary, key insights, feed items, a selection).
// Uses the voice chosen in the document reader: Kokoro (on-device, works offline), Gemini or
// ChatGPT voices when online with a key, or the device voice. One thing speaks at a time.
import {
  applyPronunciationHints,
  fetchStudioTtsBlob,
  loadReaderPreferences,
  playAudioBlob,
  speakWithBrowserVoice,
} from './readerEngine';
import { chunksForListening, claimSpeech, registerSpeechPlayer } from './speechChunks';
import { phonePlayback } from './phonePlayback';

export { chunkForSpeech } from './speechChunks';

type Listener = (activeId: string | null, error: string | null) => void;
export type ReadAloudSpeaker = (chunk: string, signal: AbortSignal) => Promise<void>;

let activeId: string | null = null;
let controller: AbortController | null = null;
let lastError: string | null = null;
let testSpeaker: ReadAloudSpeaker | null = null;
const listeners = new Set<Listener>();

function emit() {
  for (const l of listeners) l(activeId, lastError);
}

export function subscribeReadAloud(l: Listener): () => void {
  listeners.add(l);
  l(activeId, lastError);
  return () => listeners.delete(l);
}

/** Test hook: replaces audio synthesis so tests can drive pause, resume and skip deterministically. */
export function setReadAloudSpeakerForTest(speaker: ReadAloudSpeaker | null): void {
  testSpeaker = speaker;
}

// 1.0.6: where a paused Listen picks up again, for the lock screen, car and headset buttons.
let paused: { id: string; text: string; part: number; total: number } | null = null;
let position: { id: string; text: string; part: number; total: number } | null = null;

function abortCurrent(): void {
  controller?.abort();
  controller = null;
  activeId = null;
}

export function stopReadAloud(): void {
  const wasActive = Boolean(controller) || Boolean(paused);
  abortCurrent();
  paused = null;
  position = null;
  emit();
  if (wasActive) phonePlayback().report('listen', 'stopped', '');
}

/** Pauses a Listen so Play resumes it at the same part (media buttons). */
export function pauseReadAloud(): void {
  if (!controller || !position) return;
  paused = { ...position };
  abortCurrent();
  emit();
  phonePlayback().report('listen', 'paused', listenTitle(paused.text), `Part ${paused.part + 1} of ${paused.total}`);
}

/** Resumes a paused Listen, or moves `delta` parts back or forward from where it is. */
export function resumeReadAloud(delta = 0): void {
  if (delta === 0 && controller && !paused) return;
  const at = paused ?? position;
  if (!at) return;
  void readAloud(at.id, at.text, Math.max(0, at.part + delta));
}

registerSpeechPlayer('listen', () => {
  if (controller || paused) stopReadAloud();
});

phonePlayback().register('listen', {
  play: () => resumeReadAloud(0),
  pause: () => pauseReadAloud(),
  next: () => resumeReadAloud(1),
  previous: () => resumeReadAloud(-1),
});

/** What the lock screen shows for a Listen: the start of the text. */
export function listenTitle(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > 60 ? `${t.slice(0, 57).trimEnd()}…` : t;
}

/**
 * Starts reading `text`; calling again with the same id stops it (toggle). `fromPart` starts
 * part-way through, for resuming and skipping from the media buttons.
 */
export async function readAloud(id: string, text: string, fromPart?: number): Promise<void> {
  if (activeId === id && fromPart === undefined) {
    stopReadAloud();
    return;
  }
  const start = Math.max(0, fromPart ?? 0);
  const prefs = loadReaderPreferences();
  const speakable = (raw: string) =>
    applyPronunciationHints(raw, {
      enabled: prefs.pronunciationEnabled,
      techAcronyms: prefs.techAcronymsEnabled,
      list: prefs.pronunciationList,
    });
  const chunks = chunksForListening(text).map(speakable);
  if (!chunks.length || start >= chunks.length) {
    stopReadAloud();
    return;
  }

  abortCurrent();
  paused = null;
  claimSpeech('listen');

  const ctrl = new AbortController();
  controller = ctrl;
  activeId = id;
  lastError = null;
  emit();

  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  const voice = prefs.studioVoice;
  let useStudio = prefs.engine === 'studio' && (voice.startsWith('kokoro:') || online);

  try {
    for (let i = start; i < chunks.length && !ctrl.signal.aborted; i++) {
      position = { id, text, part: i, total: chunks.length };
      phonePlayback().report('listen', 'playing', listenTitle(text), `Part ${i + 1} of ${chunks.length}`);
      if (testSpeaker) {
        await testSpeaker(chunks[i], ctrl.signal);
        continue;
      }
      if (useStudio) {
        // Ask for THIS chunk first, then the next one, so the chunk you are waiting for is
        // never queued behind later ones (1.0.4: Listen took too long to start).
        const current = fetchStudioTtsBlob(chunks[i], voice, prefs.studioStyle, ctrl.signal);
        if (i + 1 < chunks.length) {
          void fetchStudioTtsBlob(chunks[i + 1], voice, prefs.studioStyle, ctrl.signal).catch(() => undefined);
        }
        try {
          const blob = await current;
          await playAudioBlob(blob, prefs.rate, ctrl.signal);
          continue;
        } catch (err) {
          if (ctrl.signal.aborted) break;
          useStudio = false;
          lastError = `${err instanceof Error ? err.message.replace(/^API_KEY_INVALID:\s*/, '') : 'Voice failed.'} Using your device voice.`;
          emit();
        }
      }
      await speakWithBrowserVoice(chunks[i], { voiceId: prefs.browserVoiceId, rate: prefs.rate }, ctrl.signal);
    }
  } catch (err) {
    if (!ctrl.signal.aborted) {
      lastError = err instanceof Error ? err.message : 'Read-aloud failed.';
    }
  } finally {
    if (controller === ctrl) {
      // Finished (or failed) by itself, not paused or replaced: the screen-off service can end.
      controller = null;
      activeId = null;
      position = null;
      emit();
      phonePlayback().report('listen', 'stopped', '');
    }
  }
}

// Buttons, icons, list numbers ("01.") and page chips are not read.
const SKIP =
  'button, svg, script, style, [aria-hidden="true"], [data-no-speak], .tabular-nums, input, select, textarea';
const BLOCK = /^(P|LI|H[1-6]|DIV|SECTION|ARTICLE|BLOCKQUOTE|TR|DT|DD|OL|UL|FIGCAPTION)$/;

/**
 * Visible text of an element for speaking: skips buttons, icons and page chips; keeps
 * sentence breaks. An element with data-speak-as is spoken as that text instead, even
 * when it is otherwise skipped: confidence badges ("not confirmed", "no source page",
 * "check the page") use it so a warning is heard with its line (review of 1.0.2, finding 4).
 */
export function speakableTextOf(root: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      parts.push(node.textContent ?? '');
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const speakAs = el.getAttribute('data-speak-as');
    if (speakAs) {
      parts.push(` ${speakAs} `);
      return;
    }
    if (el.matches(SKIP)) return;
    const block = BLOCK.test(el.tagName);
    if (block) parts.push('\n');
    el.childNodes.forEach(walk);
    if (block) parts.push('\n');
  };
  root.childNodes.forEach(walk);
  return parts
    .join('')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((l) => (/[.!?:;]$/.test(l) ? l : `${l}.`))
    .join('\n');
}
