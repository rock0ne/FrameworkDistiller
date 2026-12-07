// Which pages and documents are pinned to the phone's bottom bar (1.0.4). Everything else
// is one tap away under "More", where any item can be pinned or unpinned.

export type PageId = 'dashboard' | 'documents' | 'graph' | 'recall' | 'quizzes' | 'feeds' | 'settings' | 'faq';
export type PinId = `page:${PageId}` | `doc:${string}`;

/** The bottom bar holds this many pinned items plus the "More" button. */
export const MAX_PINS = 5;
export const DEFAULT_PINS: PinId[] = ['page:dashboard', 'page:documents', 'page:recall', 'page:quizzes', 'page:feeds'];
const KEY = 'fd.bottomPins.v1';

export function loadPins(): PinId[] {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    if (!raw) return [...DEFAULT_PINS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PINS];
    return cleanPins(parsed.filter((p): p is PinId => typeof p === 'string' && /^(page|doc):./.test(p)));
  } catch {
    return [...DEFAULT_PINS];
  }
}

export function savePins(pins: PinId[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(cleanPins(pins)));
  } catch {
    // ignore quota errors
  }
}

/** Removes duplicates and keeps at most MAX_PINS. */
export function cleanPins(pins: PinId[]): PinId[] {
  return [...new Set(pins)].slice(0, MAX_PINS);
}

export type PinResult = { pins: PinId[]; error?: string };

/** Pins an item at the end of the bar; refuses when the bar is full. */
export function pin(pins: PinId[], id: PinId): PinResult {
  if (pins.includes(id)) return { pins };
  if (pins.length >= MAX_PINS) {
    return { pins, error: `The bottom bar holds ${MAX_PINS} items. Unpin one first.` };
  }
  return { pins: [...pins, id] };
}

export function unpin(pins: PinId[], id: PinId): PinResult {
  return { pins: pins.filter((p) => p !== id) };
}

/** Drops pins for documents that no longer exist. */
export function prunePins(pins: PinId[], documentIds: string[]): PinId[] {
  const ids = new Set(documentIds);
  return pins.filter((p) => !p.startsWith('doc:') || ids.has(p.slice(4)));
}

/** Moves a pinned item one place left (-1) or right (+1) on the bar. */
export function movePin(pins: PinId[], id: PinId, dir: -1 | 1): PinId[] {
  const i = pins.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= pins.length) return pins;
  const next = [...pins];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
