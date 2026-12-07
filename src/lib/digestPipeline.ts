import type {
  BookDigest,
  DigestAction,
  DigestBookType,
  DigestChapterDef,
  DigestChapterType,
  DigestCoreIdea,
  DigestDetail,
  DigestKeyInsight,
  DigestSummary,
  DigestTldr,
  DigestWatchOut,
  DocumentSection,
} from '../types';
import { tokenJaccard } from './textClean';

/**
 * Exact Section 4 item shapes for Prompt B by chapter type.
 */
export const CHAPTER_TYPE_TEMPLATES: Record<DigestChapterType, string> = {
  reference: 'Task -> exact command or syntax -> what it does -> page',
  practitioner:
    'Situation -> signal or data source -> what to check -> threshold -> false positives -> page',
  standard:
    'Step (with the standard\'s own numbering) -> inputs -> outputs -> roles -> "shall" requirements -> page',
  tutorial: 'Concept -> minimal example (exact syntax) -> what it is for -> common error -> page',
  argument:
    'Claim -> reasoning and evidence -> model or framework -> how to apply -> counterpoint -> page',
};

export interface PreparedPage {
  pageNumber: number;
  refLabel: string;
  title: string;
  text: string;
  wordCount: number;
  realWordShare: number;
  ocrPoor: boolean;
}

export interface ChapterNoteItem {
  kind: 'idea' | 'detail' | 'action' | 'trap' | 'example';
  text: string;
  why: string;
  exact: string | null;
  quote: string;
  pages: number[];
  importance: 1 | 2 | 3;
  depends_on: number[];
}

export interface ChapterNotesResult {
  chapter: string;
  chapterType: DigestChapterType;
  startPage: number;
  endPage: number;
  items: ChapterNoteItem[];
  droppedCount: number;
}

export function parsePageNumberFromSection(
  sec: { pageNumber?: number; refLabel?: string; index?: number },
  fallbackIndex: number
): number {
  if (typeof sec.pageNumber === 'number' && Number.isFinite(sec.pageNumber) && sec.pageNumber >= 1) {
    return Math.floor(sec.pageNumber);
  }
  const ref = sec.refLabel || '';
  const m = ref.match(/\b(?:page|p\.?)\s*(\d{1,5})\b/i);
  if (m?.[1]) {
    const parsed = parseInt(m[1], 10);
    if (parsed >= 1) return parsed;
  }
  if (typeof sec.index === 'number' && sec.index >= 1) {
    return Math.floor(sec.index);
  }
  return fallbackIndex;
}

/**
 * Stage 0 page text quality scorer (share of real words).
 * Pages with low real-word share are flagged ocr_poor so items from them
 * carry a "check the page" warning in the Digest.
 */
export function scorePageTextQuality(rawText: string): {
  wordCount: number;
  realWordShare: number;
  ocrPoor: boolean;
} {
  const cleaned = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return { wordCount: 0, realWordShare: 0, ocrPoor: true };
  }
  const tokens = cleaned.split(' ').filter(Boolean);
  if (tokens.length === 0) {
    return { wordCount: 0, realWordShare: 0, ocrPoor: true };
  }

  let realWords = 0;
  for (const tok of tokens) {
    const stripped = tok.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
    if (!stripped) continue;
    // Recognize normal English words, acronyms, technical identifiers (e.g., 4698, SP800-30, TLS1.3, GV.OC-01)
    if (
      /^[a-zA-Z]{2,}$/.test(stripped) ||
      /^[a-zA-Z]+['’-][a-zA-Z]+$/.test(stripped) ||
      /^[A-Za-z]{2,}\d+(?:[.-][A-Za-z0-9]+)*$/.test(stripped) ||
      /^\d+(?:\.\d+)*$/.test(stripped)
    ) {
      // Reject long consonant-only OCR gibberish like "xkqtzv"
      const alphaOnly = stripped.replace(/[^a-zA-Z]/g, '');
      if (alphaOnly.length >= 6 && !/[aeiouyAEIOUY]/.test(alphaOnly)) {
        continue;
      }
      realWords += 1;
    }
  }

  const realWordShare = realWords / tokens.length;
  const nonAsciiNoise = (cleaned.match(/[^\x20-\x7E\u2010-\u2026\u00A0-\u00FF]/g) ?? []).length;
  const noiseRatio = nonAsciiNoise / Math.max(1, cleaned.length);

  const ocrPoor =
    realWordShare < 0.52 ||
    noiseRatio > 0.08 ||
    (cleaned.length >= 80 && realWords < 8);

  return {
    wordCount: realWords,
    realWordShare: Math.round(realWordShare * 100) / 100,
    ocrPoor,
  };
}

/**
 * Prepares per-page records with preserved 1-based page numbers and Stage 0 OCR quality scores.
 */
export function prepareBookPages(sections: DocumentSection[]): PreparedPage[] {
  const byPage = new Map<number, PreparedPage>();
  sections.forEach((sec, idx) => {
    const pageNumber = parsePageNumberFromSection(sec, idx + 1);
    const existing = byPage.get(pageNumber);
    const text = existing ? `${existing.text}\n\n${sec.content}` : sec.content;
    const quality = scorePageTextQuality(text);
    byPage.set(pageNumber, {
      pageNumber,
      refLabel: sec.refLabel || `Page ${pageNumber}`,
      title: sec.title || `Page ${pageNumber}`,
      text,
      wordCount: quality.wordCount,
      realWordShare: quality.realWordShare,
      ocrPoor: sec.ocrPoor ?? quality.ocrPoor,
    });
  });

  return [...byPage.values()].sort((a, b) => a.pageNumber - b.pageNumber);
}

