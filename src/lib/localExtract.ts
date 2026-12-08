import type {
  DocumentSection,
  Flashcard,
  GraphEdge,
  GraphNode,
  HandsOnCommand,
  KeyPoint,
  QuizQuestion,
  StudyDocument,
  StudyLens,
} from '../types';
import { computeSha256Hex } from './db';
import { buildOfflineQuiz } from './offlineQuiz';
import {
  EXPLANATORY_VERB_REGEX,
  isHeadingOrTitleFragment,
  isOcrNoiseLine,
  normalizeForComparison,
  pickCleanSectionTitle,
  pickSubstantiveSections,
  sanitizeExtractedText,
  stripRepeatingHeadersFooters,
  TITLE_STOPWORDS,
  tokenJaccard,
} from './textClean';

interface ScoredSentence {
  text: string;
  score: number;
  sectionIndex: number;
  refLabel: string;
  sectionTitle: string;
  isOverviewSection: boolean;
}

const OVERVIEW_SECTION_REGEX =
  /\b(?:abstract|executive\s+summary|purpose|introduction|overview|scope|applicability|fundamentals|background)\b/i;

const ABBREV_PROTECT_REGEX =
  /\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|e\.g|i\.e|etc|vs|Fig|Sec|Ch|Vol|Rev|No|p|pp|U\.S)\./gi;

function stripInlineHeadingPrefix(sentence: string): string {
  let s = sentence.trim();
  // Strip inline numbered ALL-CAPS headings glued onto sentence start (e.g. "2.2 RISK FACTORS AND THREAT MODELING Threat events...")
  s = s.replace(
    /^(?:\d+(?:\.\d+){0,3}\s+)?[A-Z]{2,}(?:\s+[A-Z0-9,&/\-]{2,}){1,9}\s+(?=[A-Z][a-z]+)/,
    ''
  );
  // Strip lone inline section intro labels (e.g. "Abstract Risk assessments are...")
  s = s.replace(
    /^(?:Abstract|Executive\s+Summary|Introduction|Overview|Purpose|Background|Summary)\s+(?=[A-Z][a-z]+)/i,
    ''
  );
  return s.trim();
}

