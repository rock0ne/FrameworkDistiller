// Splitting text for speech, shared by the document reader and the Listen buttons.
// Nothing is dropped: a long sentence is spoken in several chunks instead of being cut off
// (review of 1.0.1: the reader sent only the first 1,380 characters of a long sentence).

/** The most characters one speech request may carry (the server accepts up to 1,400). */
export const TTS_MAX_CHARS = 1380;

/** Splits text into sentence-sized chunks (merging very short ones) for smooth playback. */
export function chunkForSpeech(text: string, max = 320): string[] {
  const limit = Math.max(40, Math.min(max, TTS_MAX_CHARS));
  const sentences = text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?;:])\s+(?=[^a-z])|\s*\n+\s*/)
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
  const out: string[] = [];
  for (const s of sentences) {
    if (s.length > limit) {
      // Very long sentence: break at commas, then at spaces, then hard-wrap.
      let rest = s;
      while (rest.length > limit) {
        const cut = Math.max(rest.lastIndexOf(', ', limit), rest.lastIndexOf(' ', limit));
        const at = cut > limit * 0.4 ? cut + 1 : limit;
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

/**
 * Chunks for the Listen buttons. The first chunk is kept short (about one sentence) so the
 * first audio is ready quickly; later chunks are longer and are prepared while earlier ones
 * play. Nothing is dropped (1.0.4: Listen took too long to start).
 */
export const LISTEN_FIRST_CHUNK = 160;
export const LISTEN_CHUNK = 400;
export function chunksForListening(text: string): string[] {
  const parts = chunkForSpeech(text, LISTEN_CHUNK);
  if (parts.length === 0) return parts;
  return [...chunkForSpeech(parts[0], LISTEN_FIRST_CHUNK), ...parts.slice(1)];
}

// One thing speaks at a time: the document reader and the Listen buttons each register a
// stop function, and starting one stops the other.
type StopFn = () => void;
const players = new Map<string, StopFn>();

export function registerSpeechPlayer(name: string, stop: StopFn): () => void {
  players.set(name, stop);
  return () => {
    if (players.get(name) === stop) players.delete(name);
  };
}

/** Stops every player except `name`. Call before starting playback. */
export function claimSpeech(name: string): void {
  for (const [other, stop] of players) {
    if (other !== name) stop();
  }
}