/**
 * Formats pages with explicit `[[p.N]]` page markers required by Prompts A–E.
 */
export function formatPagesWithMarkers(pages: PreparedPage[], maxChars?: number): string {
  const parts: string[] = [];
  let used = 0;
  for (const p of pages) {
    const block = `[[p.${p.pageNumber}]]\n${p.text.trim()}`;
    if (maxChars && used + block.length > maxChars && parts.length > 0) {
      const remaining = maxChars - used;
      if (remaining > 300) {
        parts.push(block.slice(0, remaining));
      }
      break;
    }
    parts.push(block);
    used += block.length + 2;
  }
  return parts.join('\n\n');
}

/**
 * Splits pages into marker-formatted chunks of at most maxChars without dropping text
 * (formatPagesWithMarkers truncates). Each chunk lists exactly the pages it contains, so a
 * model is never told a page is "valid" when it never saw it. A single page longer than
 * maxChars is split into consecutive parts that repeat its [[p.N]] marker.
 */
export function chunkPagesWithMarkers(
  pages: PreparedPage[],
  maxChars: number
): Array<{ text: string; pages: number[] }> {
  const limit = Math.max(1000, maxChars);
  const chunks: Array<{ text: string; pages: number[] }> = [];
  let parts: string[] = [];
  let pageNums: number[] = [];
  let used = 0;
  const flush = () => {
    if (parts.length > 0) chunks.push({ text: parts.join('\n\n'), pages: [...new Set(pageNums)] });
    parts = [];
    pageNums = [];
    used = 0;
  };
  for (const p of pages) {
    const marker = `[[p.${p.pageNumber}]]\n`;
    const body = p.text.trim();
    const pieces: string[] = [];
    const room = limit - marker.length;
    for (let i = 0; i < body.length || pieces.length === 0; i += room) pieces.push(body.slice(i, i + room));
    for (const piece of pieces) {
      const block = marker + piece;
      if (used > 0 && used + block.length + 2 > limit) flush();
      parts.push(block);
      pageNums.push(p.pageNumber);
      used += block.length + 2;
    }
  }
  flush();
  return chunks;
}

/**
 * Clamps chapter ranges to actual book pages and splits any chapter over ~25 pages (Spec §5 Stage 0).
 */
export function normalizeAndSplitChapters(
  rawChapters: Array<{
    title?: string;
    start_page?: number;
    end_page?: number;
    type?: string;
    pages_estimated?: boolean;
  }>,
  pages: PreparedPage[],
  fallbackBookType: DigestBookType,
  maxChapterPages = 25
): DigestChapterDef[] {
  const validTypes: DigestChapterType[] = [
    'reference',
    'practitioner',
    'standard',
    'tutorial',
    'argument',
  ];
  const defaultChapterType: DigestChapterType =
    fallbackBookType === 'mixed' ? 'practitioner' : fallbackBookType;

  const minPage = pages[0]?.pageNumber ?? 1;
  const maxPage = pages[pages.length - 1]?.pageNumber ?? Math.max(1, pages.length);

  const sanitized: DigestChapterDef[] = [];
  for (const ch of rawChapters) {
    const start = Math.max(minPage, Math.min(maxPage, Math.floor(Number(ch.start_page) || minPage)));
    const end = Math.max(start, Math.min(maxPage, Math.floor(Number(ch.end_page) || start)));
    const title = (ch.title || '').replace(/\s+/g, ' ').trim() || `Pages ${start}–${end}`;
    const type: DigestChapterType = validTypes.includes(ch.type as DigestChapterType)
      ? (ch.type as DigestChapterType)
      : defaultChapterType;
    sanitized.push({
      title,
      start_page: start,
      end_page: end,
      type,
      pages_estimated: Boolean(ch.pages_estimated),
    });
  }

  // Fallback if model returned empty chapters: chunk book cleanly into <= 20-page spans
  if (sanitized.length === 0) {
    const chunkSize = pages.length <= 25 ? Math.max(1, Math.ceil(pages.length / 3)) : 20;
    for (let i = 0; i < pages.length; i += chunkSize) {
      const slice = pages.slice(i, i + chunkSize);
      const start = slice[0].pageNumber;
      const end = slice[slice.length - 1].pageNumber;
      sanitized.push({
        title: slice[0].title && !/^page\s+\d+$/i.test(slice[0].title)
          ? slice[0].title
          : `Section ${sanitized.length + 1} (Pages ${start}–${end})`,
        start_page: start,
        end_page: end,
        type: defaultChapterType,
        pages_estimated: true,
      });
    }
  }

  // Sort by start page and split any chapter spanning > maxChapterPages
  sanitized.sort((a, b) => a.start_page - b.start_page);

  // Cover pages that fall between (or outside) the model's chapters, so no readable page is
  // left out of every chapter and silently skipped (review P0 item 2).
  const covered = (pn: number, list: DigestChapterDef[]) =>
    list.some((ch) => pn >= ch.start_page && pn <= ch.end_page);
  const gapChapters: DigestChapterDef[] = [];
  let gapStart: number | null = null;
  let gapEnd = 0;
  const closeGap = () => {
    if (gapStart !== null) {
      gapChapters.push({
        title: `Pages ${gapStart}–${gapEnd} (outside the listed chapters)`,
        start_page: gapStart,
        end_page: gapEnd,
        type: defaultChapterType,
        pages_estimated: true,
      });
    }
    gapStart = null;
  };
  for (const p of pages) {
    if (covered(p.pageNumber, sanitized)) {
      closeGap();
    } else {
      if (gapStart === null) gapStart = p.pageNumber;
      gapEnd = p.pageNumber;
    }
  }
  closeGap();
  if (gapChapters.length > 0) {
    sanitized.push(...gapChapters);
    sanitized.sort((a, b) => a.start_page - b.start_page);
  }

  const split: DigestChapterDef[] = [];
  for (const ch of sanitized) {
    const span = ch.end_page - ch.start_page + 1;
    if (span <= maxChapterPages) {
      split.push(ch);
    } else {
      const parts = Math.ceil(span / maxChapterPages);
      const step = Math.ceil(span / parts);
      for (let i = 0; i < parts; i++) {
        const s = ch.start_page + i * step;
        const e = Math.min(ch.end_page, s + step - 1);
        if (s > ch.end_page) break;
        split.push({
          title: `${ch.title} (Part ${i + 1})`,
          start_page: s,
          end_page: e,
          type: ch.type,
          pages_estimated: ch.pages_estimated,
        });
      }
    }
  }

  // Ensure every chapter has at least 1 actual page in `pages`
  const withContent = split.filter((ch) =>
    pages.some((p) => p.pageNumber >= ch.start_page && p.pageNumber <= ch.end_page)
  );
  return withContent.length > 0 ? withContent : split.slice(0, 1);
}