function trimAtCleanBoundary(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  // Prefer ending at a complete sentence boundary if one exists past 55% of maxLen
  const lastPeriod = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (lastPeriod >= Math.floor(maxLen * 0.55)) {
    return slice.slice(0, lastPeriod + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > 40 ? slice.slice(0, lastSpace) : slice).replace(/[,;:\-]+$/, '').trim() + '…';
}

export function splitRealSentences(content: string): string[] {
  const cleaned = sanitizeExtractedText(content);
  if (!cleaned) return [];

  // Re-join soft-wrapped lines inside paragraphs so sentences split on real punctuation, not PDF line wraps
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
    .filter((p) => p.length >= 20);

  const out: string[] = [];
  for (const para of paragraphs) {
    // Protect common abbreviations temporarily before splitting on [.!?] + space + Capital
    const protectedText = para.replace(ABBREV_PROTECT_REGEX, (m) => m.replace(/\./g, '\u0000'));
    const rawParts = protectedText.split(/(?<=[.!?]["”’)\]]?)\s+(?=[A-Z0-9"“‘(\[])/);
    for (const part of rawParts) {
      const restored = stripInlineHeadingPrefix(
        part.replace(/\u0000/g, '.').replace(/\s+/g, ' ').trim()
      );
      if (restored.length >= 24) {
        out.push(restored);
      }
    }
  }
  return out;
}

function buildDomainTermWeights(sections: DocumentSection[], docTitle: string): Map<string, number> {
  const docTitleWords = new Set(
    normalizeForComparison(docTitle)
      .split(' ')
      .filter((w) => w.length >= 3)
  );
  const docFreq = new Map<string, number>();
  const termFreq = new Map<string, number>();
  const totalDocs = Math.max(1, sections.length);

  for (const sec of sections) {
    const words = normalizeForComparison(sec.content)
      .split(' ')
      .filter((w) => w.length >= 4 && !TITLE_STOPWORDS.has(w) && !/^\d+$/.test(w));
    const seenInSec = new Set<string>();
    for (const w of words) {
      termFreq.set(w, (termFreq.get(w) ?? 0) + 1);
      if (!seenInSec.has(w)) {
        seenInSec.add(w);
        docFreq.set(w, (docFreq.get(w) ?? 0) + 1);
      }
    }
  }

  const weights = new Map<string, number>();
  for (const [term, tf] of termFreq.entries()) {
    const df = docFreq.get(term) ?? 1;
    // Favor substantive domain concepts that appear repeatedly across sections, but not filler
    const idf = Math.log(1 + totalDocs / df);
    const tfScore = Math.log(1 + tf);
    const titleBoost = docTitleWords.has(term) ? 1.15 : 1.0;
    weights.set(term, tfScore * idf * titleBoost);
  }
  return weights;
}

function scoreSentence(
  sentence: string,
  sectionTitle: string,
  docTitle: string,
  termWeights: Map<string, number>,
  isOverviewSection: boolean
): number {
  const s = sentence.trim();
  if (s.length < 48 || s.length > 420) return -10;
  if (isHeadingOrTitleFragment(s, docTitle)) return -10;
  if (tokenJaccard(s, sectionTitle) >= 0.7) return -10;

  // Reject TOC / footnote / reference citations
  if (/^(?:see\s+(?:section|appendix|table|figure)|for\s+more\s+information\s+see|available\s+at\s+http)/i.test(s)) {
    return -5;
  }
  if ((s.match(/https?:\/\//g) ?? []).length > 0 && s.length < 130) {
    return -5;
  }

  let score = 0;

  // Complete sentence punctuation & proper start
  if (/^[A-Z"“]/.test(s) && /[.!?]["”’)\]]?$/.test(s)) {
    score += 2.2;
  }

  // Explanatory verb / causal / definitional language
  if (EXPLANATORY_VERB_REGEX.test(s)) {
    score += 3.0;
  }
  if (
    /\b(?:purpose\s+of|designed\s+to|enables?\s+organizations?|consists?\s+of|defined\s+as|in\s+order\s+to|by\s+identifying|helps?\s+(?:organizations?|teams?|analysts?|engineers?)|key\s+components?|four\s+steps?|process\s+includes?|primary\s+(?:goal|objective|purpose))\b/i.test(
      s
    )
  ) {
    score += 2.8;
  }

  // Sweet-spot informative length (85–265 chars carries full context without rambling)
  if (s.length >= 85 && s.length <= 265) {
    score += 2.2;
  } else if (s.length >= 60 && s.length <= 320) {
    score += 1.0;
  }

  // Domain term density (average top-5 term weights in this sentence)
  const words = [
    ...new Set(
      normalizeForComparison(s)
        .split(' ')
        .filter((w) => w.length >= 4 && !TITLE_STOPWORDS.has(w))
    ),
  ];
  const topWeights = words
    .map((w) => termWeights.get(w) ?? 0)
    .sort((a, b) => b - a)
    .slice(0, 5);
  const avgTermWeight =
    topWeights.length > 0 ? topWeights.reduce((a, b) => a + b, 0) / topWeights.length : 0;
  score += Math.min(4.0, avgTermWeight * 0.85);

  if (isOverviewSection) {
    score += 1.6;
  }

  // Penalize sentences stuffed with numbers/tables/page refs
  const digitRatio = (s.match(/\d/g) ?? []).length / s.length;
  if (digitRatio > 0.16) score -= 2.5;

  return score;
}

function extractBestProseForSection(
  sec: DocumentSection,
  docTitle: string,
  termWeights: Map<string, number>,
  maxCount = 4
): ScoredSentence[] {
  const isOverview = OVERVIEW_SECTION_REGEX.test(`${sec.title} ${sec.content.slice(0, 220)}`);
  const candidates = splitRealSentences(sec.content);
  const scored: ScoredSentence[] = [];

  for (const text of candidates) {
    const score = scoreSentence(text, sec.title, docTitle, termWeights, isOverview);
    if (score > 1.5) {
      scored.push({
        text,
        score,
        sectionIndex: sec.index,
        refLabel: sec.refLabel,
        sectionTitle: sec.title,
        isOverviewSection: isOverview,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  const unique: ScoredSentence[] = [];
  for (const item of scored) {
    if (unique.some((u) => tokenJaccard(u.text, item.text) >= 0.55)) continue;
    unique.push(item);
    if (unique.length >= maxCount) break;
  }
  return unique;
}

/**
 * Generates a crisp, distinct topic label for a Key Insight when a section title
 * is generic ("Page 15"), repeats another section's title, or echoes the document title.
 */
function buildDistinctInsightTitle(
  secTitle: string,
  detailSentence: string,
  docTitle: string,
  usedTitles: Set<string>,
  refLabel: string
): string {
  const cleanSec = secTitle.replace(/\s+/g, ' ').trim();
  const normSec = normalizeForComparison(cleanSec);
  const secEchoesDoc = tokenJaccard(cleanSec, docTitle) >= 0.68;
  const secIsGeneric =
    !cleanSec ||
    /^(?:page|section|part)\s+\d+$/i.test(cleanSec) ||
    secEchoesDoc ||
    usedTitles.has(normSec) ||
    tokenJaccard(cleanSec, detailSentence) >= 0.72;

  if (!secIsGeneric && cleanSec.length >= 6) {
    usedTitles.add(normSec);
    return cleanSec.slice(0, 76);
  }

  // Extract a crisp, human topic phrase from the explanatory sentence itself
  const leadClause = detailSentence
    .replace(
      /^(?:in\s+addition|however|therefore|furthermore|for\s+example|specifically|importantly|additionally|note\s+that|this\s+(?:section|chapter|document|publication|guide|step|task))\s*,?\s*/i,
      ''
    )
    .split(/[,;:(—–]|\b(?:which|that|because|in\s+order\s+to|by\s+[a-z]+ing)\b/i)[0]
    .trim();

  const words = leadClause.split(/\s+/).filter(Boolean);
  let candidate =
    words.length >= 3
      ? words
          .slice(0, 7)
          .join(' ')
          .replace(/[.,;:\-]+$/, '')
      : '';

  if (candidate.length >= 10) {
    candidate = candidate.charAt(0).toUpperCase() + candidate.slice(1);
    const normCand = normalizeForComparison(candidate);
    if (!usedTitles.has(normCand) && tokenJaccard(candidate, detailSentence) < 0.72) {
      usedTitles.add(normCand);
      return candidate.slice(0, 74);
    }
  }

  const fallback =
    cleanSec && !secEchoesDoc ? `${cleanSec.slice(0, 56)} (${refLabel})` : `Key Concept (${refLabel})`;
  usedTitles.add(normalizeForComparison(fallback));
  return fallback;
}

function sampleEvenly<T>(items: T[], maxCount: number): T[] {
  if (items.length <= maxCount) return items;
  const picked: T[] = [];
  const used = new Set<number>();
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.round((i * (items.length - 1)) / (maxCount - 1));
    if (!used.has(idx)) {
      used.add(idx);
      picked.push(items[idx]);
    }
  }
  return picked;
}

function cleanHumanDocTitle(rawTitle: string): string {
  const cleaned = rawTitle.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  // Clean ugly filename slugs like "nistspecialpublication800 30r1"
  if (/^nistspecialpublication/i.test(cleaned)) {
    const m = cleaned.match(/(\d+)[- ]?(\d+(?:r\d+)?)/i);
    if (m) return `NIST SP ${m[1]}-${m[2].toUpperCase()}`;
  }
  return cleaned || 'Imported Document';
}

/**
 * Explicit OFFLINE-ONLY deterministic document extractor (zero AI calls).
 * Strips repeating PDF running headers/footers, skips cover/TOC boilerplate,
 * and ranks genuine explanatory prose sentences for TL;DR, Executive Summary,
 * Chapters, and Source-Pinned Key Insights.
 */
export async function buildLocalOfflineDistillation(params: {
  title: string;
  rawText: string;
  sections?: DocumentSection[];
  preserveDocId?: string;
  format: string;
  version?: string;
  publicationDate?: string;
  sourceUrl?: string;
  lens: StudyLens;
  existingNodes: GraphNode[];
}): Promise<{
  document: StudyDocument;
  nodes: GraphNode[];
  edges: GraphEdge[];
  flashcards: Flashcard[];
  quizzes: QuizQuestion[];
}> {
  const now = Date.now();
  const docId =
    params.preserveDocId || `doc-${now}-${Math.random().toString(36).slice(2, 7)}`;
  const sha256 = await computeSha256Hex(params.rawText);
  const displayTitle = cleanHumanDocTitle(params.title);

  const rawSections =
    params.sections && params.sections.length > 0
      ? params.sections
      : splitIntoSections(params.rawText, docId);

  // 1. Sanitize every section so OCR gibberish & dot-leaders never leak
  const sanitizedSections: DocumentSection[] = [];
  for (const sec of rawSections) {
    const cleanedContent = sanitizeExtractedText(sec.content);
    const words = cleanedContent.match(/\b[a-zA-Z]{3,}\b/g) ?? [];
    if (cleanedContent.length < 20 || words.length < 2) continue;

    const rawTitle = sanitizeExtractedText(sec.title);
    const safeTitle =
      rawTitle && rawTitle.length >= 3 && !isOcrNoiseLine(rawTitle)
        ? rawTitle.slice(0, 84)
        : pickCleanSectionTitle(cleanedContent, sec.refLabel, displayTitle);

    sanitizedSections.push({
      ...sec,
      id: sec.id || `${docId}-sec-${sanitizedSections.length + 1}`,
      index: sanitizedSections.length + 1,
      title: safeTitle,
      content: cleanedContent,
    });
  }

  // 2. Strip cross-page repeating PDF running headers & footers (e.g. "Special Publication 800-30 Guide for...")
  const strippedSections = stripRepeatingHeadersFooters(sanitizedSections, displayTitle);

  const finalSections: DocumentSection[] =
    strippedSections.length > 0
      ? strippedSections
      : [
          {
            id: `${docId}-sec-1`,
            index: 1,
            title: displayTitle.slice(0, 84) || 'Document Excerpt',
            refLabel: 'Section 1',
            content: sanitizeExtractedText(params.rawText) || params.rawText.slice(0, 2000),
          },
        ];

  // 3. Filter out cover pages, agency title banners, copyright/authority notices, and TOC pages
  const substantiveSections = pickSubstantiveSections(finalSections, displayTitle);

  // 4. Compute corpus domain term weights & score real explanatory sentences across all substantive sections
  const termWeights = buildDomainTermWeights(substantiveSections, displayTitle);

  const sectionProseMap = new Map<string, ScoredSentence[]>();
  const allScoredSentences: ScoredSentence[] = [];
  for (const sec of substantiveSections) {
    const ranked = extractBestProseForSection(sec, displayTitle, termWeights, 4);
    sectionProseMap.set(sec.id, ranked);
    allScoredSentences.push(...ranked);
  }

  // Prioritize substantive sections that actually have real prose sentences
  const proseRichSections = substantiveSections.filter(
    (s) => (sectionProseMap.get(s.id)?.length ?? 0) > 0
  );
  const poolForInsights = proseRichSections.length >= 3 ? proseRichSections : substantiveSections;
  const representativeSections = sampleEvenly(poolForInsights, 8);
  const graphSections = sampleEvenly(poolForInsights, 10);

  const shortCode = displayTitle
    .split(/\s+/)
    .slice(0, 3)
    .join(' ')
    .slice(0, 18);

  // 5. Build distinct, context-rich Source-Pinned Key Insights (never echoing headings!)
  const usedInsightTitles = new Set<string>();
  const usedInsightDetails: string[] = [];
  const keyPoints: KeyPoint[] = [];

  for (const sec of representativeSections) {
    const ranked = sectionProseMap.get(sec.id) ?? [];
    // Pick the best 1-2 sentences not already covered by an earlier insight
    const freshSentences = ranked.filter(
      (cand) => !usedInsightDetails.some((prev) => tokenJaccard(prev, cand.text) >= 0.5)
    );

    let detail = '';
    if (
      freshSentences.length >= 2 &&
      freshSentences[0].text.length < 155 &&
      freshSentences[0].text.length + freshSentences[1].text.length + 1 <= 340
    ) {
      detail = `${freshSentences[0].text} ${freshSentences[1].text}`;
    } else if (freshSentences.length >= 1) {
      detail = freshSentences[0].text;
    } else {
      // Fallback: grab the longest non-heading prose chunk on the page
      const fallbackSentences = splitRealSentences(sec.content).filter(
        (s) => s.length >= 45 && !isHeadingOrTitleFragment(s, displayTitle)
      );
      detail =
        fallbackSentences[0] ||
        trimAtCleanBoundary(sec.content, 260);
    }

    detail = trimAtCleanBoundary(detail, 340);
    if (!detail || usedInsightDetails.some((prev) => tokenJaccard(prev, detail) >= 0.65)) {
      continue;
    }

    const insightTitle = buildDistinctInsightTitle(
      sec.title,
      detail,
      displayTitle,
      usedInsightTitles,
      sec.refLabel
    );

    usedInsightDetails.push(detail);
    keyPoints.push({
      id: `${docId}-kp-${keyPoints.length + 1}`,
      title: insightTitle,
      detail,
      sourceRef: sec.refLabel,
      importance: keyPoints.length < 3 ? 'core' : 'supporting',
    });
  }

  // Fallback if a tiny doc yielded 0 points
  if (keyPoints.length === 0 && finalSections[0]) {
    const s0 = finalSections[0];
    const cleanBody = s0.content.replace(/\s+/g, ' ').trim().slice(0, 260);
    keyPoints.push({
      id: `${docId}-kp-1`,
      title: s0.title !== cleanBody ? s0.title : `Overview (${s0.refLabel})`,
      detail: cleanBody,
      sourceRef: s0.refLabel,
      importance: 'core',
    });
  }

  // 6. Build a genuinely meaningful Executive Summary & TL;DR from top-ranked prose (Overview + Body)
  const overviewCandidates = allScoredSentences
    .filter((s) => s.isOverviewSection)
    .sort((a, b) => b.score - a.score);
  const bodyCandidates = allScoredSentences
    .filter((s) => !s.isOverviewSection)
    .sort((a, b) => b.score - a.score);

  const summaryPicked: ScoredSentence[] = [];
  const addUniqueSummary = (cand: ScoredSentence) => {
    if (summaryPicked.some((p) => tokenJaccard(p.text, cand.text) >= 0.48)) return false;
    summaryPicked.push(cand);
    return true;
  };

  for (const c of overviewCandidates) {
    if (summaryPicked.length >= 2) break;
    addUniqueSummary(c);
  }
  for (const c of bodyCandidates) {
    if (summaryPicked.length >= 4) break;
    addUniqueSummary(c);
  }
  if (summaryPicked.length < 2) {
    for (const c of [...overviewCandidates, ...bodyCandidates]) {
      if (summaryPicked.length >= 3) break;
      addUniqueSummary(c);
    }
  }

  const executiveSummary =
    summaryPicked.length > 0
      ? summaryPicked.map((s) => s.text).join(' ')
      : keyPoints
          .slice(0, 3)
          .map((kp) => kp.detail)
          .join(' ');

  const tldrOneLiner =
    trimAtCleanBoundary(
      overviewCandidates[0]?.text || summaryPicked[0]?.text || keyPoints[0]?.detail || '',
      240
    ) ||
    `${displayTitle} covers ${substantiveSections.length} substantive sections ready for full reading and AI distillation.`;

  // Format TL;DR bullets cleanly with real context (never "Title — Title"!)
  const tldrBullets: string[] = [];
  const seenBullets: string[] = [tldrOneLiner];
  for (const kp of keyPoints) {
    if (tldrBullets.length >= 3) break;
    if (seenBullets.some((b) => tokenJaccard(b, kp.detail) >= 0.55)) continue;
    seenBullets.push(kp.detail);
    const detailStartsWithTitle =
      normalizeForComparison(kp.detail).startsWith(normalizeForComparison(kp.title)) ||
      tokenJaccard(kp.title, kp.detail) >= 0.55;
    tldrBullets.push(
      detailStartsWithTitle
        ? trimAtCleanBoundary(kp.detail, 210)
        : `${kp.title}: ${trimAtCleanBoundary(kp.detail, 190)}`
    );
  }
  // If top bullets overlapped with one-liner, fill from remaining high-scoring body sentences
  if (tldrBullets.length < 3) {
    for (const cand of bodyCandidates) {
      if (tldrBullets.length >= 3) break;
      if (seenBullets.some((b) => tokenJaccard(b, cand.text) >= 0.48)) continue;
      seenBullets.push(cand.text);
      tldrBullets.push(trimAtCleanBoundary(cand.text, 200));
    }
  }

  // 7. Build Knowledge Graph nodes & edges from clean topics
  const rootNodeId = `node-${docId}-root`;
  const nodes: GraphNode[] = [
    {
      id: rootNodeId,
      label: displayTitle.slice(0, 34),
      type: 'framework',
      documentId: docId,
      sourceRef: 'Document Root',
      summary: tldrOneLiner.slice(0, 200),
    },
  ];
  const edges: GraphEdge[] = [];
  const usedNodeLabels = new Set<string>([normalizeForComparison(displayTitle)]);

  graphSections.forEach((sec, idx) => {
    const ranked = sectionProseMap.get(sec.id) ?? [];
    const leadSentence =
      ranked[0]?.text || sec.content.replace(/\s+/g, ' ').trim().slice(0, 180);
    const nodeLabel = buildDistinctInsightTitle(
      sec.title,
      leadSentence,
      displayTitle,
      usedNodeLabels,
      sec.refLabel
    ).slice(0, 34);
    const nodeId = `node-${docId}-s${idx + 1}`;
    nodes.push({
      id: nodeId,
      label: nodeLabel,
      type: idx % 2 === 0 ? 'domain' : 'principle',
      documentId: docId,
      sourceRef: sec.refLabel,
      summary: leadSentence.slice(0, 200),
    });
    edges.push({
      id: `edge-${docId}-r-${idx + 1}`,
      source: nodeId,
      target: rootNodeId,
      relation: 'part_of',
      note: `Grounded in ${sec.refLabel}`,
    });

    const hay = `${nodeLabel} ${sec.content.slice(0, 500)}`.toLowerCase();
    for (const existing of params.existingNodes ?? []) {
      const token = existing.label.toLowerCase();
      if (token.length >= 5 && hay.includes(token)) {
        edges.push({
          id: `edge-xlink-${docId}-${idx}-${existing.id}`,
          source: nodeId,
          target: existing.id,
          relation: 'maps_to',
          note: `Term match "${existing.label}" detected locally`,
        });
        break;
      }
    }
  });

  // 8. Build Flashcards, Chapter Breakdowns & Outcomes grounded in real extracted prose
  const flashcards: Flashcard[] = keyPoints.slice(0, 5).map((kp, i) => ({
    id: `card-${docId}-${i + 1}`,
    documentId: docId,
    sourceRef: kp.sourceRef,
    lens: params.lens,
    level: i % 2 === 0 ? 'isolated' : 'integrated',
    front:
      i % 2 === 0
        ? `What does ${displayTitle} establish regarding "${kp.title}" (${kp.sourceRef})?`
        : `Why does "${kp.title}" matter operationally in ${displayTitle}, and how does it connect to surrounding controls?`,
    back: kp.detail,
    schemaLink: `Extracted locally from ${kp.sourceRef}. Click Re-Distill Lens online for deeper cross-framework synthesis.`,
    sourceExcerpt: kp.detail,
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    lapses: 0,
    dueAt: now,
    createdAt: now,
  }));

  const usedChapterTitles = new Set<string>();
  const chapters = representativeSections.map((sec, idx) => {
    const ranked = sectionProseMap.get(sec.id) ?? [];
    const coreIdea = (
      ranked[0]?.text ||
      splitRealSentences(sec.content).find((s) => !isHeadingOrTitleFragment(s, displayTitle)) ||
      sec.content.replace(/\s+/g, ' ').trim()
    ).slice(0, 260);
    const title = buildDistinctInsightTitle(
      sec.title,
      coreIdea,
      displayTitle,
      usedChapterTitles,
      sec.refLabel
    );
    const keyTakeaways = ranked
      .slice(1, 3)
      .map((s) => s.text.slice(0, 190))
      .filter((t) => tokenJaccard(t, coreIdea) < 0.55);
    return {
      id: `${docId}-ch-${idx + 1}`,
      index: idx + 1,
      title,
      refLabel: sec.refLabel,
      coreIdea,
      keyTakeaways,
    };
  });

  const keyOutcomes = keyPoints.slice(0, 4).map((kp, i) => ({
    id: `${docId}-out-${i + 1}`,
    statement: `Explain and apply "${kp.title}" — ${kp.detail.slice(0, 120)}${kp.detail.length > 120 ? '…' : ''}`,
    verificationPrompt: `Without checking ${kp.sourceRef}, explain "${kp.title}" in your own words and describe one failure mode if skipped.`,
    sourceRef: kp.sourceRef,
    attained: false,
  }));

  const commands = extractOfflineHandsOnCommands(substantiveSections, docId);
  const totalCleanChars = finalSections.reduce((sum, s) => sum + s.content.length, 0);

  const document: StudyDocument = {
    id: docId,
    title: displayTitle,
    shortCode,
    category: 'Offline Extract',
    format: params.format,
    version: params.version || 'Local copy',
    publicationDate: params.publicationDate || 'Local import',
    sourceUrl: params.sourceUrl,
    sha256,
    createdAt: now,
    updatedAt: now,
    lens: params.lens,
    distilledWith: 'local',
    charCount: totalCleanChars || params.rawText.length,
    sampledCharCount: totalCleanChars || params.rawText.length,
    tldr: {
      oneLiner: tldrOneLiner,
      keyBullets: tldrBullets,
      bottomLineAction:
        commands.length > 0
          ? `Practice the ${commands.length} extracted hands-on command(s) in Lab IDE, then use Read Document to review full context.`
          : `Click Read Document to read or listen to the full source with highlights, or click Re-Distill Lens online for deep AI synthesis.`,
    },
    hook:
      overviewCandidates[0]?.text ||
      `Local semantic extract across ${substantiveSections.length} substantive sections of ${displayTitle}. Open Read Document for the full text with read-aloud, or click Re-Distill Lens online for deep AI synthesis.`,
    summary:
      executiveSummary ||
      `Offline structural extract of ${displayTitle}. Contains ${finalSections.length} source-pinned sections.`,
    visualTakeaways: keyPoints
      .slice(0, 4)
      .map((k) =>
        tokenJaccard(k.title, k.detail) >= 0.55
          ? k.detail.slice(0, 145)
          : `${k.title}: ${k.detail.slice(0, 120)}`
      ),
    chapters,
    keyOutcomes,
    commands,
    keyPoints,
    deepProcessing: {
      bigPictureSchema:
        executiveSummary.slice(0, 420) ||
        'Extracted locally without AI synthesis. Click "Re-Distill Lens" when online for cross-framework comparisons, analogies, and vertical translations.',
      verticalTranslation: {
        cisaAssurance:
          'Offline extract: Identify what objective audit evidence proves these requirements operate consistently.',
        cisspArchitecture:
          'Offline extract: Map where these concepts alter enterprise risk prioritization or system boundaries.',
        cysaDetection:
          'Offline extract: Note which monitoring alerts or threat signals reveal violations of this guidance.',
        btl2Telemetry:
          'Offline extract: Identify concrete host/network artifacts that substantiate compliance or compromise.',
        teacherExtraction:
          'Offline extract: Draft a 2-minute analogy or diagram connecting the core takeaways.',
      },
      comparisons: [],
      analogies: [],
      challenges: [
        {
          id: `chal-${docId}-1`,
          prompt: `Without looking back at ${displayTitle}, explain in your own words how "${keyPoints[0]?.title || 'its core process'}" connects to "${keyPoints[1]?.title || 'downstream verification'}" and where it overlaps with a standard you already know.`,
          targetSchemaLinks: keyPoints.slice(0, 3).map((k) => k.title),
          sourceRef: keyPoints[0]?.sourceRef ?? 'Section 1',
        },
      ],
    },
    sections: finalSections,
    qaHistory: [],
  };

  // 1.0.7: books added offline get quiz questions picked from their own text.
  return { document, nodes, edges, flashcards, quizzes: buildOfflineQuiz(document, { count: 10, now }) };
}

export function splitIntoSections(rawText: string, docId: string): DocumentSection[] {
  const cleaned = sanitizeExtractedText(rawText);
  if (!cleaned) {
    return [
      {
        id: `${docId}-sec-1`,
        index: 1,
        title: 'Document Excerpt',
        refLabel: 'Section 1',
        content: 'Empty document text.',
      },
    ];
  }

  const lines = cleaned.split('\n');
  const sections: DocumentSection[] = [];
  let currentTitle = 'Overview';
  let currentRef = 'Section 1';
  let buffer: string[] = [];

  const headingRegex =
    /^(#{1,4}\s+.+|Chapter\s+\d+[:.\s].+|Section\s+\d+[:.\s].+|Page\s+\d+.*|[A-Z]{2}\.[A-Z]{2}-\d+.*)$/i;

  const flush = () => {
    const content = buffer.join('\n').trim();
    if (content.length > 0) {
      const idx = sections.length + 1;
      const cleanTitle =
        currentTitle && !isOcrNoiseLine(currentTitle)
          ? currentTitle.replace(/^#+\s*/, '').trim().slice(0, 90)
          : pickCleanSectionTitle(content, currentRef);
      sections.push({
        id: `${docId}-sec-${idx}`,
        index: idx,
        title: cleanTitle,
        refLabel: currentRef,
        content,
      });
    }
    buffer = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (headingRegex.test(trimmed) && buffer.join('\n').trim().length > 80) {
      flush();
      currentTitle = trimmed.replace(/^#+\s*/, '').trim();
      currentRef = `Section ${sections.length + 1}`;
    } else if (headingRegex.test(trimmed) && sections.length === 0 && buffer.length === 0) {
      currentTitle = trimmed.replace(/^#+\s*/, '').trim();
      currentRef = 'Section 1';
    } else {
      buffer.push(line);
    }
  }
  flush();

  if (sections.length === 1 && cleaned.length > 2200) {
    const chunks: DocumentSection[] = [];
    const paragraphs = cleaned.split(/\n{2,}/);
    let acc = '';
    let idx = 1;
    for (const para of paragraphs) {
      if ((acc + '\n\n' + para).length > 1800 && acc.length > 300) {
        const cleanBody = acc.trim();
        chunks.push({
          id: `${docId}-sec-${idx}`,
          index: idx,
          title: pickCleanSectionTitle(cleanBody, `Part ${idx}`),
          refLabel: `Part ${idx}`,
          content: cleanBody,
        });
        idx += 1;
        acc = para;
      } else {
        acc = acc ? `${acc}\n\n${para}` : para;
      }
    }
    if (acc.trim()) {
      const cleanBody = acc.trim();
      chunks.push({
        id: `${docId}-sec-${idx}`,
        index: idx,
        title: pickCleanSectionTitle(cleanBody, `Part ${idx}`),
        refLabel: `Part ${idx}`,
        content: cleanBody,
      });
    }
    return chunks;
  }

  return sections;
}

const CLI_PREFIX_REGEX =
  /^(?:\$\s+|#\s+|PS>\s+|C:\\>\s+)?(?:sudo\s+)?(openssl|tshark|tcpdump|nmap|curl|wget|jq|syft|grype|cosign|kubectl|docker|podman|helm|terraform|ansible|ssh|scp|dig|nslookup|whois|netstat|netsh|wmic|icacls|reg|sc|ss|ip|arp|route|iptables|nft|ufw|auditctl|ausearch|aureport|systemctl|journalctl|certutil|wevtutil|powershell|pwsh|Get-[A-Z][a-zA-Z]+|Set-[A-Z][a-zA-Z]+|Invoke-[A-Z][a-zA-Z]+|osqueryi|zeek|suricata|yara|sigma|grep|rg|awk|sed|find|chmod|chown|sha256sum|gpg|git|python3?|pip|npm|aws|az|gcloud|nc|ncat|socat|sqlmap|nikto|gobuster|ffuf|hydra|john|hashcat|msfvenom|msfconsole)\b/;

// Words that frequently begin ordinary English prose sentences and must ONLY be
// treated as CLI commands when accompanied by explicit shell syntax (flags, prompt, paths, pipes).
const AMBIGUOUS_ENGLISH_CLI_TOOLS = new Set([
  'find',
  'ip',
  'route',
  'dig',
  'ss',
  'sc',
  'reg',
  'nc',
  'sh',
  'arp',
  'john',
  'hydra',
  'whois',
  'grep',
  'awk',
  'sed',
  'git',
  'ssh',
  'scp',
  'curl',
  'ping',
  'tcpdump',
  'tshark',
  'nmap',
  'python',
  'python3',
  'powershell',
  'pwsh',
]);

function looksLikeRealCliCommand(rawLine: string, toolToken: string): boolean {
  const hasPrompt = /^(?:\$\s+|#\s+|PS>\s+|C:\\>\s+|sudo\s+)/.test(rawLine);
  const cleaned = rawLine.replace(/^(?:\$\s+|#\s+|PS>\s+|C:\\>\s+)/, '').trim();
  const toolLower = toolToken.toLowerCase();

  // Reject prose sentences immediately (ends with sentence punctuation & has English prose connectors)
  const proseStopWords =
    cleaned.match(
      /\b(?:the|this|that|these|those|is|are|was|were|be|been|have|has|had|will|would|could|should|can|may|might|and|or|but|with|from|into|during|because|when|where|which|their|our|your|they|didn't|don't|can't)\b/gi
    )?.length ?? 0;

  // Check for concrete command-line syntax markers
  const hasFlag = /(?:^|\s)--?[a-zA-Z][a-zA-Z0-9_-]*\b|(?:^|\s)\/[a-zA-Z]{1,12}\b/.test(cleaned);
  const hasPipeOrRedirect = /\s(?:\||&&|\|\||>>?|<<?)\s/.test(cleaned);
  const hasPathOrNetTarget =
    /(?:\s(?:\/[a-zA-Z0-9_.-]+){1,}|\s[A-Za-z]:\\|\bHKLM\\|\bHKCU\\|https?:\/\/|\b\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?\b|\s\.\s)/.test(
      cleaned
    );
  const isPowershellCmdlet = /^(?:Get|Set|Invoke|New|Remove|Select|Where|Format)-[A-Z]/.test(
    toolToken
  );

  // If line ends like English prose and has no prompt/pipe/flags, it's prose, not a command
  if (/[.!?]$/.test(cleaned) && proseStopWords >= 2 && !hasPrompt && !hasPipeOrRedirect) {
    return false;
  }

  // Reject lines that look like numbered prose or prose clauses mentioning a tool
  if (proseStopWords >= 4 && !hasPrompt && !hasPipeOrRedirect) {
    return false;
  }

  // Reject "find the...", "tcpdump is...", "ip address..." style English phrases
  const afterTool = cleaned.slice(toolToken.length).trim();
  if (
    /^(?:the|a|an|is|are|was|were|can|will|should|out|that|what|how|why|in|on|of|to|for|with|and|or|address|addresses|traffic|packets?|logs?|gaps?|more|your|our)\b/i.test(
      afterTool
    )
  ) {
    return false;
  }

  if (AMBIGUOUS_ENGLISH_CLI_TOOLS.has(toolLower)) {
    // Ambiguous tool names require explicit CLI syntax (prompt, flag, pipe, or path/IP)
    if (!hasPrompt && !hasFlag && !hasPipeOrRedirect && !hasPathOrNetTarget) {
      return false;
    }
  } else if (!isPowershellCmdlet) {
    // Even specialized tool names must look like an invocation, not a prose mention
    if (!hasPrompt && !hasFlag && !hasPipeOrRedirect && !hasPathOrNetTarget && cleaned.split(/\s+/).length > 8) {
      return false;
    }
  }

  // Commands shouldn't look like multi-sentence paragraphs
  if (cleaned.split(/\s+/).length > 26 && !hasPipeOrRedirect) {
    return false;
  }

  return true;
}

export function extractOfflineHandsOnCommands(
  sections: DocumentSection[],
  docId: string
): HandsOnCommand[] {
  const results: HandsOnCommand[] = [];
  const seen = new Set<string>();
  const batchStamp = Date.now();

  for (const sec of sections) {
    const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let match: RegExpExecArray | null;
    while ((match = fenceRegex.exec(sec.content)) !== null) {
      const lang = (match[1] || 'cli').toLowerCase();
      const body = match[2].trim();
      if (!body || body.length < 6 || body.length > 600) continue;
      if (['json', 'yaml', 'yml', 'xml', 'html', 'css'].includes(lang)) continue;
      const sig = body.toLowerCase();
      if (seen.has(sig)) continue;
      seen.add(sig);

      const beforeText = sec.content
        .slice(Math.max(0, match.index - 240), match.index)
        .replace(/\s+/g, ' ')
        .trim();
      const contextSentence =
        beforeText.split(/(?<=[.!?])\s+/).slice(-2).join(' ').trim() ||
        `Extracted from ${sec.title} (${sec.refLabel}).`;

      results.push({
        id: `${docId}-cmd-${batchStamp}-${results.length + 1}`,
        title: `${sec.title.slice(0, 52)} (${lang})`,
        command: body,
        shell: lang || 'cli',
        context: contextSentence,
        expectedOutput: `Review the command output against the criteria described in ${sec.refLabel}.`,
        sourceRef: sec.refLabel,
        origin: 'extracted',
        practiced: false,
      });
      if (results.length >= 16) return results;
    }

    const lines = sec.content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i].trim();
      if (rawLine.length < 8 || rawLine.length > 220) continue;
      if (rawLine.startsWith('```')) continue;
      const cliMatch = rawLine.match(CLI_PREFIX_REGEX);
      if (!cliMatch) continue;
      if (!looksLikeRealCliCommand(rawLine, cliMatch[1])) continue;

      const cleanedCmd = rawLine.replace(/^(?:\$\s+|#\s+|PS>\s+|C:\\>\s+)/, '').trim();
      const sig = cleanedCmd.toLowerCase();
      if (seen.has(sig)) continue;
      seen.add(sig);

      const prevContext = lines
        .slice(Math.max(0, i - 2), i)
        .map((l) => l.trim())
        .filter((l) => l.length > 10 && !CLI_PREFIX_REGEX.test(l) && !isOcrNoiseLine(l))
        .join(' ')
        .slice(0, 240);

      const nextContext = lines
        .slice(i + 1, Math.min(lines.length, i + 3))
        .map((l) => l.trim())
        .filter((l) => l.length > 10 && !CLI_PREFIX_REGEX.test(l) && !isOcrNoiseLine(l))
        .join(' ')
        .slice(0, 200);

      const tool = cliMatch[1].toLowerCase();
      const shell =
        tool.startsWith('get-') ||
        tool.startsWith('set-') ||
        tool.startsWith('invoke-') ||
        tool.includes('powershell') ||
        tool === 'wevtutil' ||
        tool === 'certutil' ||
        tool === 'netsh' ||
        tool === 'wmic' ||
        tool === 'icacls'
          ? 'powershell'
          : tool;

      results.push({
        id: `${docId}-cmd-${batchStamp}-${results.length + 1}`,
        title: `${tool} · ${sec.title.slice(0, 44)}`,
        command: cleanedCmd,
        shell,
        context: prevContext || `Hands-on command pulled from ${sec.title} (${sec.refLabel}).`,
        expectedOutput: nextContext || `Verify execution results against ${sec.refLabel}.`,
        sourceRef: sec.refLabel,
        origin: 'extracted',
        practiced: false,
      });
      if (results.length >= 16) return results;
    }
  }

  return results;
}
