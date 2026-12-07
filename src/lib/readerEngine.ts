import { TTS_MAX_CHARS } from './speechChunks';
import type {
  ReaderFlag,
  ReaderNote,
  ReaderPreferences,
  StudyDocument,
} from '../types';

export type ReaderBlockType = 'heading' | 'paragraph' | 'list-item' | 'quote' | 'code';

export interface ReaderSentence {
  id: string;
  blockId: string;
  sectionIndex: number;
  sectionId: string;
  sectionTitle: string;
  refLabel: string;
  paragraphInSection: number;
  indexInBlock: number;
  ordinal: number;
  start: number;
  end: number;
  text: string;
  isCode: boolean;
  isHeading: boolean;
}

export interface ReaderBlock {
  id: string;
  type: ReaderBlockType;
  level?: number;
  sectionIndex: number;
  sectionId: string;
  sectionTitle: string;
  refLabel: string;
  paragraphInSection: number;
  text: string;
  sentences: ReaderSentence[];
}

export interface ReaderPage {
  key: string;
  pageNumber: number;
  label: string;
  sectionIndex: number;
  sectionTitle: string;
  refLabel: string;
  blockIds: string[];
  firstSentenceId: string;
  lastSentenceId: string;
  chars: number;
}

export interface ReaderDocumentIndex {
  docId: string;
  blocks: ReaderBlock[];
  sentences: ReaderSentence[];
  pages: ReaderPage[];
  sentenceById: Map<string, ReaderSentence>;
  blockById: Map<string, ReaderBlock>;
  pageBySentenceId: Map<string, ReaderPage>;
  sectionFirstSentenceId: Map<number, string>;
  sectionLastSentenceId: Map<number, string>;
  totalWords: number;
}

export interface BrowserVoiceInfo {
  id: string;
  name: string;
  lang: string;
  natural: boolean;
  offline: boolean;
}

export interface StudioVoiceInfo {
  id: ReaderPreferences['studioVoice'];
  name: string;
  tone: string;
  /** Which API key the voice needs. */
  provider: 'gemini' | 'openai' | 'kokoro';
}

export const STUDIO_VOICES: ReadonlyArray<StudioVoiceInfo> = [
  // Kokoro voices: run on this device, offline, no key (American = US, British = UK English)
  { id: 'kokoro:af_heart', name: 'Heart (US)', tone: 'Warm, natural narrator — best quality', provider: 'kokoro' },
  { id: 'kokoro:af_bella', name: 'Bella (US)', tone: 'Bright, expressive', provider: 'kokoro' },
  { id: 'kokoro:af_nicole', name: 'Nicole (US)', tone: 'Soft, close, calm', provider: 'kokoro' },
  { id: 'kokoro:af_sarah', name: 'Sarah (US)', tone: 'Clear, friendly', provider: 'kokoro' },
  { id: 'kokoro:af_aoede', name: 'Aoede (US)', tone: 'Light, smooth', provider: 'kokoro' },
  { id: 'kokoro:af_kore', name: 'Kore (US)', tone: 'Steady, clear', provider: 'kokoro' },
  { id: 'kokoro:am_michael', name: 'Michael (US)', tone: 'Warm male narrator', provider: 'kokoro' },
  { id: 'kokoro:am_fenrir', name: 'Fenrir (US)', tone: 'Deep male voice', provider: 'kokoro' },
  { id: 'kokoro:am_puck', name: 'Puck (US)', tone: 'Lively male voice', provider: 'kokoro' },
  { id: 'kokoro:bf_emma', name: 'Emma (UK)', tone: 'Clear British narrator', provider: 'kokoro' },
  { id: 'kokoro:bf_isabella', name: 'Isabella (UK)', tone: 'Warm British voice', provider: 'kokoro' },
  { id: 'kokoro:bm_george', name: 'George (UK)', tone: 'Mature British male', provider: 'kokoro' },
  { id: 'kokoro:bm_fable', name: 'Fable (UK)', tone: 'Storyteller British male', provider: 'kokoro' },
  { id: 'kokoro:bm_lewis', name: 'Lewis (UK)', tone: 'Calm British male', provider: 'kokoro' },
  // Gemini studio voices (need a Gemini key)
  { id: 'Kore', name: 'Kore', tone: 'Warm, clear study narrator', provider: 'gemini' },
  { id: 'Charon', name: 'Charon', tone: 'Deep, calm long-form reader', provider: 'gemini' },
  { id: 'Zephyr', name: 'Zephyr', tone: 'Crisp, articulate lecturer', provider: 'gemini' },
  { id: 'Puck', name: 'Puck', tone: 'Bright, engaging storyteller', provider: 'gemini' },
  { id: 'Fenrir', name: 'Fenrir', tone: 'Grounded, technical brief', provider: 'gemini' },
  { id: 'Sulafat', name: 'Sulafat', tone: 'Warm, friendly narrator', provider: 'gemini' },
  { id: 'Iapetus', name: 'Iapetus', tone: 'Clear, even explainer', provider: 'gemini' },
  { id: 'Sadaltager', name: 'Sadaltager', tone: 'Knowledgeable teacher', provider: 'gemini' },
  { id: 'Aoede', name: 'Aoede', tone: 'Light, breezy reader', provider: 'gemini' },
  { id: 'Achernar', name: 'Achernar', tone: 'Soft, relaxed long listen', provider: 'gemini' },
  { id: 'Gacrux', name: 'Gacrux', tone: 'Mature, steady voice', provider: 'gemini' },
  { id: 'Leda', name: 'Leda', tone: 'Youthful, energetic', provider: 'gemini' },
  // ChatGPT voices (need a ChatGPT / OpenAI key)
  { id: 'openai:marin', name: 'Marin', tone: 'Natural, warm narrator', provider: 'openai' },
  { id: 'openai:cedar', name: 'Cedar', tone: 'Natural, grounded narrator', provider: 'openai' },
  { id: 'openai:coral', name: 'Coral', tone: 'Friendly, clear', provider: 'openai' },
  { id: 'openai:sage', name: 'Sage', tone: 'Calm, thoughtful', provider: 'openai' },
  { id: 'openai:nova', name: 'Nova', tone: 'Bright, upbeat', provider: 'openai' },
  { id: 'openai:onyx', name: 'Onyx', tone: 'Deep, authoritative', provider: 'openai' },
  { id: 'openai:fable', name: 'Fable', tone: 'Expressive storyteller', provider: 'openai' },
  { id: 'openai:alloy', name: 'Alloy', tone: 'Neutral, balanced', provider: 'openai' },
  { id: 'openai:ash', name: 'Ash', tone: 'Steady, conversational', provider: 'openai' },
  { id: 'openai:ballad', name: 'Ballad', tone: 'Soft, melodic', provider: 'openai' },
  { id: 'openai:echo', name: 'Echo', tone: 'Smooth, even', provider: 'openai' },
  { id: 'openai:shimmer', name: 'Shimmer', tone: 'Light, gentle', provider: 'openai' },
  { id: 'openai:verse', name: 'Verse', tone: 'Lively, expressive', provider: 'openai' },
];

