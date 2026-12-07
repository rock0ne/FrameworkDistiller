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

export { chunkForSpeech } from './speechChunks';

type Listener = (activeId: string | null, error: string | null) => void;

let activeId: string | null = null;
let controller: AbortController | null = null;
let lastError: string | null = null;
const listeners = new Set<Listener>();

function emit() {
  for (const l of listeners) l(activeId, lastError);
}

export function subscribeReadAloud(l: Listener): () => void {
  listeners.add(l);
  l(activeId, lastError);
  return () => listeners.delete(l);
}

export function stopReadAloud(): void {
  controller?.abort();
  controller = null;
  activeId = null;
  emit();
}

registerSpeechPlayer('listen', () => {
  if (controller) stopReadAloud();
});

/** Starts reading `text`; calling again with the same id stops it (toggle). */
export async function readAloud(id: string, text: string): Promise<void> {
  if (activeId === id) {
    stopReadAloud();
    return;
  }
  stopReadAloud();
  claimSpeech('listen');
  const prefs = loadReaderPreferences();
  const speakable = (raw: string) =>
    applyPronunciationHints(raw, {
      enabled: prefs.pronunciationEnabled,
      techAcronyms: prefs.techAcronymsEnabled,
      list: prefs.pronunciationList,
    });
  const chunks = chunksForListening(text).map(speakable);
  if (!chunks.length) return;

  const ctrl = new AbortController();
  controller = ctrl;
  activeId = id;
  lastError = null;
  emit();

  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  const voice = prefs.studioVoice;
  let useStudio = prefs.engine === 'studio' && (voice.startsWith('kokoro:') || online);

  try {
    for (let i = 0; i < chunks.length && !ctrl.signal.aborted; i++) {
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
      controller = null;
      activeId = null;
      emit();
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