/**
 * Deterministic check: rejects items that are mostly symbols, punctuation, or OCR non-words.
 */
export function isMostlySymbolsOrNonWords(text: string): boolean {
  const s = (text || '').replace(/\s+/g, ' ').trim();
  if (s.length < 8) return true;
  const alnum = (s.match(/[a-zA-Z0-9]/g) ?? []).length;
  if (alnum / s.length < 0.45) return true;
  const realWords = s.match(/\b[a-zA-Z]{2,}\b/g) ?? [];
  if (realWords.length < 2) return true;
  return false;
}

/**
 * Splits text into match tokens: words, numbers and comparison operators.
 * Technical meaning is kept (review of 1.0.2, finding 3): a decimal point, a sign, a
 * percent sign and an operator stay part of the token, so "1.5" is not "15", "-20" is
 * not "20" and "<" is not ">". A word hyphenated across a line break ("authen-\ntication")
 * is joined back together; a soft hyphen is dropped.
 */
export function quoteMatchTokens(str: string): string[] {
  const s = (str || '')
    .normalize('NFKC')
    .replace(/\u00AD/g, '')
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2260/g, '!=')
    .replace(/([A-Za-z])-[ \t]*\r?\n[ \t]*([a-z])/g, '$1$2')
    .toLowerCase();
  const re = /<=|>=|!=|==|[<>=]|(?<![a-z0-9.])[-+]?\d+(?:,\d{3}(?!\d))*(?:\.\d+)*%?(?![a-z0-9])|[a-z0-9]+(?:'[a-z]+)?/g;
  return (s.match(re) ?? []).map((t) => (/^[-+]?\d/.test(t) ? t.replace(/,/g, '').replace(/^\+/, '') : t));
}

const NEGATIONS = new Set(['not', 'no', 'never', 'cannot', 'without', 'nor', 'neither', 'none', 'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wasnt', 'werent', 'wont', 'shouldnt', 'mustnt', 'neednt', 'cant', 'couldnt', 'wouldnt']);
const OPERATORS = new Set(['<', '>', '<=', '>=', '=', '==', '!=']);
const isNegation = (t: string) => NEGATIONS.has(t) || t.endsWith("n't");
/** Tokens whose change alters meaning: numbers and identifiers with digits, operators, negations. */
const isProtected = (t: string) => /\d/.test(t) || OPERATORS.has(t) || isNegation(t);

function findAllSequences(hay: string[], needle: string[]): number[] {
  const hits: number[] = [];
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    hits.push(i);
  }
  return hits;
}

function negationJustBefore(tokens: string[], start: number): boolean {
  return tokens.slice(Math.max(0, start - 2), start).some(isNegation);
}

/** Small OCR misreads of an ordinary word ("authentlcation"); never used for protected tokens. */
function nearWord(a: string, b: string): boolean {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  if (n < 4 || Math.abs(a.length - b.length) > 1) return false;
  const limit = n >= 8 ? 2 : 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length] <= limit;
}