export const STUDIO_STYLES: ReadonlyArray<{
  id: ReaderPreferences['studioStyle'];
  label: string;
}> = [
  { id: 'clear', label: 'Clear Audiobook' },
  { id: 'calm', label: 'Calm Study' },
  { id: 'crisp', label: 'Technical Crisp' },
  { id: 'lecture', label: 'Instructor' },
];

export const DEFAULT_READER_PREFERENCES: ReaderPreferences = {
  engine: 'studio',
  studioVoice: 'kokoro:af_heart',
  studioStyle: 'clear',
  browserVoiceId: '',
  rate: 1.0,
  tone: 'system',
  font: 'serif',
  layout: 'scroll',
  fontSizePx: 18,
  lineSpacing: 1.75,
  skipCodeBlocks: true,
  announceHeadings: true,
  pauseOnFlag: false,
  pauseBetweenParagraphsMs: 550,
  pronunciationEnabled: true,
  techAcronymsEnabled: true,
  pronunciationList: '',
};

const READER_PREFS_STORAGE_KEY = 'fd_reader_prefs_v1';

export function loadReaderPreferences(): ReaderPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_READER_PREFERENCES };
  try {
    const raw = localStorage.getItem(READER_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_READER_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<ReaderPreferences>;
    return {
      ...DEFAULT_READER_PREFERENCES,
      ...parsed,
      rate: Math.min(2.5, Math.max(0.7, Number(parsed.rate ?? 1.0) || 1.0)),
      fontSizePx: Math.min(28, Math.max(14, Number(parsed.fontSizePx ?? 18) || 18)),
      lineSpacing: Math.min(2.2, Math.max(1.3, Number(parsed.lineSpacing ?? 1.75) || 1.75)),
    };
  } catch {
    return { ...DEFAULT_READER_PREFERENCES };
  }
}

