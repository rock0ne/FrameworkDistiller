import type {
  BookDigest,
  DigestAction,
  DigestBookType,
  DigestChapterDef,
  DigestChapterMapEntry,
  DigestChapterType,
  DigestCoreIdea,
  DigestCoverageQuestion,
  DigestCrossBookLink,
  DigestDetail,
  DigestKeyInsight,
  DigestSummaryApproachPart,
  DigestTldrLine,
  DigestWatchOut,
  StudyDocument,
} from '../types';
import {
  applyDeterministicVerification,
  computeTargetDigestWords,
  countDigestWords,
  fuzzyQuoteMatchesPages,
  isMostlySymbolsOrNonWords,
  normalizeAndSplitChapters,
  prepareBookPages,
  validateBriefPackDeterministic,
} from './digestPipeline';
import type { PreparedPage } from './digestPipeline';
import type { DigestBuildProgress } from './digestRunner';
import { extractOfflineHandsOnCommands } from './localExtract';
import {
  EXPLANATORY_VERB_REGEX,
  isFrontMatterOrBoilerplate,
  isHeadingOrTitleFragment,
  isOcrNoiseLine,
  normalizeForComparison,
  pickCleanSectionTitle,
  sanitizeExtractedText,
  stripRepeatingHeadersFooters,
  TITLE_STOPWORDS,
  tokenJaccard,
} from './textClean';

const EXTRA_STOPWORDS = new Set([
  ...TITLE_STOPWORDS,
  'also', 'very', 'more', 'most', 'some', 'many', 'each', 'other', 'only', 'both',
  'into', 'does', 'doing', 'done', 'make', 'made', 'take', 'taken', 'give', 'given',
  'just', 'like', 'well', 'even', 'back', 'still', 'here', 'there', 'they', 'them',
  'your', 'ours', 'ourselves', 'their', 'theirs', 'what', 'which', 'whose', 'whom',
  'because', 'since', 'until', 'while', 'although', 'though', 'whether', 'however',
  'therefore', 'thus', 'hence', 'furthermore', 'moreover', 'example', 'examples',
  'following', 'below', 'above', 'table', 'figure', 'note', 'notes', 'book', 'text',
  'information', 'system', 'systems', 'organization', 'organizations', 'process',
  'using', 'used', 'uses', 'need', 'needs', 'help', 'helps', 'work', 'works',
]);

const ABBREV_PROTECT_RE =
  /\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|e\.g|i\.e|etc|vs|Fig|Sec|Ch|Vol|Rev|No|p|pp|U\.S)\./gi;

// Strict directive/actionable sentence matcher: requires either an imperative verb opener
// or a normative modal ("must/should/shall/need to + verb") — never matches bare nouns like "log management".
const IMPERATIVE_START_RE =
  /^(?:(?:Always|First,?|Next,?|Finally,?|Before\s+[^,]{3,48},|When\s+[^,]{3,48},|During\s+[^,]{3,48},|To\s+[a-z]{3,18}\s+[^,]{3,48},)\s+)?(?:Verify|Configure|Enable|Disable|Audit|Monitor|Restrict|Enforce|Implement|Establish|Deploy|Inspect|Validate|Review|Collect|Correlate|Isolate|Revoke|Rotate|Encrypt|Segment|Block|Capture|Baseline|Map|Define|Identify|Document|Maintain|Update|Patch|Test|Scan|Watch|Check|Confirm|Forward|Ensure|Set|Use|Run|Execute|Prioritize|Build|Create|Track|Inventory|Triage|Hunt|Tune|Filter|Centralize|Separate|Require|Apply|Limit|Avoid|Never|Do\s+not)\b/;

const DIRECTIVE_MODAL_RE =
  /\b(?:must|shall|should|need\s+to|needs\s+to|ought\s+to|is\s+required\s+to|are\s+required\s+to|recommended\s+to|make\s+sure\s+to|be\s+sure\s+to|it\s+is\s+(?:critical|essential|important)\s+to)\s+(?:be\s+|not\s+|always\s+|never\s+)?[a-z]{3,}\b/i;

const WARNING_CUE_RE =
  /\b(?:avoid|never|do\s+not|don't|warning|caution|pitfall|trap|false\s+positive|misconception|fails?\s+to|failure\s+mode|vulnerab(?:le|ility)|replay\s+attack|bypass(?:es|ed|ing)?|limitation|caveat|blind\s+spot|tamper(?:ing|ed)?|compromis(?:e|ed|ing)|mistake|not\s+a\s+certification|not\s+a\s+maturity|cannot\s+stop|does\s+not\s+(?:protect|stop|prevent|guarantee)|alert\s+fatigue|roll\s+over|truncated)\b/i;

const EXPLANATION_CUE_RE =
  /\b(?:because|therefore|since|means\s+that|ensures?\s+that|prevents?|enables?|allows?|requires?|separates?|combines?|replaces?|protects?|detects?|indicates?|signals?|determines?|drives?|connects?|links?|reduces?|eliminates?|mandates?|establishes?|defines?|provides?|correlates?|identifies?)\b/i;

const DANGLING_OPENER_RE =
  /^(?:But|And|Or|So|Yet|Nor|However|Nevertheless|Meanwhile|Furthermore|Moreover|Also|Then|Still|Instead|Likewise|Otherwise|Thus|Hence|Therefore|Specifically|For\s+example|For\s+instance|In\s+addition|On\s+the\s+other\s+hand|As\s+a\s+result|At\s+that\s+time|In\s+that\s+case|That\s+(?:is|was|means|said)|This\s+(?:is|was|means|phase|step|chapter|section|book|table|figure|diagram|approach|method|list)\b|These\s+(?:are|were|include|steps|items)\b|Those\s+(?:are|were)\b|They\s+|He\s+|She\s+|It\s+(?:is|was|can|will|does|has)\b|We\s+|We've\b|We're\b|Our\s+|I\s+|I've\b|I'm\b|I'd\b|I'll\b|My\s+)\b/;

const FIRST_PERSON_CASE_RE = /\b(?:I|I've|I'm|I'd|I'll)\b/;

const ANECDOTE_OR_META_RE =
  /\b(?:myself|our\s+team|the\s+author|this\s+book\s+(?:was|is|will|aims|attempts)|in\s+this\s+(?:book|chapter|edition|handbook|guide)|the\s+reader\s+will|welcome\s+to|dedicated\s+to|thanks\s+to|acknowledg(?:e|ments?)|foreword|preface|choirs?\s+sang|trumpets?\s+blared)\b|\b(?:my|me)\b/i;

const PREFACE_HEADING_RE =
  /^(?:preface|foreword|dedication|acknowledgments?|about\s+the\s+author|author'?s?\s+note|how\s+to\s+use\s+this|table\s+of\s+contents|contents|copyright|colophon|revision\s+history|errata|bibliography|index|about\s+this\s+book)\b/i;

const EXACT_ARTIFACT_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Event ID', regex: /\b(?:Event\s+ID|EID)\s*[:#]?\s*\d{3,5}\b/gi },
  { label: 'Control ID', regex: /\b(?:[A-Z]{2}-\d{1,2}(?:\(\d{1,2}\))?|GV\.[A-Z]{2}(?:-\d{2})?|ID\.[A-Z]{2}(?:-\d{2})?|PR\.[A-Z]{2}(?:-\d{2})?|DE\.[A-Z]{2}(?:-\d{2})?|RS\.[A-Z]{2}(?:-\d{2})?|RC\.[A-Z]{2}(?:-\d{2})?|GOVERN\s+\d+(?:\.\d+)?)\b/g },
  { label: 'Standard / RFC', regex: /\b(?:NIST\s+SP\s+800-\d+(?:\s+Rev\.?\s*\d+)?|SP\s+800-\d+[A-Z]?|RFC\s+\d{3,5}|ISO\/IEC\s+\d+|EO\s+\d{4,5}|CVE-\d{4}-\d{4,7}|CWE-\d{1,4})\b/gi },
  { label: 'Protocol / Cipher', regex: /\b(?:TLS\s+1\.[0-3]|TLS_[A-Z0-9_]+|0-RTT|1-RTT|2-RTT|ECDHE|X25519|AES-?(?:128|256)-?GCM|ChaCha20-Poly1305|SHA-?(?:1|256|384|512)|mTLS|IPsec|Kerberos|NTLM|LDAP[S]?|SMB[v]?[1-3]?|Sysmon|MITRE\s+ATT&CK|SIEM|SOAR|EDR|PCAP|NetFlow|DNS|DHCP|HTTP[S]?)\b/g },
  { label: 'Port / Network', regex: /\b(?:(?:TCP|UDP)\/\d{1,5}|port\s+\d{1,5}(?:\/\w+)?|\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2})\b/gi },
  { label: 'Metric / Threshold', regex: /\b(?:Tier\s+[1-4](?:\s*[–-]\s*[1-4])?|\d+(?:\.\d+)?\s*(?:%|ms|sec(?:onds?)?|min(?:utes?)?|hours?|days?|bits?|bytes?|GB|MB|KB))\b/gi },
  { label: 'Registry / Path', regex: /(?:HKLM\\[^\s,;)]+|HKCU\\[^\s,;)]+|\/etc\/[a-zA-Z0-9_./-]+|\/var\/log\/[a-zA-Z0-9_./-]+)/g },
];