/** Tokens joined without spaces (so OCR word splits still line up); protected tokens are fenced. */
function compactForm(tokens: string[]): { text: string; starts: Map<number, number>; ends: Set<number> } {
  let text = '';
  const starts = new Map<number, number>();
  const ends = new Set<number>();
  tokens.forEach((t, i) => {
    starts.set(text.length, i);
    text += isProtected(t) ? `|${t}|` : t.replace(/'/g, '');
    ends.add(text.length);
  });
  return { text, starts, ends };
}

/**
 * Checks a Stage 1 `quote` (up to 25 words) against its cited page text(s). Tolerated:
 * line breaks, spacing, words split by OCR ("au dit"), hyphenation across lines and
 * dropped punctuation. Not tolerated: any change to a number, sign, decimal, unit-bearing
 * value, operator or negation, or to where they sit in the sentence (review of 1.0.2,
 * finding 3). A quote that only loosely resembles the page does not pass.
 */
export function fuzzyQuoteMatchesPages(quote: string, pageTexts: string[]): boolean {
  const qt = quoteMatchTokens(quote);
  // An empty quote proves nothing, so it fails (it used to pass, letting ungrounded notes through).
  if (qt.length === 0) return false;
  const pt = quoteMatchTokens(pageTexts.join('\n'));
  if (pt.length === 0) return false;

  // 1. The same token sequence, not directly after a "not"/"never" the quote left out.
  if (findAllSequences(pt, qt).some((at) => !negationJustBefore(pt, at))) return true;
  // Very short quotes ("TLS 1.3") must appear exactly.
  if (qt.join('').length < 10) return false;

  // 2. OCR word splits: compare without spaces, starting and ending on whole tokens.
  const cq = compactForm(qt).text;
  if (cq.length >= 12) {
    const cp = compactForm(pt);
    for (let at = cp.text.indexOf(cq); at >= 0; at = cp.text.indexOf(cq, at + 1)) {
      const startToken = cp.starts.get(at);
      if (startToken === undefined || !cp.ends.has(at + cq.length)) continue;
      if (!negationJustBefore(pt, startToken)) return true;
    }
  }

  const technical = qt.some(isProtected);
  const span = qt.length;
  if (technical) {
    // 3a. Aligned passage of the same length: every protected token identical and in the
    //     same position; other words identical or a small OCR misread; >= 75% identical.
    for (let start = 0; start + span <= pt.length; start++) {
      let exact = 0;
      let ok = true;
      for (let j = 0; j < span && ok; j++) {
        const a = qt[j];
        const b = pt[start + j];
        if (a === b) exact += 1;
        else if (isProtected(a) || isProtected(b) || !nearWord(a, b)) ok = false;
      }
      if (ok && exact / span >= 0.75 && !negationJustBefore(pt, start)) return true;
    }
    return false;
  }

  // 3b. Plain-prose quote (no numbers, operators or negations): the best passage of the
  //     quote's length must hold >= 65% of its meaningful words, and no number, operator
  //     or negation the quote lacks.
  const meaningful = qt.filter((w) => w.length >= 3);
  if (meaningful.length === 0) return false;
  let best = -1;
  let bestScore = 0;
  for (let start = 0; start + 1 <= Math.max(1, pt.length - span + 1); start++) {
    const window = new Set(pt.slice(start, start + span));
    let m = 0;
    for (const t of meaningful) if (window.has(t)) m += 1;
    const score = m / meaningful.length;
    if (score > bestScore) {
      bestScore = score;
      best = start;
    }
  }
  if (best < 0 || bestScore < 0.65) return false;
  return !pt.slice(best, best + span).some(isProtected) && !negationJustBefore(pt, best);
}

/**
 * Computes the Full digest length target: 5–8% of the book's text (Spec §3).
 * Uses 6.5% midpoint, sensibly bounded so tiny docs stay concise and large handbooks stay thorough.
 */
export function computeTargetDigestWords(totalBookWords: number): number {
  const safeWords = Math.max(200, totalBookWords);
  const sixPointFivePct = Math.round(safeWords * 0.065);
  if (safeWords < 2000) {
    return Math.max(250, Math.min(600, Math.round(safeWords * 0.25)));
  }
  return Math.max(450, Math.min(7500, sixPointFivePct));
}

export function countWords(text: string): number {
  return (text || '').trim().split(/\s+/).filter(Boolean).length;
}

export function countDigestWords(digest: Pick<
  BookDigest,
  'point' | 'core_ideas' | 'details' | 'do' | 'watch_out' | 'chapter_map'
>): number {
  let total = countWords(digest.point?.text || '');
  for (const ci of digest.core_ideas || []) {
    total += countWords(ci.claim) + countWords(ci.reasoning);
  }
  for (const d of digest.details || []) {
    total += countWords(d.text) + countWords(d.exact || '');
  }
  for (const a of digest.do || []) {
    total += countWords(a.action) + countWords(a.when);
  }
  for (const w of digest.watch_out || []) {
    total += countWords(w.text);
  }
  for (const cm of digest.chapter_map || []) {
    total += countWords(cm.chapter) + countWords(cm.line);
  }
  return total;
}

/**
 * Deterministic Stage 3 verifier (runs without a model):
 * - Ensures every cited page exists in the book's valid page set.
 * - Drops items with empty page lists.
 * - Drops items that are mostly symbols or non-words.
 * - Tags `ocrWarning` if any cited page is `ocr_poor`.
 * - Enforces that up to 5 core ideas carry `depth: 'brief'` in rank order.
 */
export function applyDeterministicVerification(
  raw: {
    point: { text: string; pages: number[] };
    core_ideas: Array<{ claim: string; reasoning: string; pages: number[]; depth?: string }>;
    details: Array<{ text: string; exact?: string | null; pages: number[]; depth?: string }>;
    do: Array<{ action: string; when: string; pages: number[]; depth?: string }>;
    watch_out: Array<{ text: string; pages: number[]; depth?: string }>;
    chapter_map: Array<{ chapter: string; pages: [number, number]; line: string }>;
    beyond_the_book: Array<{ text: string }>;
  },
  pages: PreparedPage[],
  chapters: DigestChapterDef[]
): {
  point: BookDigest['point'];
  core_ideas: DigestCoreIdea[];
  details: DigestDetail[];
  do: DigestAction[];
  watch_out: DigestWatchOut[];
  chapter_map: BookDigest['chapter_map'];
  beyond_the_book: BookDigest['beyond_the_book'];
  droppedCount: number;
} {
  const validPageSet = new Set(pages.map((p) => p.pageNumber));
  const ocrPoorSet = new Set(pages.filter((p) => p.ocrPoor).map((p) => p.pageNumber));
  let droppedCount = 0;

  const cleanPages = (input: unknown): number[] => {
    if (!Array.isArray(input)) return [];
    const unique = new Set<number>();
    for (const v of input) {
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && validPageSet.has(n)) {
        unique.add(n);
      }
    }
    return [...unique].sort((a, b) => a - b);
  };

  const hasOcrWarning = (pgs: number[]) => pgs.some((p) => ocrPoorSet.has(p));

  // 1. Point
  const pointPages = cleanPages(raw.point?.pages);
  const point: BookDigest['point'] = {
    text: (raw.point?.text || '').replace(/\s+/g, ' ').trim(),
    // No valid page → left empty and shown as "no source page", never a made-up page 1.
    pages: pointPages,
    ocrWarning: hasOcrWarning(pointPages),
  };

  // 2. Core ideas (enforce valid pages, clean text, and exactly first 5 = brief)
  const core_ideas: DigestCoreIdea[] = [];
  for (const item of raw.core_ideas || []) {
    const pgs = cleanPages(item.pages);
    const claim = (item.claim || '').replace(/\s+/g, ' ').trim();
    const reasoning = (item.reasoning || '').replace(/\s+/g, ' ').trim();
    if (pgs.length === 0 || isMostlySymbolsOrNonWords(claim)) {
      droppedCount += 1;
      continue;
    }
    if (core_ideas.some((prev) => tokenJaccard(prev.claim, claim) >= 0.78)) {
      droppedCount += 1;
      continue;
    }
    core_ideas.push({
      id: `ci-${core_ideas.length + 1}`,
      claim,
      reasoning: reasoning || claim,
      pages: pgs,
      depth: item.depth === 'brief' ? 'brief' : 'core',
      ocrWarning: hasOcrWarning(pgs),
      verificationStatus: 'unverified',
    });
  }

  // Enforce exactly 5 core ideas have depth: "brief" (or all if fewer than 5)
  const briefCount = Math.min(5, core_ideas.length);
  const briefMarked = core_ideas.filter((c) => c.depth === 'brief');
  if (briefMarked.length !== briefCount) {
    core_ideas.forEach((c, idx) => {
      c.depth = idx < briefCount ? 'brief' : 'core';
    });
  }

  // 3. Essential details
  const details: DigestDetail[] = [];
  for (const item of raw.details || []) {
    const pgs = cleanPages(item.pages);
    const text = (item.text || '').replace(/\s+/g, ' ').trim();
    const exact =
      typeof item.exact === 'string' && item.exact.trim().length > 0 ? item.exact.trim() : null;
    if (pgs.length === 0 || (isMostlySymbolsOrNonWords(text) && !exact)) {
      droppedCount += 1;
      continue;
    }
    details.push({
      id: `dt-${details.length + 1}`,
      text,
      exact,
      pages: pgs,
      depth: item.depth === 'full' ? 'full' : 'core',
      ocrWarning: hasOcrWarning(pgs),
      verificationStatus: 'unverified',
    });
  }

  // 4. What to do
  const actions: DigestAction[] = [];
  for (const item of raw.do || []) {
    const pgs = cleanPages(item.pages);
    const action = (item.action || '').replace(/\s+/g, ' ').trim();
    const when = (item.when || '').replace(/\s+/g, ' ').trim();
    if (pgs.length === 0 || isMostlySymbolsOrNonWords(action)) {
      droppedCount += 1;
      continue;
    }
    actions.push({
      id: `do-${actions.length + 1}`,
      action,
      when: when || 'Apply during standard execution of this workflow.',
      pages: pgs,
      depth: item.depth === 'full' ? 'full' : 'core',
      ocrWarning: hasOcrWarning(pgs),
      verificationStatus: 'unverified',
    });
  }

  // 5. Watch out
  const watch_out: DigestWatchOut[] = [];
  for (const item of raw.watch_out || []) {
    const pgs = cleanPages(item.pages);
    const text = (item.text || '').replace(/\s+/g, ' ').trim();
    if (pgs.length === 0 || isMostlySymbolsOrNonWords(text)) {
      droppedCount += 1;
      continue;
    }
    watch_out.push({
      id: `wo-${watch_out.length + 1}`,
      text,
      pages: pgs,
      depth: item.depth === 'full' ? 'full' : 'core',
      ocrWarning: hasOcrWarning(pgs),
      verificationStatus: 'unverified',
    });
  }

  // 6. Chapter map
  const chapterTypeByTitle = new Map(chapters.map((c) => [c.title.toLowerCase(), c.type]));
  const minP = pages[0]?.pageNumber ?? 1;
  const maxP = pages[pages.length - 1]?.pageNumber ?? 1;
  const chapter_map: BookDigest['chapter_map'] = (raw.chapter_map || [])
    .map((cm, idx) => {
      const fallbackCh = chapters[idx];
      const rawStart = Array.isArray(cm.pages) ? Number(cm.pages[0]) : fallbackCh?.start_page ?? minP;
      const rawEnd = Array.isArray(cm.pages) ? Number(cm.pages[1]) : fallbackCh?.end_page ?? rawStart;
      const start = Math.max(minP, Math.min(maxP, Math.floor(rawStart || minP)));
      const end = Math.max(start, Math.min(maxP, Math.floor(rawEnd || start)));
      const chapter = (cm.chapter || fallbackCh?.title || `Chapter ${idx + 1}`).trim();
      const line = (cm.line || '').replace(/\s+/g, ' ').trim();
      return {
        chapter,
        pages: [start, end] as [number, number],
        line,
        type: chapterTypeByTitle.get(chapter.toLowerCase()) ?? fallbackCh?.type,
      };
    })
    .filter((cm) => cm.line.length >= 10);

  // 7. Beyond the book
  const beyond_the_book: BookDigest['beyond_the_book'] = (raw.beyond_the_book || [])
    .map((b) => ({ text: (b?.text || '').replace(/\s+/g, ' ').trim() }))
    .filter((b) => b.text.length >= 12);

  return {
    point,
    core_ideas,
    details,
    do: actions,
    watch_out,
    chapter_map,
    beyond_the_book,
    droppedCount,
  };
}