export function saveReaderPreferences(prefs: ReaderPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(READER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

// ============================================================================
// Abbreviation-aware Sentence Segmentation (ported from rock0ne/readaloud)
// ============================================================================

const ALWAYS_JOIN = new Set([
  'Mr.', 'Mrs.', 'Ms.', 'Dr.', 'Prof.', 'Sr.', 'Jr.', 'St.', 'Mt.', 'Rev.',
  'Gen.', 'Col.', 'Lt.', 'Capt.', 'Sgt.', 'Sen.', 'Rep.', 'Gov.', 'Pres.',
  'e.g.', 'i.e.', 'etc.', 'vs.', 'cf.', 'al.', 'No.', 'Fig.', 'Sec.', 'Ch.',
  'Vol.', 'Rev.', 'SP.', 'p.', 'pp.', 'v.',
]);

const JOIN_IF_LOWER = new Set([
  'no.', 'fig.', 'sec.', 'ch.', 'vol.', 'ed.', 'est.', 'approx.', 'min.', 'max.', 'dept.',
]);

const CLOSERS_ONLY = /^[\s"'”’)\]}.,;:!?]+$/;

interface RawSegment {
  start: number;
  end: number;
  text: string;
}

function lastToken(s: string): string {
  const parts = s.trim().split(/\s+/);
  const tok = parts[parts.length - 1] ?? '';
  return tok.replace(/^["“‘(\[]+/, '');
}

function rawSentenceSegments(source: string): RawSegment[] {
  const trimmed = source.trim();
  if (!trimmed) return [];

  const segs: RawSegment[] = [];
  const IntlAny = Intl as unknown as {
    Segmenter?: new (
      locale: string,
      opts: { granularity: 'sentence' }
    ) => { segment: (input: string) => Iterable<{ segment: string; index: number }> };
  };

  if (typeof IntlAny.Segmenter === 'function') {
    const segmenter = new IntlAny.Segmenter('en', { granularity: 'sentence' });
    for (const part of segmenter.segment(source)) {
      const leadMatch = part.segment.match(/^\s*/);
      const trailMatch = part.segment.match(/\s*$/);
      const lead = leadMatch ? leadMatch[0].length : 0;
      const trail = trailMatch ? trailMatch[0].length : 0;
      const start = part.index + lead;
      const end = part.index + part.segment.length - trail;
      if (end > start) {
        segs.push({ start, end, text: source.slice(start, end) });
      }
    }
  } else {
    const regex = /[^.!?]+(?:[.!?]+["”’)\]]*|$)/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(source)) !== null) {
      const chunk = m[0];
      const lead = chunk.length - chunk.trimStart().length;
      const trail = chunk.length - chunk.trimEnd().length;
      const start = m.index + lead;
      const end = m.index + chunk.length - trail;
      if (end > start) {
        segs.push({ start, end, text: source.slice(start, end) });
      }
    }
  }

  if (segs.length === 0) {
    const start = source.indexOf(trimmed);
    return [{ start, end: start + trimmed.length, text: trimmed }];
  }

  // Merge abbreviations & stray closers
  const merged: RawSegment[] = [];
  for (const seg of segs) {
    const prev = merged[merged.length - 1];
    if (prev) {
      const tok = lastToken(prev.text);
      const nextFirst = seg.text[0] ?? '';
      const tinyOrClosers = CLOSERS_ONLY.test(seg.text) || seg.text.length < 2;
      const abbrevJoin =
        ALWAYS_JOIN.has(tok) ||
        (JOIN_IF_LOWER.has(tok.toLowerCase()) && /[a-z0-9]/.test(nextFirst)) ||
        /\b(?:NIST|SP|ISO|IEC|RFC|CVE)\s*$/i.test(prev.text);
      if (tinyOrClosers || abbrevJoin) {
        prev.end = seg.end;
        prev.text = source.slice(prev.start, prev.end);
        continue;
      }
    }
    merged.push({ ...seg });
  }
  return merged;
}

// ============================================================================
// Structured Block Builder & Pagination
// ============================================================================

const CODE_LINE_PATTERN =
  /^(?:\$\s+|#\s+[a-z0-9_./-]+|PS\s+[A-Z]:\\|C:\\>|(?:sudo|nmap|curl|wget|ssh|scp|grep|awk|sed|find|chmod|chown|iptables|netstat|ss|tcpdump|openssl|python3?|pip|docker|kubectl|git|powershell|Get-|Set-|New-|Invoke-|nc|ncat|msfconsole|hydra|john|hashcat|sqlmap|gobuster|ffuf|dig|nslookup|whois|tshark|certutil|reg\s+query|wmic|sc\s+query|schtasks|netsh)\b)/i;

function classifyParagraph(raw: string): { type: ReaderBlockType; text: string; level?: number } {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    const cleaned = trimmed.replace(/^```[a-zA-Z0-9_-]*\n?/, '').replace(/\n?```$/, '');
    return { type: 'code', text: cleaned.trim() || trimmed };
  }
  if (/^#{1,4}\s+/.test(trimmed)) {
    const match = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (match) {
      return { type: 'heading', level: match[1].length, text: match[2].trim() };
    }
  }
  if (/^>\s+/.test(trimmed)) {
    return { type: 'quote', text: trimmed.replace(/^>\s+/gm, '').trim() };
  }
  if (/^(?:[-*•▪◦]|\d+[.)])\s+/.test(trimmed) && !trimmed.includes('\n\n')) {
    return { type: 'list-item', text: trimmed.replace(/^(?:[-*•▪◦])\s+/, '').trim() };
  }

  const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
  const codeHits = lines.filter((l) => CODE_LINE_PATTERN.test(l)).length;
  if (lines.length >= 1 && codeHits >= Math.ceil(lines.length * 0.65) && trimmed.length < 700) {
    return { type: 'code', text: trimmed };
  }

  return { type: 'paragraph', text: trimmed };
}

function splitIntoRawBlocks(content: string): Array<{ type: ReaderBlockType; text: string; level?: number }> {
  const normalized = content.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const blocks: Array<{ type: ReaderBlockType; text: string; level?: number }> = [];
  const fenceRegex = /```[\s\S]*?```/g;
  let cursor = 0;
  let m: RegExpExecArray | null;

  const pushProse = (prose: string) => {
    const chunks = prose
      .split(/\n{2,}/)
      .map((c) => c.trim())
      .filter(Boolean);
    for (const chunk of chunks) {
      // Split bullet lists that sit on adjacent single newlines into crisp list-items
      const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
      const bulletLines = lines.filter((l) => /^(?:[-*•▪◦]|\d+[.)])\s+/.test(l)).length;
      if (lines.length > 1 && bulletLines >= Math.ceil(lines.length * 0.7)) {
        for (const line of lines) {
          blocks.push(classifyParagraph(line));
        }
      } else {
        blocks.push(classifyParagraph(chunk));
      }
    }
  };

  while ((m = fenceRegex.exec(normalized)) !== null) {
    if (m.index > cursor) {
      pushProse(normalized.slice(cursor, m.index));
    }
    blocks.push(classifyParagraph(m[0]));
    cursor = m.index + m[0].length;
  }
  if (cursor < normalized.length) {
    pushProse(normalized.slice(cursor));
  }

  return blocks;
}

const TARGET_PAGE_CHARS = 2100;

export function buildReaderDocument(doc: StudyDocument): ReaderDocumentIndex {
  const blocks: ReaderBlock[] = [];
  const sentences: ReaderSentence[] = [];
  const sentenceById = new Map<string, ReaderSentence>();
  const blockById = new Map<string, ReaderBlock>();
  const sectionFirstSentenceId = new Map<number, string>();
  const sectionLastSentenceId = new Map<number, string>();

  let blockCounter = 0;
  let ordinal = 0;
  let totalWords = 0;

  doc.sections.forEach((sec, secIdx) => {
    let paraInSec = 0;

    // Add a clean section heading block first
    const headingId = `b${blockCounter++}`;
    const headingText = sec.title?.trim() || sec.refLabel || `Section ${secIdx + 1}`;
    const headingSentId = `${headingId}.s0`;
    const headingSent: ReaderSentence = {
      id: headingSentId,
      blockId: headingId,
      sectionIndex: secIdx,
      sectionId: sec.id,
      sectionTitle: headingText,
      refLabel: sec.refLabel,
      paragraphInSection: 0,
      indexInBlock: 0,
      ordinal: ordinal++,
      start: 0,
      end: headingText.length,
      text: headingText,
      isCode: false,
      isHeading: true,
    };
    const headingBlock: ReaderBlock = {
      id: headingId,
      type: 'heading',
      level: 1,
      sectionIndex: secIdx,
      sectionId: sec.id,
      sectionTitle: headingText,
      refLabel: sec.refLabel,
      paragraphInSection: 0,
      text: headingText,
      sentences: [headingSent],
    };

    blocks.push(headingBlock);
    blockById.set(headingId, headingBlock);
    sentences.push(headingSent);
    sentenceById.set(headingSentId, headingSent);
    sectionFirstSentenceId.set(secIdx, headingSentId);
    sectionLastSentenceId.set(secIdx, headingSentId);
    totalWords += headingText.split(/\s+/).filter(Boolean).length;

    const rawBlocks = splitIntoRawBlocks(sec.content || '');
    for (const rb of rawBlocks) {
      paraInSec += 1;
      const blockId = `b${blockCounter++}`;
      const isCode = rb.type === 'code';
      const isHeading = rb.type === 'heading';

      const segs: RawSegment[] = isCode
        ? [{ start: 0, end: rb.text.length, text: rb.text }]
        : rawSentenceSegments(rb.text);

      const blockSentences: ReaderSentence[] = segs.map((seg, sIdx) => {
        const sid = `${blockId}.s${sIdx}`;
        const sent: ReaderSentence = {
          id: sid,
          blockId,
          sectionIndex: secIdx,
          sectionId: sec.id,
          sectionTitle: headingText,
          refLabel: sec.refLabel,
          paragraphInSection: paraInSec,
          indexInBlock: sIdx,
          ordinal: ordinal++,
          start: seg.start,
          end: seg.end,
          text: seg.text,
          isCode,
          isHeading,
        };
        sentences.push(sent);
        sentenceById.set(sid, sent);
        sectionLastSentenceId.set(secIdx, sid);
        return sent;
      });

      const block: ReaderBlock = {
        id: blockId,
        type: rb.type,
        level: rb.level,
        sectionIndex: secIdx,
        sectionId: sec.id,
        sectionTitle: headingText,
        refLabel: sec.refLabel,
        paragraphInSection: paraInSec,
        text: rb.text,
        sentences: blockSentences,
      };
      blocks.push(block);
      blockById.set(blockId, block);
      totalWords += rb.text.split(/\s+/).filter(Boolean).length;
    }
  });

  // Build readable book pages (starting new page on new section or char budget)
  const pages: ReaderPage[] = [];
  const pageBySentenceId = new Map<string, ReaderPage>();
  let current: ReaderPage | null = null;
  let pageCount = 0;

  for (const b of blocks) {
    const startFresh =
      !current ||
      current.sectionIndex !== b.sectionIndex ||
      (current.chars > 0 && current.chars + b.text.length > TARGET_PAGE_CHARS);

    if (startFresh || !current) {
      pageCount += 1;
      current = {
        key: `s${b.sectionIndex}p${pageCount}`,
        pageNumber: pageCount,
        label: String(pageCount),
        sectionIndex: b.sectionIndex,
        sectionTitle: b.sectionTitle,
        refLabel: b.refLabel,
        blockIds: [],
        firstSentenceId: '',
        lastSentenceId: '',
        chars: 0,
      };
      pages.push(current);
    }

    current.blockIds.push(b.id);
    current.chars += b.text.length;
    for (const s of b.sentences) {
      if (!current.firstSentenceId) current.firstSentenceId = s.id;
      current.lastSentenceId = s.id;
      pageBySentenceId.set(s.id, current);
    }
  }

  return {
    docId: doc.id,
    blocks,
    sentences,
    pages,
    sentenceById,
    blockById,
    pageBySentenceId,
    sectionFirstSentenceId,
    sectionLastSentenceId,
    totalWords,
  };
}

export function getPageSpread(pages: ReaderPage[], currentPage: ReaderPage, twoUp: boolean): ReaderPage[] {
  const idx = pages.indexOf(currentPage);
  if (!twoUp || idx < 0) return [currentPage];
  const start = idx - (idx % 2);
  return pages.slice(start, start + 2);
}

// ============================================================================
// Pronunciation Engine (ported from rock0ne/readaloud + security/tech hints)
// ============================================================================

const TECH_ACRONYM_HINTS: Record<string, string> = {
  NIST: 'nist',
  OSCAL: 'oss-cal',
  SIEM: 'seem',
  SOAR: 'sore',
  MITRE: 'miter',
  CISSP: 'sis-pee',
  CISA: 'see-sah',
  CySA: 'sigh-sah',
  CVE: 'C. V. E.',
  CVSS: 'C. V. S. S.',
  OWASP: 'oh-wasp',
  RBAC: 'are-back',
  ABAC: 'ay-back',
  TLS: 'T. L. S.',
  mTLS: 'mutual T. L. S.',
  HTTPS: 'H. T. T. P. S.',
  SQLi: 'S. Q. L. injection',
  XSS: 'cross-site scripting',
  EDR: 'E. D. R.',
  XDR: 'X. D. R.',
  SOC: 'sock',
  IOC: 'I. O. C.',
  TTP: 'T. T. P.',
  TTPs: 'T. T. P.s',
  GRC: 'G. R. C.',
  IPE: 'I. P. E.',
  kubectl: 'kube-control',
  nmap: 'en-map',
  sudo: 'sue-doo',
  chmod: 'change-mod',
  chown: 'change-own',
};

export function parsePronunciations(list: string): {
  rules: Map<string, string>;
  error: string | null;
} {
  if (list.length > 20000) {
    return { rules: new Map(), error: 'Pronunciation list is limited to 20,000 characters.' };
  }
  const rules = new Map<string, string>();
  for (const [i, raw] of list.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    const word = line.slice(0, at).trim();
    const spoken = line.slice(at + 1).trim();
    if (
      at < 1 ||
      !word ||
      !spoken ||
      word.length > 100 ||
      spoken.length > 200 ||
      /[<>=\u0000-\u001f]/.test(word + spoken)
    ) {
      return {
        rules,
        error: `Line ${i + 1}: use word = spoken spelling (plain text).`,
      };
    }
    if (rules.size >= 200) {
      return { rules, error: 'Use at most 200 custom pronunciation entries.' };
    }
    rules.set(word, spoken);
  }
  return { rules, error: null };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isWordChar = (ch: string) => /[\p{L}\p{N}_]/u.test(ch);

export function applyPronunciationHints(
  text: string,
  opts: { enabled: boolean; techAcronyms: boolean; list: string }
): string {
  const { rules: custom } = parsePronunciations(opts.list);
  const customKeys = [...custom.keys()].sort((a, b) => b.length - a.length).map(escapeRegex);
  const pattern = new RegExp([...customKeys, '[A-Za-z][A-Za-z0-9]*'].join('|'), 'gu');

  return text.replace(pattern, (word: string, offset: number) => {
    if (
      (offset > 0 && isWordChar(text[offset - 1]!)) ||
      isWordChar(text[offset + word.length] ?? '')
    ) {
      return word;
    }
    if (custom.has(word)) return custom.get(word)!;
    if (opts.techAcronyms && TECH_ACRONYM_HINTS[word]) {
      return TECH_ACRONYM_HINTS[word];
    }
    if (!opts.enabled) return word;

    const before = text.slice(Math.max(0, offset - 90), offset).toLowerCase();
    const after = text.slice(offset + word.length, offset + word.length + 90).toLowerCase();
    const w = word.toLowerCase();

    if (['OT', 'IT', 'US', 'WHO'].includes(word)) {
      return word.split('').join('. ') + (after.startsWith('.') ? '' : '.');
    }
    if (w === 'live') {
      if (
        /\b(go|goes|going|went|gone|come|comes|came)\s+$/.test(before) ||
        /^[-–]/.test(after) ||
        /^\s+(systems?|data|events?|alerts?|environments?|telemetry|feeds?|streams?|traffic|services?|production|demos?)\b/.test(
          after
        )
      ) {
        return 'lyve';
      }
      if (
        /\b(i|you|we|they|to|can|could|will|would|should|must|where)\s+$/.test(before) ||
        /^\s+(in|with|at|abroad|alone|together|here|there)\b/.test(after)
      ) {
        return 'liv';
      }
    }
    if (w === 'read') {
      if (/\b(have|has|had|already|yesterday)\s+(?:just\s+)?$/.test(before)) return 'red';
      if (/\b(to|will|can|please|must|should)\s+$/.test(before)) return 'reed';
    }
    if (w === 'lead') {
      if (/\b(made\s+of|molten|heavy\s+metal)\s+$/.test(before) || /^\s+(pipes?|metal)\b/.test(after)) {
        return 'led';
      }
      if (/\b(to|will|can|please|must|should)\s+$/.test(before) || /^\s+(the\s+team|analyst|engineer)\b/.test(after)) {
        return 'leed';
      }
    }
    if (w === 'close') {
      if (/\b(to|please|will|can|must)\s+$/.test(before) || /^\s+(the\s+(door|window|ticket|case)|it)\b/.test(after)) {
        return 'cloze';
      }
    }
    if (w === 'record') {
      if (/\b(to|please|will|can|must|should)\s+$/.test(before)) return 'recórd';
    }
    if (w === 'use') {
      if (/\b(to|please|will|can|must|should|i|we|they|you)\s+$/.test(before)) return 'yooz';
      if (/\b(the|a|its|in|for|of)\s+$/.test(before)) return 'yooss';
    }
    return word;
  });
}

// ============================================================================
// Dual-Engine Speech Playback (Gemini 3.8 Studio Neural TTS + Browser Voices)
// ============================================================================

function isNaturalBrowserVoice(v: SpeechSynthesisVoice): boolean {
  const n = `${v.name} ${v.voiceURI}`.toLowerCase();
  return /natural|neural|online|aria|jenny|sonia|ryan|libby|guy|emma|samantha|daniel|google us english|google uk english/.test(
    n
  );
}

export function listBrowserVoices(online: boolean): BrowserVoiceInfo[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const raw = window.speechSynthesis.getVoices();
  const out: BrowserVoiceInfo[] = [];
  for (const v of raw) {
    if (!online && !v.localService) continue;
    out.push({
      id: v.voiceURI || v.name,
      name: v.name,
      lang: v.lang,
      natural: isNaturalBrowserVoice(v),
      offline: v.localService,
    });
  }
  return out.sort((a, b) => {
    const aEn = /^en/i.test(a.lang) ? 0 : 1;
    const bEn = /^en/i.test(b.lang) ? 0 : 1;
    if (aEn !== bEn) return aEn - bEn;
    if (a.natural !== b.natural) return a.natural ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

let activeUtteranceRef: SpeechSynthesisUtterance | null = null;

export function speakWithBrowserVoice(
  text: string,
  opts: { voiceId?: string; rate: number },
  signal: AbortSignal
): Promise<void> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.reject(new Error('Browser speech synthesis is unavailable.'));
  }
  if (signal.aborted) return Promise.resolve();

  const synth = window.speechSynthesis;
  const rate = Math.min(2.0, Math.max(0.6, opts.rate));
  const utterance = new SpeechSynthesisUtterance(text);
  const allVoices = synth.getVoices();
  const chosen =
    allVoices.find((v) => (v.voiceURI || v.name) === opts.voiceId) ??
    allVoices.find((v) => /^en/i.test(v.lang) && isNaturalBrowserVoice(v)) ??
    allVoices.find((v) => /^en/i.test(v.lang)) ??
    allVoices[0] ??
    null;

  if (chosen) {
    utterance.voice = chosen;
    utterance.lang = chosen.lang;
  } else {
    utterance.lang = 'en-US';
  }
  utterance.rate = rate;
  utterance.pitch = 1;
  activeUtteranceRef = utterance;

  const expectedMs = Math.max(1200, (text.length / (14 * rate)) * 1000);

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      signal.removeEventListener('abort', onAbort);
      if (activeUtteranceRef === utterance) activeUtteranceRef = null;
      fn();
    };

    const onAbort = () => {
      finish(() => {
        synth.cancel();
        resolve();
      });
    };

    const watchdog = setTimeout(() => {
      finish(() => {
        synth.cancel();
        reject(new Error('Browser voice stalled. Try switching voice or Studio Neural mode.'));
      });
    }, expectedMs * 2.5 + 4500);

    signal.addEventListener('abort', onAbort, { once: true });

    utterance.onend = () => finish(resolve);
    utterance.onerror = (ev) => {
      if (ev.error === 'canceled' || ev.error === 'interrupted') {
        finish(resolve);
      } else {
        finish(() => reject(new Error(`Browser voice error: ${ev.error}`)));
      }
    };

    if (synth.paused) synth.resume();
    synth.cancel();
    synth.speak(utterance);
  });
}

// LRU Audio Cache for Gemini 3.8 Studio Neural TTS WAV blobs
const STUDIO_CACHE_LIMIT = 45;
const studioAudioCache = new Map<string, Blob>();
const studioInflight = new Map<string, Promise<Blob>>();

function studioCacheKey(voice: string, style: string, text: string): string {
  return `${voice}|${style}|${text}`;
}

export async function fetchStudioTtsBlob(
  text: string,
  voiceName: ReaderPreferences['studioVoice'],
  style: ReaderPreferences['studioStyle'],
  signal?: AbortSignal
): Promise<Blob> {
  const key = studioCacheKey(voiceName, style, text);
  const hit = studioAudioCache.get(key);
  if (hit) {
    studioAudioCache.delete(key);
    studioAudioCache.set(key, hit);
    return hit;
  }

  const existing = studioInflight.get(key);
  if (existing && !signal?.aborted) {
    return existing;
  }

  // Callers split text with chunkForSpeech. An over-long chunk is refused, never cut short.
  if (text.length > TTS_MAX_CHARS) {
    throw new Error(`Speech chunk too long (${text.length} characters).`);
  }

  const reqPromise = (async () => {
    if (voiceName.startsWith('kokoro:')) {
      const { kokoroSpeak } = await import('./kokoro/kokoroClient');
      const wav = await kokoroSpeak(text, voiceName.slice(7), signal);
      studioAudioCache.set(key, wav);
      if (studioAudioCache.size > STUDIO_CACHE_LIMIT) {
        const oldestKey = studioAudioCache.keys().next().value;
        if (oldestKey) studioAudioCache.delete(oldestKey);
      }
      return wav;
    }
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        voiceName,
        style,
      }),
      signal,
    });
    if (!res.ok) {
      let msg = `Neural voice request failed (HTTP ${res.status})`;
      try {
        const errJson = (await res.json()) as { error?: string };
        if (errJson?.error) msg = errJson.error;
      } catch {
        // ignore non-json error
      }
      throw new Error(msg);
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('audio')) {
      throw new Error('Speech server returned an unexpected response.');
    }
    const blob = await res.blob();
    studioAudioCache.set(key, blob);
    if (studioAudioCache.size > STUDIO_CACHE_LIMIT) {
      const oldestKey = studioAudioCache.keys().next().value;
      if (oldestKey) studioAudioCache.delete(oldestKey);
    }
    return blob;
  })();

  studioInflight.set(key, reqPromise);
  try {
    return await reqPromise;
  } finally {
    if (studioInflight.get(key) === reqPromise) {
      studioInflight.delete(key);
    }
  }
}

