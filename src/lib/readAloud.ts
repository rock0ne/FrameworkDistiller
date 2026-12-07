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

/** Splits text into sentence-sized chunks (merging very short ones) for smooth playback. */
export function chunkForSpeech(text: string, max = 320): string[] {
  const sentences = text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?;:])\s+(?=[^a-z])|\s*\n+\s*/)
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
  const out: string[] = [];
  for (const s of sentences) {
    if (s.length > max) {
      // Very long sentence: break at commas, then hard-wrap.
      let rest = s;
      while (rest.length > max) {
        const cut = Math.max(rest.lastIndexOf(', ', max), rest.lastIndexOf(' ', max));
        const at = cut > max * 0.4 ? cut + 1 : max;
        out.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
      }
      if (rest) out.push(rest);
    } else if (out.length && out[out.length - 1].length + s.length < 90) {
      out[out.length - 1] += ` ${s}`;
    } else {
      out.push(s);
    }
  }
  return out;
}

/** Starts reading `text`; calling again with the same id stops it (toggle). */
export async function readAloud(id: string, text: string): Promise<void> {
  if (activeId === id) {
    stopReadAloud();
    return;
  }
  stopReadAloud();
  const prefs = loadReaderPreferences();
  const speakable = (raw: string) =>
    applyPronunciationHints(raw, {
      enabled: prefs.pronunciationEnabled,
      techAcronyms: prefs.techAcronymsEnabled,
      list: prefs.pronunciationList,
    });
  const chunks = chunkForSpeech(text).map(speakable);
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
        // Prepare the next two chunks while this one plays.
        for (let k = i + 1; k <= i + 2 && k < chunks.length; k++) {
          void fetchStudioTtsBlob(chunks[k], voice, prefs.studioStyle, ctrl.signal).catch(() => undefined);
        }
        try {
          const blob = await fetchStudioTtsBlob(chunks[i], voice, prefs.studioStyle, ctrl.signal);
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

/** Visible text of an element for speaking: skips buttons, icons and page chips; keeps sentence breaks. */
export function speakableTextOf(root: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? '');
      return;
    }
    if (!(node instanceof Element) || node.matches(SKIP)) return;
    const block = BLOCK.test(node.tagName);
    if (block) parts.push('\n');
    node.childNodes.forEach(walk);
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
