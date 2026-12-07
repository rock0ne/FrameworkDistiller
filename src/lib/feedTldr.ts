// TL;DR for a feed item (1.0.4). The article page is fetched through the same guarded path
// as feeds (no local or private addresses, every redirect checked, 5 MB cap) and its main
// text extracted. The TL;DR is then written by the chosen AI provider from that text only,
// or, offline / without a key / when the user chooses, picked on this device from the
// article's own sentences. The result says which was used and what it was written from.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { fetchFeedNative } from './feeds';
import type { FeedItem, FeedTldr, NativeHttp } from './feeds';
import type { FeedTldrMode } from './appSettings';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/**
 * The readable text of an article page: the <article> (or <main>, or <body>) without
 * scripts, styles, navigation, headers, footers, side bars, forms or comments. Paragraph
 * and heading breaks are kept as new lines.
 */
export function articleTextFromHtml(html: string): string {
  let s = (html || '').replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(script|style|noscript|svg|template|iframe|nav|header|footer|aside|form|button|select)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const pick = (tag: string) => {
    const all = [...s.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, 'gi'))].map((m) => m[1]);
    return all.sort((a, b) => b.length - a.length)[0];
  };
  const body = pick('article') ?? pick('main') ?? pick('body') ?? s;
  const text = body
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/blockquote|\/pre|\/section)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(text)
    .split('\n')
    .map((l) => l.replace(/[ \t ]+/g, ' ').trim())
    .filter((l) => l.length > 0)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const STOP = new Set('a an and are as at be been but by can could did do does for from had has have how if in into is it its may more most not of on or our out over said says so such than that the their them then there these they this those to up was we were what when which who will with would you your about after also all any because before being both each just like many must new no now only other some still very via while'.split(' '));

/**
 * On-device TL;DR: the `count` sentences that best cover the article's frequent words,
 * in the article's own order. The sentences are the article's own words, not rewritten.
 */
export function offlineTldr(title: string, text: string, count = 3): string[] {
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const titleNorm = norm(title);
  const sentences = text
    .replace(/\s*\n+\s*/g, '\n')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“‘(])|\n/)
    .map((x) => x.replace(/^•\s*/, '').trim())
    .filter((x) => x.length >= 40 && x.length <= 400 && /[a-z]/.test(x) && x.split(' ').length >= 7)
    // Not the headline again, and not other headings (short lines with no closing punctuation).
    .filter((x) => norm(x) !== titleNorm && !titleNorm.startsWith(norm(x)) && (x.length >= 90 || /[.!?:;"”’)]$/.test(x)));
  if (sentences.length === 0) return [];
  const words = (x: string) => (x.toLowerCase().match(/[a-z0-9][a-z0-9.-]*[a-z0-9]|[a-z0-9]/g) ?? []).filter((w) => !STOP.has(w));
  const freq = new Map<string, number>();
  for (const s of sentences) for (const w of new Set(words(s))) freq.set(w, (freq.get(w) ?? 0) + 1);
  const titleWords = new Set(words(title));
  const scored = sentences.map((s, idx) => {
    const ws = [...new Set(words(s))];
    const base = ws.reduce((sum, w) => sum + (freq.get(w) ?? 0) + (titleWords.has(w) ? 2 : 0), 0) / Math.max(4, ws.length);
    const lead = idx < 3 ? 0.5 : 0; // opening sentences usually carry the news
    const hasDetail = /\d|CVE-\d|[A-Z]{2,}/.test(s) ? 0.3 : 0;
    return { s, idx, score: base + lead + hasDetail };
  });
  const chosen: typeof scored = [];
  for (const c of [...scored].sort((a, b) => b.score - a.score)) {
    const overlaps = chosen.some((p) => {
      const a = new Set(words(p.s));
      const b = words(c.s);
      return b.filter((w) => a.has(w)).length / Math.max(1, b.length) > 0.6;
    });
    if (!overlaps) chosen.push(c);
    if (chosen.length >= count) break;
  }
  return chosen.sort((a, b) => a.idx - b.idx).map((c) => c.s);
}

/** Fetches an article page and returns its readable text. */
export async function fetchArticleText(url: string, http?: NativeHttp): Promise<string> {
  let html: string;
  if (http || Capacitor.isNativePlatform()) {
    html = await fetchFeedNative(url, http ?? (CapacitorHttp as unknown as NativeHttp), {
      accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      label: 'The article',
    });
  } else {
    const res = await fetch('/api/article', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) {
      let msg = `Article request failed (HTTP ${res.status}).`;
      try {
        msg = ((await res.json()) as { error?: string }).error ?? msg;
      } catch {
        // not JSON
      }
      throw new Error(msg);
    }
    html = await res.text();
  }
  return articleTextFromHtml(html);
}

/** The most article text sent to the AI provider for one TL;DR. */
export const TLDR_INPUT_CHARS = 24_000;

/**
 * Builds a TL;DR for one feed item. Uses the article text when it can be fetched and has
 * real content, otherwise the text that came in the feed. Falls back to the on-device
 * TL;DR when the AI is off, offline, has no key, or fails, and says why.
 */
export async function buildFeedTldr(
  item: Pick<FeedItem, 'title' | 'link' | 'summary'>,
  mode: FeedTldrMode,
  deps: { online: boolean; fetchArticle?: (url: string) => Promise<string>; fetchImpl?: typeof fetch } = { online: true }
): Promise<FeedTldr> {
  let text = '';
  let source: FeedTldr['source'] = 'feed';
  if (deps.online && /^https?:\/\//i.test(item.link)) {
    try {
      const article = await (deps.fetchArticle ?? fetchArticleText)(item.link);
      if (article.length >= 400) {
        text = article;
        source = 'article';
      }
    } catch {
      // Fall back to the feed's own text below.
    }
  }
  if (!text) text = item.summary || '';

  let note: string | undefined;
  if (mode === 'ai' && deps.online && text.trim().length >= 80) {
    try {
      const res = await (deps.fetchImpl ?? fetch)('/api/feed/tldr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: item.title, text: text.slice(0, TLDR_INPUT_CHARS) }),
      });
      const body = (await res.json().catch(() => ({}))) as { lines?: unknown; error?: string };
      const lines = Array.isArray(body.lines)
        ? body.lines.filter((l): l is string => typeof l === 'string' && l.trim().length > 0).map((l) => l.trim()).slice(0, 4)
        : [];
      if (res.ok && lines.length > 0) return { lines, by: 'ai', source, at: Date.now() };
      note = body.error ? `AI TL;DR unavailable: ${body.error}` : 'AI TL;DR unavailable.';
    } catch {
      note = 'AI TL;DR unavailable.';
    }
  } else if (mode === 'ai' && !deps.online) {
    note = 'Offline: TL;DR made on this device.';
  }

  const lines = offlineTldr(item.title, text);
  if (lines.length === 0) {
    const fallback = (item.summary || text).replace(/\s+/g, ' ').trim();
    return { lines: fallback ? [fallback.slice(0, 300)] : [], by: 'offline', source, at: Date.now(), note: note ?? 'The article had too little text for a TL;DR.' };
  }
  return { lines, by: 'offline', source, at: Date.now(), note };
}