/**
 * Deterministic Addendum §5 checks for TL;DR, Summary, and Key Insights:
 * - Every cited page exists in the book's valid pages.
 * - TL;DR: 4 lines + start_with (5 lines total); drops lines that merely restate the title or TOC.
 * - Insights: ranked, deduplicated (no two say the same thing), non-symbol, valid pages.
 * - Summary: valid pages on purpose and approach parts, computes exact wordCount.
 */
export function validateBriefPackDeterministic(
  raw: {
    tldr?: {
      lines?: Array<{ text?: string; pages?: number[] }>;
      start_with?: { text?: string; pages?: number[] };
    };
    summary?: {
      purpose?: { text?: string; pages?: number[] };
      approach?: Array<{ part?: string; text?: string; pages?: number[] }>;
      after_reading?: string;
      limits?: Array<{ text?: string; beyond_the_book?: boolean; pages?: number[] }>;
      chapter_summaries?: Array<{ chapter?: string; summary?: string }>;
    };
    key_insights?: Array<{
      insight?: string;
      why_it_matters?: string;
      apply_it?: string;
      pages?: number[];
      rank?: number;
    }>;
  },
  bookTitle: string,
  pages: PreparedPage[],
  fallbackPoint: BookDigest['point'],
  fallbackCoreIdeas: DigestCoreIdea[]
): {
  tldr: DigestTldr;
  summary: DigestSummary;
  key_insights: DigestKeyInsight[];
  chapterSummariesByTitle: Map<string, string>;
  droppedCount: number;
} {
  const validPageSet = new Set(pages.map((p) => p.pageNumber));
  const ocrPoorSet = new Set(pages.filter((p) => p.ocrPoor).map((p) => p.pageNumber));
  let droppedCount = 0;

  const cleanPages = (input: unknown, fallback?: number[]): number[] => {
    const unique = new Set<number>();
    if (Array.isArray(input)) {
      for (const v of input) {
        const n = Math.floor(Number(v));
        if (Number.isFinite(n) && validPageSet.has(n)) unique.add(n);
      }
    }
    if (unique.size === 0 && fallback) {
      for (const f of fallback) {
        if (validPageSet.has(f)) unique.add(f);
      }
    }
    return [...unique].sort((a, b) => a - b);
  };
  const hasOcrWarning = (pgs: number[]) => pgs.some((p) => ocrPoorSet.has(p));

  const looksLikeTitleOrToc = (text: string): boolean => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (isMostlySymbolsOrNonWords(clean)) return true;
    if (/\.{4,}\s*\d+/.test(clean) || /^table\s+of\s+contents\b/i.test(clean)) return true;
    if (bookTitle && tokenJaccard(clean, bookTitle) >= 0.72 && clean.length < 130) return true;
    return false;
  };

  // 1. Validate TL;DR (4 lines + start_with = 5 lines total)
  const rawLines = raw.tldr?.lines || [];
  const validTldrLines: DigestTldr['lines'] = [];
  for (const l of rawLines) {
    const text = (l?.text || '').replace(/\s+/g, ' ').trim();
    const pgs = cleanPages(l?.pages);
    if (!text || looksLikeTitleOrToc(text) || pgs.length === 0) {
      droppedCount += 1;
      continue;
    }
    if (validTldrLines.some((prev) => tokenJaccard(prev.text, text) >= 0.75)) {
      droppedCount += 1;
      continue;
    }
    validTldrLines.push({ text, pages: pgs, ocrWarning: hasOcrWarning(pgs) });
    if (validTldrLines.length >= 4) break;
  }

  // Ensure at least 4 lines from verified Stage 2 core ideas if model under-produced
  if (validTldrLines.length === 0 && fallbackPoint.text) {
    validTldrLines.push({
      text: fallbackPoint.text.split(/(?<=[.!?])\s+/)[0] || fallbackPoint.text,
      pages: fallbackPoint.pages,
      ocrWarning: hasOcrWarning(fallbackPoint.pages),
    });
  }
  for (const ci of fallbackCoreIdeas) {
    if (validTldrLines.length >= 4) break;
    if (validTldrLines.some((prev) => tokenJaccard(prev.text, ci.claim) >= 0.7)) continue;
    validTldrLines.push({
      text: ci.claim,
      pages: ci.pages,
      ocrWarning: hasOcrWarning(ci.pages),
    });
  }

  const swText = (raw.tldr?.start_with?.text || '')
    .replace(/^start\s+with\s*:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Pages are only borrowed from another item when its text is borrowed too; a line the
  // model wrote with no valid page stays unsourced (pages: []) instead of getting page 1.
  const swUsesModelText = Boolean(swText && !looksLikeTitleOrToc(swText));
  const swPages = swUsesModelText
    ? cleanPages(raw.tldr?.start_with?.pages)
    : cleanPages(fallbackCoreIdeas[0]?.pages);
  const tldr: DigestTldr = {
    lines: validTldrLines.slice(0, 4),
    start_with: {
      text: swUsesModelText
        ? swText
        : fallbackCoreIdeas[0]?.claim || 'Review the opening core principles first.',
      pages: swPages,
      ocrWarning: hasOcrWarning(swPages),
    },
  };

  // 2. Validate Summary (300-500 words structured)
  const rawPurposeText = (raw.summary?.purpose?.text || '').replace(/\s+/g, ' ').trim();
  const purposeText = (rawPurposeText || fallbackPoint.text || '').replace(/\s+/g, ' ').trim();
  const purposePages = rawPurposeText
    ? cleanPages(raw.summary?.purpose?.pages)
    : cleanPages(fallbackPoint.pages);
  const approach: DigestSummary['approach'] = [];
  for (const part of raw.summary?.approach || []) {
    const pTitle = (part?.part || '').replace(/\s+/g, ' ').trim();
    const pText = (part?.text || '').replace(/\s+/g, ' ').trim();
    const pgs = cleanPages(part?.pages);
    if (!pText || isMostlySymbolsOrNonWords(pText) || pgs.length === 0) {
      droppedCount += 1;
      continue;
    }
    approach.push({
      part: pTitle || `Part ${approach.length + 1}`,
      text: pText,
      pages: pgs,
      ocrWarning: hasOcrWarning(pgs),
    });
  }
  const afterReading = (raw.summary?.after_reading || '').replace(/\s+/g, ' ').trim();
  const limits: DigestSummary['limits'] = (raw.summary?.limits || [])
    .map((lm) => {
      const pgs = cleanPages(lm?.pages);
      return {
        text: (lm?.text || '').replace(/\s+/g, ' ').trim(),
        beyond_the_book: Boolean(lm?.beyond_the_book),
        pages: pgs,
        ocrWarning: hasOcrWarning(pgs),
      };
    })
    .filter((lm) => lm.text.length >= 12);

  const summaryWordCount =
    countWords(purposeText) +
    approach.reduce((sum, a) => sum + countWords(a.part) + countWords(a.text), 0) +
    countWords(afterReading) +
    limits.reduce((sum, l) => sum + countWords(l.text), 0);

  const summary: DigestSummary = {
    purpose: {
      text: purposeText,
      pages: purposePages,
      ocrWarning: hasOcrWarning(purposePages),
    },
    approach,
    after_reading: afterReading,
    limits,
    wordCount: summaryWordCount,
  };

  const chapterSummariesByTitle = new Map<string, string>();
  for (const cs of raw.summary?.chapter_summaries || []) {
    const ch = (cs?.chapter || '').trim().toLowerCase();
    const sum = (cs?.summary || '').replace(/\s+/g, ' ').trim();
    if (ch && sum.length >= 30) {
      chapterSummariesByTitle.set(ch, sum);
    }
  }

  // 3. Validate Key Insights (7-12, ranked, deduplicated, valid pages)
  const rawInsights = [...(raw.key_insights || [])].sort(
    (a, b) => (Number(a.rank) || 99) - (Number(b.rank) || 99)
  );
  const key_insights: DigestKeyInsight[] = [];
  for (const item of rawInsights) {
    const insight = (item?.insight || '').replace(/\s+/g, ' ').trim();
    const why = (item?.why_it_matters || '').replace(/\s+/g, ' ').trim();
    const apply = (item?.apply_it || '').replace(/\s+/g, ' ').trim();
    const pgs = cleanPages(item?.pages);
    if (
      !insight ||
      !why ||
      !apply ||
      pgs.length === 0 ||
      looksLikeTitleOrToc(insight)
    ) {
      droppedCount += 1;
      continue;
    }
    if (key_insights.some((prev) => tokenJaccard(prev.insight, insight) >= 0.7)) {
      droppedCount += 1;
      continue;
    }
    key_insights.push({
      id: `ki-${key_insights.length + 1}`,
      insight,
      why_it_matters: why,
      apply_it: apply,
      pages: pgs,
      rank: key_insights.length + 1,
      ocrWarning: hasOcrWarning(pgs),
      verificationStatus: 'unverified',
    });
    if (key_insights.length >= 12) break;
  }

  return {
    tldr,
    summary,
    key_insights,
    chapterSummariesByTitle,
    droppedCount,
  };
}