export function playAudioBlob(
  blob: Blob,
  rate: number,
  signal: AbortSignal,
  onAudioElement?: (el: HTMLAudioElement | null) => void
): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.playbackRate = Math.min(2.5, Math.max(0.7, rate));
  if ('preservesPitch' in audio) {
    (audio as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = true;
  }
  onAudioElement?.(audio);

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      onAudioElement?.(null);
      audio.onended = null;
      audio.onerror = null;
      signal.removeEventListener('abort', onAbort);
      URL.revokeObjectURL(url);
    };
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };
    const onAbort = () => {
      audio.pause();
      audio.src = '';
      finish(resolve);
    };

    signal.addEventListener('abort', onAbort, { once: true });
    audio.onended = () => finish(resolve);
    audio.onerror = () => finish(() => reject(new Error('Audio playback failed.')));

    audio.play().catch((err) => {
      finish(() => reject(err instanceof Error ? err : new Error('Audio playback blocked.')));
    });
  });
}

// ============================================================================
// Markdown Exporters (faithful to rock0ne/readaloud corrections.md & notes.md)
// ============================================================================

function safeFileSlug(title: string): string {
  return (
    title
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'document'
  );
}

function formatStamp(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function buildCorrectionsMarkdown(
  doc: StudyDocument,
  flags: ReaderFlag[],
  index: ReaderDocumentIndex,
  includeDismissed = false
): { filename: string; markdown: string } {
  const sorted = [...flags]
    .filter((f) => includeDismissed || f.status !== 'dismissed')
    .sort((a, b) => {
      const oa = index.sentenceById.get(a.sentenceId)?.ordinal ?? Number.MAX_SAFE_INTEGER;
      const ob = index.sentenceById.get(b.sentenceId)?.ordinal ?? Number.MAX_SAFE_INTEGER;
      return oa - ob || a.createdAt - b.createdAt;
    });

  const openCount = sorted.filter((f) => f.status === 'open').length;
  const fixedCount = sorted.filter((f) => f.status === 'fixed').length;

  const lines: string[] = [
    `# Corrections — ${doc.title}`,
    '',
    `Generated ${formatStamp()}. ${sorted.length} flag${sorted.length === 1 ? '' : 's'} (${openCount} open, ${fixedCount} fixed).`,
    `Source: ${doc.title} (${doc.version})`,
  ];

  let lastSec: number | null = null;
  sorted.forEach((f, i) => {
    if (f.sectionIndex !== lastSec) {
      lastSec = f.sectionIndex;
      lines.push('', `## ${f.sectionTitle || `Section ${f.sectionIndex + 1}`} (${f.refLabel})`);
    }
    const page = index.pageBySentenceId.get(f.sentenceId)?.label;
    lines.push(
      '',
      `### ${i + 1}. Paragraph ${f.paragraphInSection}${page ? ` · Page ${page}` : ''}`,
      '',
      `> ${f.quote.replace(/\n/g, ' ')}`,
      '',
      `- Note: ${f.note.trim() || '—'}`,
      `- Fix: ${f.fixedText.trim() || '—'}`,
      `- Status: ${f.status}`
    );
  });

  return {
    filename: `corrections-${safeFileSlug(doc.title)}.md`,
    markdown: lines.join('\n') + '\n',
  };
}

export function buildNotesMarkdown(
  doc: StudyDocument,
  notes: ReaderNote[],
  index: ReaderDocumentIndex
): { filename: string; markdown: string } {
  const sorted = [...notes].sort((a, b) => {
    const oa = index.sentenceById.get(a.sentenceId)?.ordinal ?? Number.MAX_SAFE_INTEGER;
    const ob = index.sentenceById.get(b.sentenceId)?.ordinal ?? Number.MAX_SAFE_INTEGER;
    return oa - ob || a.createdAt - b.createdAt;
  });

  const lines: string[] = [
    `# Reading Notes — ${doc.title}`,
    '',
    `Generated ${formatStamp()}. ${sorted.length} note${sorted.length === 1 ? '' : 's'}.`,
    `Source: ${doc.title} (${doc.version})`,
  ];

  let lastSec: number | null = null;
  for (const n of sorted) {
    if (n.sectionIndex !== lastSec) {
      lastSec = n.sectionIndex;
      lines.push('', `## ${n.sectionTitle || `Section ${n.sectionIndex + 1}`} (${n.refLabel})`);
    }
    const page = index.pageBySentenceId.get(n.sentenceId)?.label;
    lines.push(
      '',
      `### Paragraph ${n.paragraphInSection}${page ? ` · Page ${page}` : ''}${n.source === 'ai' ? ' · AI Study Tutor' : ''}`,
      '',
      `> ${n.quote.replace(/\n/g, ' ')}`
    );
    if (n.text.trim()) {
      lines.push('', n.text.trim());
    }
    if (n.sketch) {
      lines.push('', `![Handwritten Sketch](${n.sketch})`);
    }
  }

  return {
    filename: `notes-${safeFileSlug(doc.title)}.md`,
    markdown: lines.join('\n') + '\n',
  };
}