const CHAPTER_HEADING_RE =
  /^(?:(?:chapter|ch\.?|part|section|appendix|unit|module)\s+(?:[0-9ivxlcdm]+(?:\.[0-9]+)*|[a-z])\b[:.\s—–-]*|\d{1,2}\.\s+[A-Z])/i;

interface MinedSentence {
  text: string;
  pageNumber: number;
  chapterIndex: number;
  score: number;
  prevText?: string;
  nextText?: string;
  hasAction: boolean;
  isImperative: boolean;
  hasWarning: boolean;
  hasExplanation: boolean;
  exactMatches: string[];
  tokens: string[];
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      window.setTimeout(resolve, 12);
    } else {
      resolve();
    }
  });
}

function extractMeaningfulTokens(text: string): string[] {
  return normalizeForComparison(text)
    .split(' ')
    .filter((w) => w.length >= 3 && !EXTRA_STOPWORDS.has(w) && !/^\d+$/.test(w));
}

function repairOcrProse(raw: string): string {
  return raw
    // Rejoin words broken by PDF line-wrap hyphenation
    .replace(/([a-z]{2,})-\s*\n\s*([a-z]{2,})/g, '$1$2')
    // Repair common OCR mistake where capital pronoun "I" was scanned as "|"
    .replace(
      /(^|[\s"“(])\|(?=\s+(?:am|was|were|have|had|can|could|will|would|should|may|might|must|do|did|don't|didn't|think|know|seen|saw|heard|found|recommend|suggest|use|used|believe|realized|want|need|like|always|never|often|also|just|still|first|then|now)\b)/g,
      '$1I'
    )
    // Remove stray OCR pipe artifacts in normal prose
    .replace(/([a-zA-Z])\s*\|\s*([a-zA-Z])/g, '$1 $2');
}

function stripInlineHeadingPrefix(sentence: string): string {
  let s = sentence.trim();
  // Strip leading bullet or list item number ("7. ", "• ", "3) ")
  s = s.replace(/^(?:\d{1,2}[.)]\s+|[•◦▪■*–—-]\s+)/, '');
  s = s.replace(
    /^(?:\d+(?:\.\d+){0,3}\s+)?[A-Z]{2,}(?:\s+[A-Z0-9,&/\-]{2,}){1,9}\s+(?=[A-Z][a-z]+)/,
    ''
  );
  s = s.replace(
    /^(?:Abstract|Executive\s+Summary|Introduction|Overview|Purpose|Background|Summary)\s+(?=[A-Z][a-z]+)/i,
    ''
  );
  return s.trim();
}

function isActionableDirective(sentence: string): { hasAction: boolean; isImperative: boolean } {
  const isImperative = IMPERATIVE_START_RE.test(sentence);
  const hasModal = DIRECTIVE_MODAL_RE.test(sentence);
  return { hasAction: isImperative || hasModal, isImperative };
}

function isStandaloneCompleteSentence(sentence: string): boolean {
  const s = sentence.trim();
  if (s.length < 44 || s.length > 340) return false;
  // Must start with an uppercase letter (or quote/number before uppercase) — never a lowercase wrapped fragment
  if (!/^[A-Z"“(]/.test(s)) return false;
  // Must end cleanly with terminal sentence punctuation — never a cut-off clause like "and the use of"
  if (!/[.!?]["”’)\]]?$/.test(s)) return false;
  // Reject dangling connectors or unresolved pronouns ("But, now that...", "This phase...", "They didn't...")
  if (DANGLING_OPENER_RE.test(s)) return false;
  // Reject first-person anecdotes, author stories, prefaces, and meta-book filler
  if (FIRST_PERSON_CASE_RE.test(s) || ANECDOTE_OR_META_RE.test(s)) return false;
  // Reject broken multi-colon heading/list collisions ("30 SOC ...: 7. PCAP collection: Network data...")
  if ((s.match(/:/g) ?? []).length >= 2) return false;
  // Reject leftover OCR pipe/noise characters
  if (/[|~^`]|(?:\s[a-zA-Z]\s){3,}/.test(s)) return false;
  // Reject survey-meta date fragments ("during Q1/2017")
  if (/\bQ[1-4]\/\d{2,4}\b/i.test(s)) return false;
  // Reject sentences ending in dangling prepositions/articles/conjunctions before period
  if (/\b(?:of|to|for|with|and|or|the|a|an|in|on|by|as|from)\s*[.!?]$/i.test(s)) return false;
  return true;
}

function isPrefaceOrAnecdotePage(page: PreparedPage, totalPages: number): boolean {
  if (PREFACE_HEADING_RE.test(page.title.trim())) return true;
  const firstLine = page.text.split('\n')[0]?.trim() ?? '';
  if (PREFACE_HEADING_RE.test(firstLine) && firstLine.length < 70) return true;
  if (totalPages >= 12) {
    // High first-person singular density ("I", "I've", "my", "me") indicates preface/author story
    const firstPersonHits =
      (page.text.match(/\b(?:I|I've|I'm|I'd|I'll|my|me|myself)\b/g) ?? []).length;
    if (firstPersonHits >= 4) return true;
  }
  return false;
}

function trimClean(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const lastStop = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (lastStop >= Math.floor(maxLen * 0.45)) {
    return slice.slice(0, lastStop + 1).trim();
  }
  // Prefer breaking at a clean semicolon or em-dash clause before falling back
  const lastClause = Math.max(slice.lastIndexOf('; '), slice.lastIndexOf(' — '));
  if (lastClause >= Math.floor(maxLen * 0.55)) {
    return slice.slice(0, lastClause).replace(/[,;:\-–—]+$/, '').trim() + '.';
  }
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > 40 ? slice.slice(0, lastSpace) : slice).replace(/[,;:\-]+$/, '').trim() + '…';
}

function splitCleanSentences(content: string): string[] {
  const cleaned = sanitizeExtractedText(repairOcrProse(content));
  if (!cleaned) return [];

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) =>
      p
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !isOcrNoiseLine(l))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((p) => p.length >= 24);

  const out: string[] = [];
  for (const para of paragraphs) {
    const protectedPara = para.replace(ABBREV_PROTECT_RE, (m) => m.replace(/\./g, '\u0000'));
    const chunks = protectedPara.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/);
    for (const chunk of chunks) {
      const restored = stripInlineHeadingPrefix(chunk.replace(/\u0000/g, '.').trim());
      if (restored.length >= 40 && restored.length <= 360 && !isMostlySymbolsOrNonWords(restored)) {
        out.push(restored);
      }
    }
  }
  return out;
}

function findExactArtifactsInSentence(sentence: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const pat of EXACT_ARTIFACT_PATTERNS) {
    const matches = sentence.match(pat.regex) ?? [];
    for (const m of matches) {
      const cleaned = m.replace(/\s+/g, ' ').trim();
      const key = cleaned.toLowerCase();
      if (cleaned.length >= 3 && cleaned.length <= 60 && !seen.has(key)) {
        seen.add(key);
        found.push(cleaned);
      }
    }
  }
  return found;
}

function classifyBookOffline(
  title: string,
  pages: PreparedPage[],
  commandCount: number
): { bookType: DigestBookType; audience: string; purpose: string } {
  const sampleText = pages
    .slice(0, 40)
    .map((p) => `${p.title}\n${p.text.slice(0, 1200)}`)
    .join('\n')
    .toLowerCase();
  const titleLower = title.toLowerCase();

  const scoreRef =
    (commandCount >= 6 ? 4 : commandCount >= 2 ? 2 : 0) +
    (/\b(?:manual|reference|field\s+manual|cheat\s+sheet|syntax|commands?|rtfm|cli)\b/.test(titleLower) ? 4 : 0) +
    ((sampleText.match(/\b(?:syntax|flag|option|usage:|command|example:)\b/g) ?? []).length >= 8 ? 2 : 0);

  const scoreStandard =
    (/\b(?:nist|iso|framework|standard|special\s+publication|sp\s+800|csf|rmf|rfc\s+\d+|compliance|policy|control)\b/.test(titleLower)
      ? 4
      : 0) +
    ((sampleText.match(/\b(?:shall|must|subcategory|control\s+family|compliance|governance|profile|tier|assessment|audit)\b/g) ?? []).length >= 10
      ? 3
      : 0);

  const scorePractitioner =
    (/\b(?:handbook|playbook|guide|blue\s+team|red\s+team|soc|siem|operations?|incident|defender|security|architecture)\b/.test(titleLower)
      ? 4
      : 0) +
    ((sampleText.match(/\b(?:playbook|triage|alert|detection|false\s+positive|signal|threshold|log|telemetry|investigat|troubleshoot|workflow|use\s+case)\b/g) ?? []).length >= 8
      ? 3
      : 0);

  const scoreTutorial =
    (/\b(?:tutorial|getting\s+started|hands-on|workshop|lab|walkthrough|learn|beginner|course)\b/.test(titleLower) ? 4 : 0) +
    ((sampleText.match(/\b(?:step\s+\d|exercise|install|create\s+a|let's|listing\s+\d|build\s+a)\b/g) ?? []).length >= 8
      ? 3
      : 0);

  const ranked: Array<{ type: DigestBookType; score: number }> = [
    { type: 'reference', score: scoreRef },
    { type: 'standard', score: scoreStandard },
    { type: 'practitioner', score: scorePractitioner },
    { type: 'tutorial', score: scoreTutorial },
    { type: 'argument', score: 2 },
  ];
  ranked.sort((a, b) => b.score - a.score);

  let bookType: DigestBookType = ranked[0].type;
  if (ranked[0].score >= 4 && ranked[1].score >= 4 && ranked[0].score - ranked[1].score <= 1) {
    bookType = 'mixed';
  }

  const audienceByType: Record<DigestBookType, string> = {
    reference: 'Practitioners and technical operators looking up exact syntax, commands, and task recipes',
    practitioner: 'Operational engineers, analysts, and field practitioners solving real-world workflows',
    standard: 'Architects, risk managers, control owners, and auditors aligning governance with implementation',
    tutorial: 'Learners and builders following step-by-step concepts and exercises in build order',
    argument: 'Readers evaluating core concepts, mental models, and practical decisions',
    mixed: 'Technical practitioners and decision-makers combining concepts, standards, and hands-on reference',
  };

  const purposeByType: Record<DigestBookType, string> = {
    reference: 'Provide fast lookup of concrete syntax, commands, and operational parameters for field tasks.',
    practitioner: 'Translate operational techniques, detection signals, and safeguards into repeatable day-to-day actions.',
    standard: 'Define structured requirements, governance roles, and risk-management outcomes for consistent execution.',
    tutorial: 'Guide the reader step-by-step through building, configuring, and verifying practical skills in order.',
    argument: 'Lay out the central thesis, supporting evidence, and practical decisions the material advances.',
    mixed: 'Combine conceptual guidance, structured requirements, and hands-on technical reference in one workflow.',
  };

  return {
    bookType,
    audience: audienceByType[bookType],
    purpose: purposeByType[bookType],
  };
}

function detectChaptersOffline(
  pages: PreparedPage[],
  docTitle: string,
  bookType: DigestBookType
): DigestChapterDef[] {
  const defaultChapterType: DigestChapterType = bookType === 'mixed' ? 'practitioner' : bookType;
  if (pages.length === 0) return [];

  // Filter substantive pages first for chapter boundaries, skipping front-matter and preface/memoir pages
  const substantive = pages.filter(
    (p) =>
      !p.ocrPoor &&
      !isFrontMatterOrBoilerplate({ title: p.title, content: p.text, refLabel: p.refLabel }, docTitle) &&
      !isPrefaceOrAnecdotePage(p, pages.length)
  );
  const working = substantive.length > 0 ? substantive : pages;

  // Small structured documents (e.g. <= 10 sections with distinct titles): treat each substantive section as a chapter
  const distinctTitles = new Set(
    working.map((p) => normalizeForComparison(p.title)).filter((t) => t.length >= 4 && !/^page\s*\d+$/.test(t))
  );
  if (working.length <= 10 && distinctTitles.size >= Math.max(2, Math.floor(working.length * 0.6))) {
    const raw = working.map((p) => ({
      title: p.title || pickCleanSectionTitle(p.text, p.refLabel, docTitle),
      start_page: p.pageNumber,
      end_page: p.pageNumber,
      type: defaultChapterType,
      pages_estimated: false,
    }));
    return normalizeAndSplitChapters(raw, pages, bookType, 25);
  }

  // Larger PDFs: scan for explicit chapter / major section boundaries
  const boundaries: Array<{ pageNumber: number; title: string }> = [];
  for (const p of working) {
    const firstLines = p.text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length >= 5 && l.length <= 100 && !isOcrNoiseLine(l))
      .slice(0, 4);

    let heading: string | null = null;
    if (CHAPTER_HEADING_RE.test(p.title) && p.title.length <= 95 && !/^page\s+\d+$/i.test(p.title)) {
      heading = p.title;
    } else {
      for (const line of firstLines) {
        if (CHAPTER_HEADING_RE.test(line) && !/[.!?]$/.test(line)) {
          heading = line;
          break;
        }
      }
    }

    if (heading) {
      const prev = boundaries[boundaries.length - 1];
      // Avoid creating 1-page micro-chapters on back-to-back pages when doc is long
      const minGap = working.length > 30 ? 3 : 1;
      if (!prev || p.pageNumber - prev.pageNumber >= minGap) {
        boundaries.push({ pageNumber: p.pageNumber, title: heading.replace(/\s+/g, ' ').trim() });
      }
    }
  }

  const lastPageNum = working[working.length - 1].pageNumber;
  const rawChapters: Array<{
    title: string;
    start_page: number;
    end_page: number;
    type: DigestChapterType;
    pages_estimated: boolean;
  }> = [];

  if (boundaries.length >= 2 && boundaries.length <= 28) {
    // Include any substantive lead pages before first detected chapter boundary
    if (boundaries[0].pageNumber > working[0].pageNumber + 1) {
      const leadPage = working[0];
      rawChapters.push({
        title: pickCleanSectionTitle(leadPage.text, `Pages ${leadPage.pageNumber}–${boundaries[0].pageNumber - 1}`, docTitle),
        start_page: leadPage.pageNumber,
        end_page: boundaries[0].pageNumber - 1,
        type: defaultChapterType,
        pages_estimated: true,
      });
    }
    for (let i = 0; i < boundaries.length; i++) {
      const start = boundaries[i].pageNumber;
      const end = i + 1 < boundaries.length ? Math.max(start, boundaries[i + 1].pageNumber - 1) : lastPageNum;
      rawChapters.push({
        title: boundaries[i].title,
        start_page: start,
        end_page: end,
        type: defaultChapterType,
        pages_estimated: false,
      });
    }
  } else {
    // Clean balanced chapter chunking (target 4–10 chapters, <= 20 pages each)
    const targetChapters = Math.max(2, Math.min(10, Math.ceil(working.length / 15)));
    const perChunk = Math.max(1, Math.ceil(working.length / targetChapters));
    for (let i = 0; i < working.length; i += perChunk) {
      const slice = working.slice(i, i + perChunk);
      const start = slice[0].pageNumber;
      const end = slice[slice.length - 1].pageNumber;
      const leadTitle = pickCleanSectionTitle(
        slice.map((s) => s.text.slice(0, 600)).join('\n'),
        `Section ${rawChapters.length + 1} (p.${start}–${end})`,
        docTitle
      );
      rawChapters.push({
        title: leadTitle,
        start_page: start,
        end_page: end,
        type: defaultChapterType,
        pages_estimated: true,
      });
    }
  }

  return normalizeAndSplitChapters(rawChapters, pages, bookType, 25);
}

function deriveWhenClause(sentence: string, chapterTitle: string): string {
  const m = sentence.match(/\b((?:when|before|during|after|if|whenever)\s+[^,.;:]{8,75})/i);
  if (m?.[1]) {
    const clause = m[1].trim();
    return clause.charAt(0).toUpperCase() + clause.slice(1);
  }
  const cleanChapter = chapterTitle.replace(/^(?:chapter|section|part)\s+[0-9a-z.\-]+[:.\s—–-]*/i, '').trim();
  return cleanChapter ? `When applying ${trimClean(cleanChapter, 68)}` : 'During operational execution and review';
}

function buildWhyItMatters(
  sent: MinedSentence,
  chapterWarnings: MinedSentence[],
  chapterBest: MinedSentence[]
): string {
  if (sent.nextText && sent.nextText.length >= 40 && tokenJaccard(sent.text, sent.nextText) < 0.6) {
    return trimClean(sent.nextText, 240);
  }
  const warning = chapterWarnings.find((w) => tokenJaccard(w.text, sent.text) < 0.55);
  if (warning) {
    return trimClean(warning.text, 240);
  }
  const companion = chapterBest.find((b) => b.text !== sent.text && tokenJaccard(b.text, sent.text) < 0.52);
  if (companion) {
    return trimClean(companion.text, 240);
  }
  return `Directly shapes how decisions and controls behave on page ${sent.pageNumber}.`;
}

function buildApplyIt(
  sent: MinedSentence,
  chapterActions: MinedSentence[],
  chapterTitle: string,
  whyText: string
): string {
  const action = chapterActions.find(
    (a) =>
      tokenJaccard(a.text, sent.text) < 0.58 &&
      tokenJaccard(a.text, whyText) < 0.58
  );
  if (action) {
    return trimClean(action.text, 200);
  }
  if (sent.exactMatches.length > 0) {
    return `Verify ${sent.exactMatches.slice(0, 2).join(' and ')} directly against your target environment (see p.${sent.pageNumber}).`;
  }
  const cleanTitle = chapterTitle.replace(/^(?:chapter|section|part)\s+[0-9a-z.\-]+[:.\s—–-]*/i, '').trim();
  return `Apply this check during your next ${cleanTitle ? trimClean(cleanTitle, 55).toLowerCase() : 'technical'} review (p.${sent.pageNumber}).`;
}

function buildOfflineCrossBookLinks(
  coreIdeas: DigestCoreIdea[],
  documentId: string,
  otherDocuments: StudyDocument[]
): Map<string, DigestCrossBookLink[]> {
  const linkMap = new Map<string, DigestCrossBookLink[]>();
  const otherDigested = otherDocuments.filter((d) => d.id !== documentId && Boolean(d.digest));
  if (otherDigested.length === 0) return linkMap;

  for (const idea of coreIdeas) {
    const ideaText = `${idea.claim} ${idea.reasoning}`;
    const ideaExact = new Set(findExactArtifactsInSentence(ideaText).map((e) => e.toLowerCase()));
    const ideaTokens = new Set(extractMeaningfulTokens(ideaText));
    if (ideaTokens.size < 3 && ideaExact.size === 0) continue;

    const candidates: Array<{ score: number; link: DigestCrossBookLink }> = [];

    for (const other of otherDigested) {
      const otherDigest = other.digest!;
      let bestScore = 0;
      let bestOtherIdea: DigestCoreIdea | null = null;

      for (const otherIdea of otherDigest.core_ideas) {
        const otherText = `${otherIdea.claim} ${otherIdea.reasoning}`;
        const jaccard = tokenJaccard(ideaText, otherText);
        const otherExact = findExactArtifactsInSentence(otherText);
        let exactHits = 0;
        for (const e of otherExact) {
          if (ideaExact.has(e.toLowerCase())) exactHits += 1;
        }
        const otherTokens = extractMeaningfulTokens(otherText);
        let sharedLongTokens = 0;
        for (const tok of otherTokens) {
          if (tok.length >= 6 && ideaTokens.has(tok)) sharedLongTokens += 1;
        }
        const combined = jaccard + exactHits * 0.28 + Math.min(0.24, sharedLongTokens * 0.06);
        if (combined > bestScore) {
          bestScore = combined;
          bestOtherIdea = otherIdea;
        }
      }

      if (bestOtherIdea && bestScore >= 0.26 && bestOtherIdea.pages.length > 0) {
        candidates.push({
          score: bestScore,
          link: {
            bookId: other.id,
            bookTitle: other.shortCode || other.title,
            page: bestOtherIdea.pages[0],
            difference: trimClean(`${other.shortCode || other.title} focuses on: ${bestOtherIdea.claim}`, 150),
          },
        });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score);
      linkMap.set(
        idea.id,
        candidates.slice(0, 2).map((c) => c.link)
      );
    }
  }

  return linkMap;
}

/**
 * 100% browser-local offline 5-stage Book Digest v2 + Addendum builder.
 * Runs with zero network calls while preserving [[p.N]] page grounding,
 * OCR-quality warnings ("check the page"), verbatim exact details,
 * deterministic verification, chapter coverage self-testing + 1 refinement pass,
 * and offline cross-book "Also in" linking.
 */
export async function buildOfflineBookDigest(params: {
  document: StudyDocument;
  otherDocuments: StudyDocument[];
  onProgress?: (p: DigestBuildProgress) => void;
}): Promise<BookDigest> {
  const { document, otherDocuments, onProgress } = params;

  // --- STAGE 0: PREPARE PAGES, CLEAN RUNNING HEADERS, SCORE OCR & DETECT CHAPTERS ---
  onProgress?.({
    stage: 0,
    label: 'Stage 0 · Preparing pages offline',
    detail: 'Indexing pages, scoring OCR quality, and detecting chapter structure locally…',
    percent: 10,
  });
  await yieldToUi();

  const rawPages = prepareBookPages(document.sections);
  if (rawPages.length === 0) {
    throw new Error('This document has no extracted text pages to build a digest from.');
  }

  // Clean repeating running headers/footers while keeping true 1-based page numbers & OCR flags
  const strippedSections = stripRepeatingHeadersFooters(
    rawPages.map((p) => ({
      title: p.title,
      content: p.text,
      refLabel: p.refLabel,
      pageNumber: p.pageNumber,
      ocrPoor: p.ocrPoor,
      wordCount: p.wordCount,
      realWordShare: p.realWordShare,
    })),
    document.title
  );

  const pages: PreparedPage[] = strippedSections.map((s) => ({
    pageNumber: s.pageNumber,
    refLabel: s.refLabel,
    title: s.title,
    text: sanitizeExtractedText(s.content) || s.content,
    wordCount: s.wordCount,
    realWordShare: s.realWordShare,
    ocrPoor: s.ocrPoor,
  }));

  const pageMap = new Map<number, PreparedPage>();
  for (const p of pages) pageMap.set(p.pageNumber, p);

  const totalBookWords = pages.reduce((sum, p) => sum + p.wordCount, 0);
  const ocrPoorPages = pages.filter((p) => p.ocrPoor).map((p) => p.pageNumber);
  const targetWords = computeTargetDigestWords(totalBookWords);

  // Extract offline hands-on CLI commands once for both book classification and verbatim details
  const offlineCommands = extractOfflineHandsOnCommands(document.sections, document.id);
  const { bookType, audience, purpose } = classifyBookOffline(document.title, pages, offlineCommands.length);
  const chapters = detectChaptersOffline(pages, document.title, bookType);

  // --- STAGE 1: MINE EVERY CHAPTER WITH TF-IDF & STRUCTURAL SIGNALS ---
  onProgress?.({
    stage: 1,
    label: 'Stage 1 · Reading chapters locally',
    detail: `Analyzing ${chapters.length} chapter${chapters.length === 1 ? '' : 's'} across ${pages.length} pages…`,
    percent: 32,
  });
  await yieldToUi();

  // Compute corpus IDF & recurring domain themes across substantive body pages
  const docFreq = new Map<string, number>();
  const substantivePages = pages.filter(
    (p) =>
      !p.ocrPoor &&
      !isFrontMatterOrBoilerplate({ title: p.title, content: p.text, refLabel: p.refLabel }, document.title) &&
      !isPrefaceOrAnecdotePage(p, pages.length)
  );
  const idfCorpus = substantivePages.length > 0 ? substantivePages : pages;
  const displayTermCounts = new Map<string, { display: string; count: number }>();
  for (const p of idfCorpus) {
    const uniq = new Set(extractMeaningfulTokens(p.text));
    for (const tok of uniq) {
      docFreq.set(tok, (docFreq.get(tok) ?? 0) + 1);
    }
    // Track capitalized technical terms / acronyms & exact technical identifiers for book-specific summary lines
    const domainHits =
      p.text.match(
        /\b(?:SIEM|SOC|SOAR|EDR|PCAP|Sysmon|Kerberos|NTLM|NetFlow|TLS\s+1\.[23]|NIST(?:\s+SP\s+800-\d+)?|MITRE\s+ATT&CK|auditd|DNS|Active\s+Directory|Zero\s+Trust|threat\s+hunting|use\s+cases?|incident\s+response|lateral\s+movement|log\s+management|risk\s+assessment|supply\s+chain|access\s+control|detection\s+engineering|vulnerability\s+management)\b/gi
      ) ?? [];
    const seenOnPage = new Set<string>();
    for (const hit of domainHits) {
      const normalizedHit = hit.replace(/\s+/g, ' ').trim();
      const key = normalizedHit.toLowerCase();
      if (seenOnPage.has(key)) continue;
      seenOnPage.add(key);
      const prev = displayTermCounts.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        displayTermCounts.set(key, { display: normalizedHit, count: 1 });
      }
    }
  }
  const N = Math.max(1, idfCorpus.length);
  const idf = (tok: string): number => Math.log(1 + N / (1 + (docFreq.get(tok) ?? 0)));

  const topBookThemes = Array.from(displayTermCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 4)
    .map((t) => t.display);

  const allSentences: MinedSentence[] = [];
  const sentencesByChapter = new Map<number, MinedSentence[]>();

  for (let chIdx = 0; chIdx < chapters.length; chIdx++) {
    const ch = chapters[chIdx];
    const chPages = pages.filter((p) => p.pageNumber >= ch.start_page && p.pageNumber <= ch.end_page);
    const chSents: MinedSentence[] = [];

    for (const p of chPages) {
      if (
        substantivePages.length > 0 &&
        (isFrontMatterOrBoilerplate({ title: p.title, content: p.text, refLabel: p.refLabel }, document.title) ||
          isPrefaceOrAnecdotePage(p, pages.length))
      ) {
        continue;
      }
      const rawSents = splitCleanSentences(p.text);
      for (let i = 0; i < rawSents.length; i++) {
        const s = rawSents[i];
        if (!isStandaloneCompleteSentence(s)) continue;
        if (isHeadingOrTitleFragment(s, document.title)) continue;
        const { hasAction, isImperative } = isActionableDirective(s);
        if (!EXPLANATORY_VERB_REGEX.test(s) && !hasAction) continue;

        const tokens = extractMeaningfulTokens(s);
        if (tokens.length < 5) continue;

        // TF-IDF informativeness score favoring crisp, self-contained technical prose
        const uniqToks = Array.from(new Set(tokens));
        const tfidfSum = uniqToks.reduce((acc, t) => acc + idf(t), 0);
        const avgIdf = tfidfSum / Math.max(1, uniqToks.length);
        const exactMatches = findExactArtifactsInSentence(s);
        const hasWarning = WARNING_CUE_RE.test(s);
        const hasExplanation = EXPLANATION_CUE_RE.test(s);

        let score = avgIdf * 2.2 + Math.min(3.2, uniqToks.length * 0.14);
        if (hasExplanation) score += 1.4;
        if (hasAction) score += 1.3;
        if (isImperative) score += 0.9;
        if (hasWarning) score += 1.5;
        if (exactMatches.length > 0) score += 1.8;
        if (s.length >= 65 && s.length <= 215) score += 1.1;
        else if (s.length > 260) score -= 0.8;
        if (p.ocrPoor) score -= 3.0;

        const prevClean =
          i > 0 &&
          isStandaloneCompleteSentence(rawSents[i - 1]) &&
          !isHeadingOrTitleFragment(rawSents[i - 1], document.title)
            ? rawSents[i - 1]
            : undefined;
        const nextClean =
          i + 1 < rawSents.length &&
          isStandaloneCompleteSentence(rawSents[i + 1]) &&
          !isHeadingOrTitleFragment(rawSents[i + 1], document.title)
            ? rawSents[i + 1]
            : undefined;

        const item: MinedSentence = {
          text: s,
          pageNumber: p.pageNumber,
          chapterIndex: chIdx,
          score,
          prevText: prevClean,
          nextText: nextClean,
          hasAction,
          isImperative,
          hasWarning,
          hasExplanation,
          exactMatches,
          tokens: uniqToks,
        };
        chSents.push(item);
        allSentences.push(item);
      }
    }

    chSents.sort((a, b) => b.score - a.score);
    sentencesByChapter.set(chIdx, chSents);
  }

  // Fallback for ultra-sparse/heavily-scanned documents: relax opener filter while still blocking OCR noise
  if (allSentences.length === 0) {
    for (let chIdx = 0; chIdx < chapters.length; chIdx++) {
      const ch = chapters[chIdx];
      const chPages = pages.filter((p) => p.pageNumber >= ch.start_page && p.pageNumber <= ch.end_page);
      const chSents: MinedSentence[] = [];
      for (const p of chPages) {
        const rawSents = splitCleanSentences(p.text);
        for (const s of rawSents) {
          if (s.length < 40 || isMostlySymbolsOrNonWords(s) || isHeadingOrTitleFragment(s, document.title)) continue;
          const { hasAction, isImperative } = isActionableDirective(s);
          const item: MinedSentence = {
            text: s,
            pageNumber: p.pageNumber,
            chapterIndex: chIdx,
            score: 1,
            hasAction,
            isImperative,
            hasWarning: WARNING_CUE_RE.test(s),
            hasExplanation: EXPLANATION_CUE_RE.test(s),
            exactMatches: findExactArtifactsInSentence(s),
            tokens: extractMeaningfulTokens(s),
          };
          chSents.push(item);
          allSentences.push(item);
        }
      }
      sentencesByChapter.set(chIdx, chSents);
    }
  }

  // --- STAGE 2: SYNTHESIZE DIGEST SECTIONS & BRIEF PACK (TL;DR, SUMMARY, KEY INSIGHTS) ---
  onProgress?.({
    stage: 2,
    label: 'Stage 2 · Synthesizing Book Digest',
    detail: 'Building TL;DR, Key Insights, Summary, Core Ideas, Essential Details, Actions & Watch Outs…',
    percent: 58,
  });
  await yieldToUi();

  const pickDistinct = (pool: MinedSentence[], maxCount: number, existingTexts: string[] = []): MinedSentence[] => {
    const picked: MinedSentence[] = [];
    const seen = [...existingTexts];
    for (const item of pool) {
      if (picked.length >= maxCount) break;
      if (seen.some((t) => tokenJaccard(t, item.text) >= 0.52)) continue;
      picked.push(item);
      seen.push(item.text);
    }
    return picked;
  };

  // Round-robin across chapters so every part of the book is represented (never just page 1!)
  const roundRobinPool = (filterFn?: (s: MinedSentence) => boolean): MinedSentence[] => {
    const buckets = chapters.map((_, idx) => {
      const list = sentencesByChapter.get(idx) ?? [];
      return filterFn ? list.filter(filterFn) : list;
    });
    const out: MinedSentence[] = [];
    const maxLen = Math.max(0, ...buckets.map((b) => b.length));
    for (let rank = 0; rank < maxLen; rank++) {
      for (const b of buckets) {
        if (rank < b.length) out.push(b[rank]);
      }
    }
    return out;
  };

  // 2a. Core Ideas (6–12 distributed across chapters, top 5 brief)
  const coreCandidates = roundRobinPool();
  const pickedCore = pickDistinct(coreCandidates, Math.min(12, Math.max(5, chapters.length * 2)));
  const rawCoreIdeas = pickedCore.map((sent, idx) => {
    const chSents = sentencesByChapter.get(sent.chapterIndex) ?? [];
    const chWarnings = chSents.filter((s) => s.hasWarning);
    const reasoning = buildWhyItMatters(sent, chWarnings, chSents);
    return {
      claim: trimClean(sent.text, 220),
      reasoning,
      pages: [sent.pageNumber],
      depth: idx < 5 ? ('brief' as const) : ('core' as const),
    };
  });

  // 2b. Essential Details (verbatim exact technical IDs/thresholds/protocols FIRST, then validated CLI commands)
  const rawDetails: Array<{ text: string; exact: string | null; pages: number[]; depth: 'core' | 'full' }> = [];
  const seenExactKeys = new Set<string>();

  const exactCandidates = roundRobinPool((s) => s.exactMatches.length > 0);
  for (const sent of exactCandidates) {
    if (rawDetails.length >= 14) break;
    const exactJoined = sent.exactMatches.slice(0, 3).join(' · ');
    const key = exactJoined.toLowerCase();
    if (seenExactKeys.has(key)) continue;
    const pageObj = pageMap.get(sent.pageNumber);
    if (pageObj && !fuzzyQuoteMatchesPages(sent.exactMatches[0], [pageObj.text])) continue;
    seenExactKeys.add(key);
    rawDetails.push({
      text: trimClean(sent.text, 240),
      exact: exactJoined,
      pages: [sent.pageNumber],
      depth: rawDetails.length < 8 ? 'core' : 'full',
    });
  }

  for (const cmd of offlineCommands.slice(0, 6)) {
    if (rawDetails.length >= 16) break;
    const pageMatch = cmd.sourceRef.match(/(\d+)/);
    const cmdPage = pageMatch ? Number(pageMatch[1]) : pages[0].pageNumber;
    const targetPage = pageMap.has(cmdPage) ? cmdPage : pages[0].pageNumber;
    const key = cmd.command.trim().toLowerCase();
    const cleanContext = repairOcrProse(cmd.context).replace(/\s+/g, ' ').trim();
    const usableDesc = isStandaloneCompleteSentence(cleanContext)
      ? trimClean(cleanContext, 200)
      : `Run this ${cmd.shell} command as documented on page ${targetPage}.`;
    if (!seenExactKeys.has(key) && cmd.command.trim().length >= 6) {
      seenExactKeys.add(key);
      rawDetails.push({
        text: usableDesc,
        exact: cmd.command.trim(),
        pages: [targetPage],
        depth: rawDetails.length < 8 ? 'core' : 'full',
      });
    }
  }

  // 2c. What to Do (ordered imperative/directive items + when it applies)
  const actionPool = [
    ...roundRobinPool((s) => s.isImperative),
    ...roundRobinPool((s) => s.hasAction && !s.isImperative),
  ];
  const pickedActions = pickDistinct(actionPool, 10);
  const rawDo = pickedActions.map((sent, idx) => ({
    action: trimClean(sent.text, 240),
    when: deriveWhenClause(sent.text, chapters[sent.chapterIndex]?.title || ''),
    pages: [sent.pageNumber],
    depth: idx < 5 ? ('core' as const) : ('full' as const),
  }));

  // 2d. Watch Out (warnings, pitfalls, exceptions, failure modes)
  const warningPool = roundRobinPool((s) => s.hasWarning);
  const pickedWarnings = pickDistinct(warningPool, 8);
  const rawWatchOut = pickedWarnings.map((sent, idx) => ({
    text: trimClean(sent.text, 240),
    pages: [sent.pageNumber],
    depth: idx < 5 ? ('core' as const) : ('full' as const),
  }));

  // 2e. Chapter Map (1-liner + 3–5 sentence per-chapter summary for every chapter)
  const rawChapterMap: Array<{
    chapter: string;
    pages: [number, number];
    line: string;
    chapter_summary: string;
  }> = chapters.map((ch, chIdx) => {
    const chSents = sentencesByChapter.get(chIdx) ?? [];
    const topDistinct = pickDistinct(chSents, 4);
    const oneLiner =
      topDistinct[0]?.text
        ? trimClean(topDistinct[0].text, 210)
        : `Covers ${ch.title} across pages ${ch.start_page}–${ch.end_page}.`;
    const summaryText =
      topDistinct.length > 0
        ? topDistinct.map((s) => trimClean(s.text, 240)).join(' ')
        : oneLiner;
    return {
      chapter: ch.title,
      pages: [ch.start_page, ch.end_page],
      line: oneLiner,
      chapter_summary: summaryText,
    };
  });

  // Build book-specific purpose line grounded in the book's actual extracted themes & chapter topics (never generic boilerplate)
  const cleanChapterLabels = chapters
    .map((c) =>
      c.title
        .replace(/^(?:chapter|section|part|unit|module)\s+[0-9ivxlcdm.\-]+[:.\s—–-]*/i, '')
        .trim()
    )
    .filter((t) => t.length >= 4 && t.length <= 54 && !/^page\s*\d+/i.test(t) && !PREFACE_HEADING_RE.test(t));

  const topicSummaryList =
    topBookThemes.length >= 2
      ? topBookThemes.slice(0, 4).join(', ')
      : cleanChapterLabels.slice(0, 3).join(', ');

  const bookSpecificPurpose = topicSummaryList
    ? `Practical ${bookType === 'standard' ? 'standard' : bookType === 'reference' ? 'reference' : 'guide'} covering ${topicSummaryList} across ${chapters.length} core section${chapters.length === 1 ? '' : 's'}, focused on concrete criteria, detection/verification checks, and failure modes.`
    : purpose;

  // 2f. The Point (1 cohesive paragraph synthesized from book-specific focus + top core ideas)
  const pointPages = Array.from(
    new Set(pickedCore.slice(0, 3).map((s) => s.pageNumber))
  );
  const leadPointClaims = pickedCore
    .slice(0, 2)
    .map((s) => trimClean(s.text, 220))
    .join(' ');
  const rawPoint = {
    text: leadPointClaims
      ? `${bookSpecificPurpose} ${leadPointClaims}`
      : `${bookSpecificPurpose} Covers ${chapters.length} major sections across ${pages.length} pages.`,
    pages: pointPages.length > 0 ? pointPages : [pages[0].pageNumber],
  };

  const rawBeyond = [
    {
      text: 'This digest was built locally offline directly from the book’s pages without external knowledge. Reconnect and click Rebuild with AI anytime for deeper cross-chapter abstractive synthesis.',
    },
  ];

  // --- STAGE 3a: DETERMINISTIC VERIFICATION ON DIGEST SECTIONS ---
  onProgress?.({
    stage: 3,
    label: 'Stage 3 · Verifying against pages',
    detail: 'Checking every cited page, stripping symbol/OCR noise, and validating verbatim details…',
    percent: 76,
  });
  await yieldToUi();

  const verified = applyDeterministicVerification(
    {
      point: rawPoint,
      core_ideas: rawCoreIdeas,
      details: rawDetails,
      do: rawDo,
      watch_out: rawWatchOut,
      chapter_map: rawChapterMap,
      beyond_the_book: rawBeyond,
    },
    pages,
    chapters
  );

  // Attach per-chapter summaries onto verified chapter_map
  const chapterSummaryLookup = new Map<string, string>();
  for (const cm of rawChapterMap) {
    chapterSummaryLookup.set(cm.chapter.toLowerCase(), cm.chapter_summary);
  }
  const chapterMapWithSummaries: DigestChapterMapEntry[] = verified.chapter_map.map((cm) => ({
    ...cm,
    chapter_summary: chapterSummaryLookup.get(cm.chapter.toLowerCase()) || cm.line,
  }));

  // --- BUILD ADDENDUM BRIEF PACK (TL;DR, SUMMARY, KEY INSIGHTS) STRICTLY FROM STAGE 2 ---
  // Choose 3 sharp, complete, self-contained takeaways from distinct chapters (NEVER raw CLI wrappers!)
  const tldrTakeaways: DigestTldrLine[] = [];
  const usedTldrTexts: string[] = [];
  const usedTldrPages = new Set<number>();

  const tldrPool: Array<{ text: string; pages: number[] }> = [
    ...verified.core_ideas
      .filter((c) => c.claim.length <= 230 && !c.claim.endsWith('…'))
      .map((c) => ({ text: c.claim, pages: c.pages })),
    ...verified.do
      .filter((a) => a.action.length <= 230 && !a.action.endsWith('…'))
      .map((a) => ({ text: a.action, pages: a.pages })),
    ...verified.watch_out
      .filter((w) => w.text.length <= 230 && !w.text.endsWith('…'))
      .map((w) => ({ text: w.text, pages: w.pages })),
    ...verified.core_ideas.map((c) => ({ text: c.claim, pages: c.pages })),
    ...verified.do.map((a) => ({ text: a.action, pages: a.pages })),
  ];

  // Pass 1: spread across different pages/chapters
  for (const cand of tldrPool) {
    if (tldrTakeaways.length >= 3) break;
    if (!isStandaloneCompleteSentence(cand.text)) continue;
    const p0 = cand.pages[0] ?? 0;
    if (usedTldrPages.has(p0)) continue;
    if (usedTldrTexts.some((t) => tokenJaccard(t, cand.text) >= 0.44)) continue;
    tldrTakeaways.push({ text: cand.text, pages: cand.pages });
    usedTldrTexts.push(cand.text);
    usedTldrPages.add(p0);
  }
  // Pass 2: fill any remaining slots if book is very short
  for (const cand of tldrPool) {
    if (tldrTakeaways.length >= 3) break;
    if (usedTldrTexts.some((t) => tokenJaccard(t, cand.text) >= 0.44)) continue;
    tldrTakeaways.push({ text: trimClean(cand.text, 230), pages: cand.pages });
    usedTldrTexts.push(cand.text);
  }

  // Pick a genuinely actionable, complete "Start with" item (preferring an imperative action distinct from TL;DR bullets)
  const startWithCandidate =
    verified.do.find(
      (a) =>
        isStandaloneCompleteSentence(a.action) &&
        IMPERATIVE_START_RE.test(a.action) &&
        a.action.length <= 220 &&
        !usedTldrTexts.some((t) => tokenJaccard(t, a.action) >= 0.55)
    ) ??
    verified.do.find(
      (a) => isStandaloneCompleteSentence(a.action) && a.action.length <= 220
    ) ??
    verified.do[0];

  const startWithItem = startWithCandidate
    ? {
        text: trimClean(startWithCandidate.action, 220),
        pages: startWithCandidate.pages,
      }
    : {
        text: `Begin with "${chapters[0]?.title || 'the opening chapter'}" to establish the core workflow before diving into advanced chapters.`,
        pages: [chapters[0]?.start_page ?? pages[0].pageNumber],
      };

  const rawTldr = {
    lines: [
      {
        text: bookSpecificPurpose,
        pages: verified.point.pages,
      },
      ...tldrTakeaways,
    ],
    start_with: startWithItem,
  };

  // Summary (300-500 words structured part-by-part in book order)
  const approachParts: DigestSummaryApproachPart[] = chapterMapWithSummaries.slice(0, 6).map((cm) => ({
    part: cm.chapter,
    text: trimClean(cm.chapter_summary || cm.line, 340),
    pages: cm.pages[0] === cm.pages[1] ? [cm.pages[0]] : [cm.pages[0], cm.pages[1]],
  }));

  const afterReadingActions = verified.do
    .slice(0, 2)
    .map((d) => d.action.replace(/\.$/, ''))
    .join('; ');
  const rawSummary = {
    purpose: {
      text: `${bookSpecificPurpose} Intended for ${audience.toLowerCase()}.`,
      pages: verified.point.pages,
    },
    approach: approachParts,
    after_reading: afterReadingActions
      ? `After reading, you will be able to apply these core steps directly: ${trimClean(afterReadingActions, 280)}.`
      : `After reading, you will understand the core concepts, exact parameters, and pitfalls across ${chapters.length} sections.`,
    limits: [
      ...(verified.watch_out[0]
        ? [{ text: verified.watch_out[0].text, beyond_the_book: false }]
        : []),
      {
        text: 'Built locally offline from chapter text analysis; reconnect and click Rebuild with AI for deeper cross-chapter synthesis.',
        beyond_the_book: true,
      },
    ],
    chapter_summaries: chapterMapWithSummaries.map((cm) => ({
      chapter: cm.chapter,
      summary: cm.chapter_summary || cm.line,
    })),
  };

  // Key Insights (7-12 ranked non-overlapping insights distributed across chapters)
  const insightPool = pickDistinct(
    [
      ...roundRobinPool((s) => s.hasWarning || s.exactMatches.length > 0),
      ...roundRobinPool(),
    ],
    10
  );
  const rawKeyInsights = insightPool.map((sent, idx) => {
    const chSents = sentencesByChapter.get(sent.chapterIndex) ?? [];
    const chWarnings = chSents.filter((s) => s.hasWarning);
    const chActions = chSents.filter((s) => s.hasAction);
    const chTitle = chapters[sent.chapterIndex]?.title || '';
    const whyText = buildWhyItMatters(sent, chWarnings, chSents);
    return {
      insight: trimClean(sent.text, 195),
      why_it_matters: whyText,
      apply_it: buildApplyIt(sent, chActions, chTitle, whyText),
      pages: [sent.pageNumber],
      rank: idx + 1,
    };
  });

  const validatedBrief = validateBriefPackDeterministic(
    {
      tldr: rawTldr,
      summary: rawSummary,
      key_insights: rawKeyInsights,
    },
    document.title,
    pages,
    verified.point,
    verified.core_ideas
  );

  // --- STAGE 4: CHAPTER COVERAGE SELF-TEST + 1 AUTOMATIC REFINEMENT PASS IF < 85% ---
  onProgress?.({
    stage: 4,
    label: 'Stage 4 · Running chapter coverage check',
    detail: 'Testing whether the digest answers key factual questions from each chapter…',
    percent: 88,
  });
  await yieldToUi();

  const buildDigestSearchText = (
    ideas: DigestCoreIdea[],
    details: DigestDetail[],
    actions: DigestAction[],
    warnings: DigestWatchOut[],
    insights: DigestKeyInsight[],
    cMap: DigestChapterMapEntry[]
  ): string =>
    normalizeForComparison(
      [
        verified.point.text,
        ...validatedBrief.tldr.lines.map((l) => l.text),
        validatedBrief.tldr.start_with.text,
        validatedBrief.summary.purpose.text,
        ...validatedBrief.summary.approach.map((a) => `${a.part} ${a.text}`),
        ...insights.map((i) => `${i.insight} ${i.why_it_matters} ${i.apply_it}`),
        ...ideas.map((c) => `${c.claim} ${c.reasoning}`),
        ...details.map((d) => `${d.text} ${d.exact ?? ''}`),
        ...actions.map((a) => `${a.action} ${a.when}`),
        ...warnings.map((w) => w.text),
        ...cMap.map((m) => `${m.chapter} ${m.line} ${m.chapter_summary ?? ''}`),
      ].join(' ')
    );

  // Sample up to 6 evenly-spaced chapters for coverage testing
  const sampledChapterIndices: number[] = [];
  if (chapters.length <= 6) {
    for (let i = 0; i < chapters.length; i++) sampledChapterIndices.push(i);
  } else {
    for (let i = 0; i < 6; i++) {
      sampledChapterIndices.push(Math.round((i * (chapters.length - 1)) / 5));
    }
  }

  const coverageTargets: Array<{
    chapterIndex: number;
    chapterTitle: string;
    sourceSent: MinedSentence;
    question: string;
    keyTokens: string[];
  }> = [];

  for (const chIdx of sampledChapterIndices) {
    const ch = chapters[chIdx];
    const chSents = sentencesByChapter.get(chIdx) ?? [];
    const distinctCh = pickDistinct(chSents, 2);
    for (const s of distinctCh) {
      const topKeywords = [...s.tokens]
        .sort((a, b) => idf(b) - idf(a))
        .slice(0, 4);
      if (topKeywords.length === 0) continue;
      const focusPhrase =
        s.exactMatches[0] ||
        topKeywords.slice(0, 2).join(' / ');
      coverageTargets.push({
        chapterIndex: chIdx,
        chapterTitle: ch.title,
        sourceSent: s,
        question: `What does "${trimClean(ch.title, 48)}" establish regarding ${focusPhrase}?`,
        keyTokens: topKeywords,
      });
    }
  }

  const scoreCoverage = (searchCorpus: string): DigestCoverageQuestion[] => {
    const corpusTokens = new Set(searchCorpus.split(' '));
    return coverageTargets.map((t) => {
      const hitCount = t.keyTokens.filter((k) => corpusTokens.has(k)).length;
      const exactHit =
        t.sourceSent.exactMatches.length > 0 &&
        searchCorpus.includes(normalizeForComparison(t.sourceSent.exactMatches[0]));
      const answered = exactHit || hitCount / Math.max(1, t.keyTokens.length) >= 0.6;
      return {
        question: t.question,
        answer_from_book: trimClean(t.sourceSent.text, 200),
        page: t.sourceSent.pageNumber,
        digest_answers_it: answered,
      };
    });
  };

  let coreIdeasFinal = [...verified.core_ideas];
  let detailsFinal = [...verified.details];
  let actionsFinal = [...verified.do];
  let watchOutFinal = [...verified.watch_out];

  const coverageQuestions = scoreCoverage(
    buildDigestSearchText(
      coreIdeasFinal,
      detailsFinal,
      actionsFinal,
      watchOutFinal,
      validatedBrief.key_insights,
      chapterMapWithSummaries
    )
  );
  // Zero questions = not assessed (it used to score 100%).
  const coverageAssessed = coverageQuestions.length > 0;
  const answeredCount = coverageQuestions.filter((q) => q.digest_answers_it).length;
  const scorePct = coverageAssessed ? Math.round((answeredCount / coverageQuestions.length) * 100) : 0;
  let refinedOnce = false;

  // If coverage < 85%, the missed source sentences are added as Full-depth details so the
  // reader still gets them. The score reported is the one measured BEFORE this step:
  // re-scoring after pasting the answers in would always pass and prove nothing.
  if (coverageAssessed && scorePct < 85) {
    refinedOnce = true;
    const missed = coverageQuestions.filter((q) => !q.digest_answers_it);
    for (const m of missed) {
      const exactFound = findExactArtifactsInSentence(m.answer_from_book);
      detailsFinal.push({
        id: `detail-refine-${detailsFinal.length + 1}`,
        text: m.answer_from_book,
        exact: exactFound[0] ?? null,
        pages: [m.page],
        depth: 'full',
        ocrWarning: ocrPoorPages.includes(m.page) || undefined,
        verificationStatus: 'unverified',
      });
    }
  }

  // --- OFFLINE CROSS-BOOK "ALSO IN" LINKS ---
  const crossLinks = buildOfflineCrossBookLinks(coreIdeasFinal, document.id, otherDocuments);
  // Offline items are matched to their source sentences, but no model has checked them, so
  // they are labelled unverified rather than "supported" (review P0 item 6).
  coreIdeasFinal = coreIdeasFinal.map((idea) => ({
    ...idea,
    verificationStatus: 'unverified' as const,
    alsoIn: crossLinks.get(idea.id),
  }));
  detailsFinal = detailsFinal.map((d) => ({ ...d, verificationStatus: 'unverified' as const }));
  actionsFinal = actionsFinal.map((a) => ({ ...a, verificationStatus: 'unverified' as const }));
  watchOutFinal = watchOutFinal.map((w) => ({ ...w, verificationStatus: 'unverified' as const }));
  const offlineItemCount =
    coreIdeasFinal.length + detailsFinal.length + actionsFinal.length + watchOutFinal.length;

  const finalDigest: BookDigest = {
    version: 2,
    builtAt: Date.now(),
    modelUsed: 'offline-local-v3',
    statusLabel: 'fast_overview',
    book_type: bookType,
    audience,
    purpose,
    totalPages: pages.length,
    totalBookWords,
    targetWords,
    actualWords: 0,
    ocrPoorPages,
    chapters,
    tldr: validatedBrief.tldr,
    summary: validatedBrief.summary,
    key_insights: validatedBrief.key_insights.map((k) => ({
      ...k,
      verificationStatus: 'unverified' as const,
    })),
    point: verified.point,
    core_ideas: coreIdeasFinal,
    details: detailsFinal,
    do: actionsFinal,
    watch_out: watchOutFinal,
    chapter_map: chapterMapWithSummaries,
    beyond_the_book: verified.beyond_the_book,
    verification: {
      method: 'deterministic',
      deterministicDropped: verified.droppedCount + validatedBrief.droppedCount,
      modelChecked: 0,
      supportedCount: 0,
      fixedCount: 0,
      removedCount: 0,
      unverifiedCount: offlineItemCount + validatedBrief.key_insights.length,
    },
    coverage: {
      scorePct,
      answered: answeredCount,
      total: coverageQuestions.length,
      refinedOnce,
      questions: coverageQuestions,
      assessed: coverageAssessed,
      chaptersSampled: new Set(sampledChapterIndices).size,
      chaptersTotal: chapters.length,
    },
  };

  finalDigest.actualWords = countDigestWords(finalDigest);

  onProgress?.({
    stage: 5,
    label: 'Digest ready (Offline)',
    detail: coverageAssessed
      ? `Built locally across ${chapters.length} chapters · Coverage ${scorePct}% (${answeredCount}/${coverageQuestions.length}) · not model-checked.`
      : `Built locally across ${chapters.length} chapters · Coverage not assessed · not model-checked.`,
    percent: 100,
  });

  return finalDigest;
}