/**
 * Formats a human-readable date for "Built Dec 6, 2026".
 */
export function formatDigestDate(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return 'Recently';
  }
}

/**
 * Estimates reading time label by depth (Spec §3).
 */
export function getDigestDepthMeta(
  depth: 'brief' | 'core' | 'full',
  actualFullWords: number
): { label: string; readTime: string; subtitle: string } {
  const fullMins = Math.max(5, Math.min(60, Math.round(actualFullWords / 200)));
  const coreMins = Math.max(3, Math.min(20, Math.round(fullMins * 0.35)));
  if (depth === 'brief') {
    return {
      label: 'Brief',
      readTime: '~2 min',
      subtitle: 'The point + 5 highest-impact ideas',
    };
  }
  if (depth === 'core') {
    return {
      label: 'Core',
      readTime: `~${coreMins} min`,
      subtitle: 'Core ideas with reasoning, essential details, actions & traps',
    };
  }
  return {
    label: 'Full digest',
    readTime: fullMins >= 40 ? '~45–60 min' : `~${fullMins} min`,
    subtitle: 'Everything in Core + chapter map & supporting specifics',
  };
}

// ---------------------------------------------------------------------------------------
// Synthesis input budgeting (review of 1.0.1, finding 3). Chapter notes used to be cut with
// JSON.stringify(...).slice(0, 180000), which silently dropped the later chapters of a long
// book. Notes are now condensed evenly: every chapter keeps its most important notes first,
// and the result reports exactly what was left out.
// ---------------------------------------------------------------------------------------

export const SYNTHESIS_NOTES_BUDGET = 170_000;

export interface SynthesisChapterNotes {
  chapter: string;
  start_page: number;
  end_page: number;
  type?: string;
  items: Array<Record<string, unknown> & { importance?: number }>;
}

export interface SynthesisInputReport {
  chaptersTotal: number;
  chaptersRepresented: number;
  notesTotal: number;
  notesIncluded: number;
  condensed: boolean;
  /** Chapters with notes that contributed none (only when even their smallest note did not fit). */
  omittedChapters?: string[];
}

export function condenseChapterNotesForSynthesis(
  notes: SynthesisChapterNotes[],
  budgetChars = SYNTHESIS_NOTES_BUDGET
): { notes: SynthesisChapterNotes[]; report: SynthesisInputReport } {
  const notesTotal = notes.reduce((s, n) => s + n.items.length, 0);
  const chaptersWithNotes = notes.filter((n) => n.items.length > 0).length;
  if (JSON.stringify(notes).length <= budgetChars) {
    return {
      notes,
      report: { chaptersTotal: chaptersWithNotes, chaptersRepresented: chaptersWithNotes, notesTotal, notesIncluded: notesTotal, condensed: false },
    };
  }

  // Rank each chapter's notes: importance 3 → 1, then book order. Drop the verification
  // quote and dependency indexes, which synthesis does not need, to fit more notes.
  const ranked = notes.map((n) =>
    n.items
      .map((it, idx) => ({ it, idx }))
      .sort((a, b) => (Number(b.it.importance) || 2) - (Number(a.it.importance) || 2) || a.idx - b.idx)
      .map(({ it, idx }) => {
        const { quote: _q, depends_on: _d, ...rest } = it as Record<string, unknown>;
        return { idx, item: rest };
      })
  );
  type Pick = { idx: number; item: Record<string, unknown>; cost: number };
  const costed: Pick[][] = ranked.map((r) => r.map((p) => ({ ...p, cost: JSON.stringify(p.item).length + 1 })));
  const shell = (i: number) =>
    JSON.stringify({ chapter: notes[i].chapter, start_page: notes[i].start_page, end_page: notes[i].end_page, type: notes[i].type, items: [] }).length + 1;
  const shellTotal = 2 + notes.reduce((s, _n, i) => s + shell(i), 0);

  // Phase 1 (review of 1.0.2, finding 1): reserve one note for EVERY chapter before any
  // chapter gets a second. Each chapter starts with its best note; while that does not
  // fit, the chapter holding the largest reserved note swaps to its best-ranked smaller
  // note. Only if every chapter is already on its smallest note and it still does not
  // fit are chapters left out, largest first, and they are named in the report.
  const rep: Array<Pick | null> = costed.map((c) => c[0] ?? null);
  const total = () => shellTotal + rep.reduce((s, p) => s + (p ? p.cost : 0), 0);
  while (total() > budgetChars) {
    let swapAt = -1;
    for (let i = 0; i < rep.length; i++) {
      const cur = rep[i];
      if (!cur || !costed[i].some((p) => p.cost < cur.cost)) continue;
      if (swapAt < 0 || cur.cost > rep[swapAt]!.cost) swapAt = i;
    }
    if (swapAt < 0) break;
    const cur = rep[swapAt]!;
    rep[swapAt] = costed[swapAt].find((p) => p.cost < cur.cost)!;
  }
  while (total() > budgetChars) {
    let dropAt = -1;
    for (let i = 0; i < rep.length; i++) if (rep[i] && (dropAt < 0 || rep[i]!.cost > rep[dropAt]!.cost)) dropAt = i;
    if (dropAt < 0) break;
    rep[dropAt] = null;
  }

  // Phase 2: spend what is left round-robin, each chapter's next-best note in turn.
  const chosen: Pick[][] = rep.map((p) => (p ? [p] : []));
  let used = total();
  const maxRounds = Math.max(0, ...costed.map((r) => r.length));
  for (let r = 0; r < maxRounds; r++) {
    for (let i = 0; i < costed.length; i++) {
      if (!rep[i]) continue;
      const next = costed[i].find((p) => !chosen[i].includes(p) && used + p.cost <= budgetChars);
      if (!next) continue;
      chosen[i].push(next);
      used += next.cost;
    }
  }

  const condensed = notes.map((n, i) => ({
    ...n,
    items: chosen[i].sort((a, b) => a.idx - b.idx).map((c) => c.item),
  }));
  const notesIncluded = chosen.reduce((s, c) => s + c.length, 0);
  const omittedChapters = notes.filter((n, i) => n.items.length > 0 && chosen[i].length === 0).map((n) => n.chapter);
  return {
    notes: condensed,
    report: {
      chaptersTotal: chaptersWithNotes,
      chaptersRepresented: condensed.filter((n) => n.items.length > 0).length,
      notesTotal,
      notesIncluded,
      condensed: true,
      omittedChapters,
    },
  };
}

/**
 * Shrinks a JSON object to a size budget by removing whole array entries from the END of
 * the named arrays, in the order given (lowest priority first). Never cuts JSON text.
 */
export function fitArraysToBudget<T extends Record<string, unknown>>(
  obj: T,
  dropOrder: string[],
  budgetChars: number
): { value: T; removed: number } {
  const value = JSON.parse(JSON.stringify(obj)) as T;
  let removed = 0;
  for (const key of dropOrder) {
    const arr = value[key];
    if (!Array.isArray(arr)) continue;
    while (arr.length > 0 && JSON.stringify(value).length > budgetChars) {
      arr.pop();
      removed += 1;
    }
    if (JSON.stringify(value).length <= budgetChars) break;
  }
  return { value, removed };
}
