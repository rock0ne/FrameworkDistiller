import type {
  BookDigest,
  DigestBookType,
  DigestChapterDef,
  DigestCoverageQuestion,
  DigestCrossBookLink,
  DigestVerificationSummary,
  StudyDocument,
} from '../types';
import { safeFetchJson } from './api';
import {
  applyDeterministicVerification,
  CHAPTER_TYPE_TEMPLATES,
  chunkPagesWithMarkers,
  computeTargetDigestWords,
  countDigestWords,
  formatPagesWithMarkers,
  normalizeAndSplitChapters,
  prepareBookPages,
  validateBriefPackDeterministic,
  condenseChapterNotesForSynthesis,
  fitArraysToBudget,
} from './digestPipeline';
import { addCounts, applyOutcomes, buildPageContext, isChecked, keepRejected, verifyWithRecheck } from './digestVerify';
import type { VerifyFn, VerifyUnit, VerifyVerdict } from './digestVerify';
import type { ChapterNotesResult, PreparedPage } from './digestPipeline';

export interface DigestBuildProgress {
  stage: 0 | 1 | 2 | 3 | 4 | 5;
  label: string;
  detail: string;
  percent: number;
}

/** Digest body after Stage 2 + deterministic checks, before the brief is written. */
type BodyDigest = ReturnType<typeof applyDeterministicVerification>;

interface ClassifyResponse {
  book_type: DigestBookType;
  audience: string;
  purpose: string;
  chapters: Array<{
    title: string;
    start_page: number;
    end_page: number;
    type: string;
    pages_estimated?: boolean;
  }>;
  modelUsed?: string;
}

interface ChapterNotesApiResponse {
  chapter: string;
  items: ChapterNotesResult['items'];
  droppedCount: number;
}

interface SynthesizeApiResponse {
  digest: {
    point: { text: string; pages: number[] };
    core_ideas: Array<{ claim: string; reasoning: string; pages: number[]; depth?: string }>;
    details: Array<{ text: string; exact?: string | null; pages: number[]; depth?: string }>;
    do: Array<{ action: string; when: string; pages: number[]; depth?: string }>;
    watch_out: Array<{ text: string; pages: number[]; depth?: string }>;
    chapter_map: Array<{ chapter: string; pages: [number, number]; line: string }>;
    beyond_the_book: Array<{ text: string }>;
  };
  modelUsed?: string;
}

interface BriefPackApiResponse {
  tldr: {
    lines: Array<{ text: string; pages: number[] }>;
    start_with: { text: string; pages: number[] };
  };
  summary: {
    purpose: { text: string; pages: number[] };
    approach: Array<{ part: string; text: string; pages: number[] }>;
    after_reading: string;
    limits: Array<{ text: string; beyond_the_book: boolean; pages?: number[] }>;
    chapter_summaries?: Array<{ chapter: string; summary: string }>;
  };
  key_insights: Array<{
    insight: string;
    why_it_matters: string;
    apply_it: string;
    pages: number[];
    rank: number;
  }>;
}

interface VerifyBatchApiResponse {
  results: Array<{
    id: string;
    verdict: 'supported' | 'partly' | 'not_supported';
    fixedFields?: Record<string, string> | null;
  }>;
}

interface CoverageApiResponse {
  questions: DigestCoverageQuestion[];
}

interface CrossLinksApiResponse {
  links: Array<{
    coreIdeaId: string;
    bookId: string;
    bookTitle: string;
    page: number;
    difference: string;
  }>;
}

function getPageRange(pages: PreparedPage[], startPage: number, endPage: number): PreparedPage[] {
  return pages.filter((p) => p.pageNumber >= startPage && p.pageNumber <= endPage);
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  });

  await Promise.all(runners);
  return results;
}

/**
 * Full 5-stage Book Digest v2 pipeline (Spec §5):
 *   Stage 0: Prepare pages with [[p.N]] markers, score OCR quality, classify book & chapters (Prompt A), split > 25p.
 *   Stage 1: Read each full chapter and extract candidate items with quotes & importance (Prompt B).
 *   Stage 2: Whole-book synthesis across all chapter notes + full text where it fits (Prompt C).
 *   Stage 3: Deterministic checks (pages, symbols) + Prompt D page-grounded verification on Core + sample of Full.
 *   Stage 4: Prompt E chapter coverage questions + 1 automatic miss-feedback refinement loop if < 85%.
 *   Cross-book: Identify shared ideas across other digested books ("Also in: Book X, p.N").
 */
export async function buildBookDigestPipeline(params: {
  document: StudyDocument;
  otherDocuments: StudyDocument[];
  onProgress?: (p: DigestBuildProgress) => void;
}): Promise<BookDigest> {
  const { document, otherDocuments, onProgress } = params;
  const emit = (p: DigestBuildProgress) => onProgress?.(p);

  // --- STAGE 0: Prepare pages, score OCR quality, and classify book + chapters (Prompt A) ---
  emit({
    stage: 0,
    label: 'Stage 0 · Preparing pages & classifying book',
    detail: 'Indexing pages with [[p.N]] markers, scoring OCR quality, and detecting chapters…',
    percent: 6,
  });

  const pages = prepareBookPages(document.sections);
  if (pages.length === 0) {
    throw new Error('This document has no readable pages to build a Book Digest.');
  }

  const pageMap = new Map<number, PreparedPage>();
  for (const p of pages) pageMap.set(p.pageNumber, p);

  const ocrPoorPages = pages.filter((p) => p.ocrPoor).map((p) => p.pageNumber);
  const totalBookWords = pages.reduce((sum, p) => sum + p.wordCount, 0);
  const targetWords = computeTargetDigestWords(totalBookWords);

  // Build input for Prompt A: first 10 pages + compact heading index of the whole book
  const firstTenText = formatPagesWithMarkers(pages.slice(0, 12), 28000);
  const headingOutline = pages
    .map((p) => `[[p.${p.pageNumber}]] ${p.title.slice(0, 90)}`)
    .join('\n')
    .slice(0, 12000);

  const classifyRes = await safeFetchJson<ClassifyResponse>(
    '/api/digest/classify',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: document.title,
        totalPages: pages[pages.length - 1]?.pageNumber ?? pages.length,
        firstPagesText: firstTenText,
        headingOutline,
      }),
    },
    { timeoutMs: 90_000, retries: 1 }
  );

  const bookType: DigestBookType = classifyRes.book_type || 'practitioner';
  const chapters: DigestChapterDef[] = normalizeAndSplitChapters(
    classifyRes.chapters || [],
    pages,
    bookType,
    25
  );

  // --- STAGE 1: Chapter notes (one call per chapter, Prompt B) ---
  let completedChapters = 0;
  emit({
    stage: 1,
    label: `Stage 1 · Reading chapters (0/${chapters.length})`,
    detail: `Classified as ${bookType}. Extracting grounded notes with exact details & quotes…`,
    percent: 16,
  });

  const chapterNotesList = await runWithConcurrency(
    chapters,
    3,
    async (ch): Promise<ChapterNotesResult> => {
      const chPages = getPageRange(pages, ch.start_page, ch.end_page);
      // Long chapters are read in several requests instead of being cut at 75,000 characters,
      // and each request is told only the pages it actually contains (review P0 item 2).
      const chunks = chunkPagesWithMarkers(chPages, 75000);
      const res: ChapterNotesApiResponse = { chapter: '', items: [], droppedCount: 0 };
      for (const chunk of chunks) {
        const part = await safeFetchJson<ChapterNotesApiResponse>(
          '/api/digest/chapter-notes',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              bookTitle: document.title,
              bookType,
              chapterTitle: chunks.length > 1 ? `${ch.title} (part ${chunks.indexOf(chunk) + 1} of ${chunks.length})` : ch.title,
              chapterType: ch.type,
              templateLine: CHAPTER_TYPE_TEMPLATES[ch.type],
              chapterText: chunk.text,
              validPages: chunk.pages,
            }),
          },
          { timeoutMs: 110_000, retries: 1 }
        );
        const offset = res.items?.length ?? 0;
        res.chapter = res.chapter || part.chapter || '';
        res.items = [
          ...(res.items || []),
          ...(part.items || []).map((it) =>
            offset > 0 && Array.isArray((it as { depends_on?: number[] }).depends_on)
              ? { ...it, depends_on: (it as { depends_on?: number[] }).depends_on!.map((d) => d + offset) }
              : it
          ),
        ];
        res.droppedCount = (res.droppedCount || 0) + (part.droppedCount || 0);
      }

      completedChapters += 1;
      const pct = 16 + Math.round((completedChapters / chapters.length) * 34);
      emit({
        stage: 1,
        label: `Stage 1 · Reading chapters (${completedChapters}/${chapters.length})`,
        detail: `Finished notes for "${ch.title}" (p.${ch.start_page}–${ch.end_page})`,
        percent: pct,
      });

      return {
        chapter: res.chapter || ch.title,
        chapterType: ch.type,
        startPage: ch.start_page,
        endPage: ch.end_page,
        items: res.items || [],
        droppedCount: res.droppedCount || 0,
      };
    }
  );

  const stage1Dropped = chapterNotesList.reduce((sum, c) => sum + c.droppedCount, 0);

  // Prepare full-book text with [[p.N]] markers if it fits within Gemini 4 Hydrogen context comfortably
  const fullBookChars = pages.reduce((sum, p) => sum + p.text.length + 14, 0);
  const fullBookText =
    fullBookChars <= 420_000 ? formatPagesWithMarkers(pages, 420_000) : undefined;

  // Helper to run Stage 2 (Prompt C) + deterministic verification
  const runSynthesis = async (
    coverageMisses?: Array<{ question: string; answer_from_book: string; page: number }>
  ) => {
    // When the notes are too long for one request, every chapter keeps its most important
    // notes instead of the later chapters being cut off (review of 1.0.1, finding 3).
    const condensed = condenseChapterNotesForSynthesis(
      chapterNotesList.map((cn) => ({
        chapter: cn.chapter,
        start_page: cn.startPage,
        end_page: cn.endPage,
        type: cn.chapterType,
        items: cn.items as unknown as Array<Record<string, unknown> & { importance?: number }>,
      })),
      170_000
    );
    const synthRes = await safeFetchJson<SynthesizeApiResponse>(
      '/api/digest/synthesize',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookTitle: document.title,
          bookType,
          audience: classifyRes.audience || '',
          purpose: classifyRes.purpose || '',
          targetWords,
          chapters,
          chapterNotes: condensed.notes,
          fullBookText,
          coverageMisses,
        }),
      },
      { timeoutMs: 120_000, retries: 1 }
    );

    const base = applyDeterministicVerification(synthRes.digest, pages, chapters);
    return { base, modelUsed: synthRes.modelUsed || 'gemini-4-hydrogen', synthesisInput: condensed.report };
  };

  // --- STAGE 3: page-grounded verification (Prompt D) ---------------------------------
  // Review of 1.0.1, findings 1 and 2: every body item is checked (no sampling), a fix
  // must restate the whole item and is re-checked, and only checked items are given to
  // the brief writer. The TL;DR, summary and key insights are then checked as well.
  const verifyFn: VerifyFn = async (units) => {
    const verdicts = new Map<string, VerifyVerdict>();
    const batches: VerifyUnit[][] = [];
    for (let i = 0; i < units.length; i += 8) batches.push(units.slice(i, i + 8));
    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      emit({
        stage: 3,
        label: `Stage 3 · Checking against the pages (${bIdx + 1}/${batches.length})`,
        detail: `Checking ${units.length} digest items, every field, against their cited pages…`,
        percent: 60 + Math.round(((bIdx + 1) / batches.length) * 18),
      });
      try {
        const res = await safeFetchJson<VerifyBatchApiResponse>(
          '/api/digest/verify',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: batches[bIdx] }),
          },
          { timeoutMs: 95_000, retries: 1 }
        );
        for (const r of res.results || []) {
          verdicts.set(r.id, { verdict: r.verdict, fixedFields: r.fixedFields ?? null });
        }
      } catch {
        // A failed batch leaves its items without a verdict: they stay visibly unverified.
      }
    }
    return verdicts;
  };

  const pageTextOf = (n: number) => pageMap.get(n)?.text;
  const unit = (id: string, section: VerifyUnit['section'], fields: Record<string, string>, itemPages: number[]): VerifyUnit => {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(fields)) if (typeof v === 'string' && v.trim()) clean[k] = v;
    return { id, section, fields: clean, pages: itemPages, pageContext: buildPageContext(pageTextOf, itemPages) };
  };

  const verifyBody = async (base: BodyDigest) => {
    const units: VerifyUnit[] = [
      unit('point', 'point', { text: base.point.text }, base.point.pages),
      ...base.core_ideas.map((c) => unit(c.id, 'core_ideas', { claim: c.claim, reasoning: c.reasoning }, c.pages)),
      ...base.details.map((d) => unit(d.id, 'details', { text: d.text, exact: d.exact ?? '' }, d.pages)),
      ...base.do.map((a) => unit(a.id, 'do', { action: a.action, when: a.when }, a.pages)),
      ...base.watch_out.map((w) => unit(w.id, 'watch_out', { text: w.text }, w.pages)),
    ];
    const checked = await verifyWithRecheck(units, verifyFn);
    const outcomes = checked.outcomes;
    let counts = checked.counts;

    const pointOutcome = outcomes.get('point');
    if (pointOutcome?.status === 'removed') counts = keepRejected(counts);
    // A point the verifier rejects is kept but marked: it frames the whole digest, and the
    // reader is told it could not be confirmed.
    const point: BodyDigest['point'] =
      pointOutcome && pointOutcome.status !== 'removed'
        ? { ...base.point, text: pointOutcome.fields.text ?? base.point.text, verificationStatus: pointOutcome.status }
        : { ...base.point, verificationStatus: 'unverified' };

    const core_ideas = applyOutcomes(
      base.core_ideas,
      (c) => c.id,
      (c, f) => ({ ...c, claim: f.claim ?? c.claim, reasoning: f.reasoning ?? c.reasoning }),
      outcomes
    );
    const briefTarget = Math.min(5, core_ideas.length);
    core_ideas.forEach((ci, idx) => {
      ci.depth = idx < briefTarget ? 'brief' : 'core';
    });

    return {
      body: {
        ...base,
        point,
        core_ideas,
        details: applyOutcomes(
          base.details,
          (d) => d.id,
          (d, f) => ({ ...d, text: f.text ?? d.text, exact: d.exact ? (f.exact ?? d.exact) : d.exact }),
          outcomes
        ),
        do: applyOutcomes(base.do, (a) => a.id, (a, f) => ({ ...a, action: f.action ?? a.action, when: f.when ?? a.when }), outcomes),
        watch_out: applyOutcomes(base.watch_out, (w) => w.id, (w, f) => ({ ...w, text: f.text ?? w.text }), outcomes),
      },
      counts,
    };
  };

  // The brief writer receives ONLY checked items (supported or fixed-and-rechecked), with
  // their status, plus chapter titles and page ranges. Unchecked items never reach it.
  const buildBriefInput = (body: BodyDigest) => {
    const input = {
      point: isChecked(body.point) ? { text: body.point.text, pages: body.point.pages, status: body.point.verificationStatus } : null,
      core_ideas: body.core_ideas.filter(isChecked).map((c) => ({ claim: c.claim, reasoning: c.reasoning, pages: c.pages, status: c.verificationStatus })),
      details: body.details.filter(isChecked).map((d) => ({ text: d.text, exact: d.exact, pages: d.pages, status: d.verificationStatus })),
      do: body.do.filter(isChecked).map((a) => ({ action: a.action, when: a.when, pages: a.pages, status: a.verificationStatus })),
      watch_out: body.watch_out.filter(isChecked).map((w) => ({ text: w.text, pages: w.pages, status: w.verificationStatus })),
      chapter_map: body.chapter_map.map((cm) => ({ chapter: cm.chapter, pages: cm.pages })),
    };
    return fitArraysToBudget(input, ['watch_out', 'do', 'details', 'core_ideas', 'chapter_map'], 60_000).value;
  };

  const buildBriefFromVerified = async (body: BodyDigest) => {
    emit({
      stage: 2,
      label: 'Stage 2 · Writing TL;DR, Summary & Key Insights',
      detail: 'Writing the brief from checked items only…',
      percent: 79,
    });

    const briefPackRes = await safeFetchJson<BriefPackApiResponse>(
      '/api/digest/brief-pack',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookTitle: document.title, digestJson: buildBriefInput(body), fullBookText }),
      },
      { timeoutMs: 110_000, retries: 1 }
    );

    const checkedPoint = isChecked(body.point) ? body.point : { text: '', pages: [] as number[] };
    const checkedIdeas = body.core_ideas.filter(isChecked);
    const validatedBrief = validateBriefPackDeterministic(briefPackRes, document.title, pages, checkedPoint, checkedIdeas);

    // Check every factual line of the brief against its cited pages.
    const tldr = validatedBrief.tldr;
    const summary = validatedBrief.summary;
    // Chapter descriptions and summaries are checked against up to 4 pages spread across
    // the chapter; limits the book states are checked against their pages. The reader's
    // "after reading" outcome and limits marked beyond the book are labelled as the
    // digest's interpretation instead (review of 1.0.2, finding 2).
    const chapterPages = (range: [number, number]) => {
      const inRange = pages.filter((p) => p.pageNumber >= range[0] && p.pageNumber <= range[1]).map((p) => p.pageNumber);
      if (inRange.length <= 4) return inRange;
      return [...new Set([0, 1, 2, 3].map((k) => inRange[Math.round((k * (inRange.length - 1)) / 3)]))];
    };
    const chapterMap = body.chapter_map.map((cm) => ({
      ...cm,
      chapter_summary: validatedBrief.chapterSummariesByTitle.get(cm.chapter.toLowerCase()) ?? cm.chapter_summary,
    }));
    const units: VerifyUnit[] = [
      ...tldr.lines.map((l, i) => unit(`tldr-${i}`, 'tldr', { text: l.text }, l.pages)),
      unit('start_with', 'start_with', { text: tldr.start_with.text }, tldr.start_with.pages),
      unit('purpose', 'purpose', { text: summary.purpose.text }, summary.purpose.pages),
      ...summary.approach.map((a, i) => unit(`approach-${i}`, 'approach', { part: a.part, text: a.text }, a.pages)),
      ...validatedBrief.key_insights.map((k) =>
        unit(k.id, 'key_insights', { insight: k.insight, why_it_matters: k.why_it_matters, apply_it: k.apply_it }, k.pages)
      ),
      ...summary.limits.flatMap((lm, i) =>
        lm.beyond_the_book ? [] : [unit(`limit-${i}`, 'limit', { text: lm.text }, lm.pages ?? [])]
      ),
      ...chapterMap.map((cm, i) =>
        unit(`chapter-${i}`, 'chapter_map', { line: cm.line, summary: cm.chapter_summary ?? '' }, chapterPages(cm.pages))
      ),
    ];
    const checked = await verifyWithRecheck(units, verifyFn);
    const outcomes = checked.outcomes;
    let counts = checked.counts;

    const lines = applyOutcomes(tldr.lines, (_l, i) => `tldr-${i}`, (l, f) => ({ ...l, text: f.text ?? l.text }), outcomes);
    const sw = outcomes.get('start_with');
    const topIdea = checkedIdeas[0];
    const start_with =
      sw && sw.status !== 'removed'
        ? { ...tldr.start_with, text: sw.fields.text ?? tldr.start_with.text, verificationStatus: sw.status }
        : topIdea
          ? { text: topIdea.claim, pages: topIdea.pages, ocrWarning: topIdea.ocrWarning, verificationStatus: topIdea.verificationStatus }
          : { ...tldr.start_with, verificationStatus: 'unverified' as const };
    if (sw?.status === 'removed' && !topIdea) counts = keepRejected(counts);
    const po = outcomes.get('purpose');
    const purpose =
      po && po.status !== 'removed'
        ? { ...summary.purpose, text: po.fields.text ?? summary.purpose.text, verificationStatus: po.status }
        : isChecked(body.point)
          ? { text: body.point.text, pages: body.point.pages, ocrWarning: body.point.ocrWarning, verificationStatus: body.point.verificationStatus }
          : { ...summary.purpose, verificationStatus: 'unverified' as const };
    if (po?.status === 'removed' && !isChecked(body.point)) counts = keepRejected(counts);
    const approach = applyOutcomes(
      summary.approach,
      (_a, i) => `approach-${i}`,
      (a, f) => ({ ...a, part: f.part ?? a.part, text: f.text ?? a.text }),
      outcomes
    );
    const key_insights = applyOutcomes(
      validatedBrief.key_insights,
      (k) => k.id,
      (k, f) => ({ ...k, insight: f.insight ?? k.insight, why_it_matters: f.why_it_matters ?? k.why_it_matters, apply_it: f.apply_it ?? k.apply_it }),
      outcomes
    ).map((k, idx) => ({ ...k, rank: idx + 1 }));

    const limits = summary.limits.flatMap((lm, i) => {
      if (lm.beyond_the_book) return [lm];
      const o = outcomes.get(`limit-${i}`);
      if (!o) return [{ ...lm, verificationStatus: 'unverified' as const }];
      if (o.status === 'removed') return [];
      return [{ ...lm, text: o.fields.text ?? lm.text, verificationStatus: o.status }];
    });
    const enrichedChapterMap = chapterMap.map((cm, i) => {
      const o = outcomes.get(`chapter-${i}`);
      if (!o) return { ...cm, verificationStatus: 'unverified' as const };
      // The chapter's title and pages are structure, not a claim: they stay. Its rejected
      // description and summary are removed and the reader is told so.
      if (o.status === 'removed') return { ...cm, line: '', chapter_summary: undefined, textRemoved: true };
      return {
        ...cm,
        line: o.fields.line ?? cm.line,
        chapter_summary: cm.chapter_summary ? (o.fields.summary ?? cm.chapter_summary) : undefined,
        verificationStatus: o.status,
      };
    });

    return {
      digest: {
        ...body,
        chapter_map: enrichedChapterMap,
        tldr: { lines, start_with },
        summary: { ...summary, purpose, approach, limits },
        key_insights,
        droppedCount: body.droppedCount + validatedBrief.droppedCount,
      },
      counts,
    };
  };

  // Stage 2 → verify body (+recheck fixes) → brief from checked items → verify brief.
  const synthesizeVerifyAndBrief = async (
    coverageMisses?: Array<{ question: string; answer_from_book: string; page: number }>
  ) => {
    emit({
      stage: 2,
      label: 'Stage 2 · Synthesizing whole-book Digest',
      detail: `Ranking core ideas across ${chapters.length} chapters (target ~${targetWords.toLocaleString()} words)…`,
      percent: 56,
    });
    const synth = await runSynthesis(coverageMisses);
    const bodyCheck = await verifyBody(synth.base);
    const brief = await buildBriefFromVerified(bodyCheck.body);
    const counts = addCounts(bodyCheck.counts, brief.counts);
    const summary: DigestVerificationSummary = {
      method: 'model',
      deterministicDropped: stage1Dropped + brief.digest.droppedCount,
      ...counts,
    };
    return { verified: brief.digest, modelUsed: synth.modelUsed, summary, synthesisInput: synth.synthesisInput };
  };

  let { verified, modelUsed, summary: verificationSummary, synthesisInput } = await synthesizeVerifyAndBrief();

  // --- STAGE 4: Coverage test (Prompt E) + 1 automatic refinement loop if < 85% ---
  const runCoverageCheck = async (current: typeof verified) => {
    // Test up to COVERAGE_SAMPLE evenly-spaced chapters (all of them in shorter books).
    // The result records how many chapters were sampled so the score is never read as
    // whole-book coverage when it is not (review P0 item 3).
    const COVERAGE_SAMPLE = 8;
    const sampleChapters: DigestChapterDef[] = [];
    if (chapters.length <= COVERAGE_SAMPLE) {
      sampleChapters.push(...chapters);
    } else {
      const seen = new Set<number>();
      for (let i = 0; i < COVERAGE_SAMPLE; i++) {
        const idx = Math.round((i * (chapters.length - 1)) / (COVERAGE_SAMPLE - 1));
        if (!seen.has(idx)) {
          seen.add(idx);
          sampleChapters.push(chapters[idx]);
        }
      }
    }

    const digestForCheck = {
      tldr: current.tldr,
      summary: current.summary,
      key_insights: current.key_insights.map((k) => ({
        insight: k.insight,
        why_it_matters: k.why_it_matters,
        apply_it: k.apply_it,
        pages: k.pages,
      })),
      point: current.point,
      core_ideas: current.core_ideas.map((c) => ({
        claim: c.claim,
        reasoning: c.reasoning,
        pages: c.pages,
      })),
      details: current.details.map((d) => ({ text: d.text, exact: d.exact, pages: d.pages })),
      do: current.do.map((a) => ({ action: a.action, when: a.when, pages: a.pages })),
      watch_out: current.watch_out.map((w) => ({ text: w.text, pages: w.pages })),
      chapter_map: current.chapter_map,
    };

    const allQuestions: DigestCoverageQuestion[] = [];
    const results = await runWithConcurrency(sampleChapters, 3, async (ch) => {
      const chPages = getPageRange(pages, ch.start_page, ch.end_page);
      const chapterText = formatPagesWithMarkers(chPages, 48000);
      const res = await safeFetchJson<CoverageApiResponse>(
        '/api/digest/coverage',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookTitle: document.title,
            chapterTitle: ch.title,
            chapterText,
            digestJson: digestForCheck,
          }),
        },
        { timeoutMs: 95_000, retries: 1 }
      );
      return res.questions || [];
    });

    for (const qs of results) {
      allQuestions.push(...qs);
    }

    const answered = allQuestions.filter((q) => q.digest_answers_it).length;
    const total = allQuestions.length;
    // Zero questions means nothing was tested: 'not assessed', never 100%.
    const assessed = total > 0;
    const scorePct = assessed ? Math.round((answered / total) * 100) : 0;
    const misses = allQuestions.filter((q) => !q.digest_answers_it);
    return {
      questions: allQuestions,
      answered,
      total,
      scorePct,
      assessed,
      misses,
      chaptersSampled: sampleChapters.length,
      chaptersTotal: chapters.length,
    };
  };

  emit({
    stage: 4,
    label: 'Stage 4 · Testing chapter coverage (Prompt E)',
    detail: 'Generating chapter comprehension questions and checking how many the Digest answers…',
    percent: 82,
  });

  let coverage = await runCoverageCheck(verified);
  let refinedOnce = false;

  // Feed misses back to Stage 2 once if coverage < 85% (Spec §5 Stage 4)
  if (coverage.assessed && coverage.scorePct < 85 && coverage.misses.length > 0) {
    refinedOnce = true;
    emit({
      stage: 4,
      label: `Stage 4 · Closing ${coverage.misses.length} coverage gaps (${coverage.scorePct}% → target 85%+)`,
      detail: 'Feeding missed chapter facts back to Stage 2 synthesis once and re-checking…',
      percent: 88,
    });

    const refined = await synthesizeVerifyAndBrief(
      coverage.misses.slice(0, 12).map((m) => ({
        question: m.question,
        answer_from_book: m.answer_from_book,
        page: m.page,
      }))
    );
    modelUsed = refined.modelUsed;
    verified = refined.verified;
    verificationSummary = refined.summary;
    synthesisInput = refined.synthesisInput;
    coverage = await runCoverageCheck(verified);
  }

  // --- ACROSS BOOKS: Link shared ideas to other digested books without merging digests ---
  const otherDigested = otherDocuments.filter(
    (d) => d.id !== document.id && d.digest && d.digest.core_ideas.length > 0
  );

  if (otherDigested.length > 0 && verified.core_ideas.length > 0) {
    emit({
      stage: 5,
      label: 'Linking shared concepts across your library',
      detail: `Comparing against ${otherDigested.length} other digested ${otherDigested.length === 1 ? 'book' : 'books'}…`,
      percent: 95,
    });
    try {
      const crossRes = await safeFetchJson<CrossLinksApiResponse>(
        '/api/digest/cross-links',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentBookTitle: document.title,
            coreIdeas: verified.core_ideas.map((c) => ({
              id: c.id,
              claim: c.claim,
              pages: c.pages,
            })),
            otherBooks: otherDigested.slice(0, 8).map((ob) => ({
              bookId: ob.id,
              bookTitle: ob.title,
              coreIdeas: ob.digest!.core_ideas.slice(0, 10).map((ci) => ({
                claim: ci.claim,
                page: ci.pages[0] ?? 1,
              })),
            })),
          }),
        },
        { timeoutMs: 45_000, retries: 0 }
      );

      const linksByIdea = new Map<string, DigestCrossBookLink[]>();
      for (const link of crossRes.links || []) {
        const arr = linksByIdea.get(link.coreIdeaId) ?? [];
        arr.push({
          bookId: link.bookId,
          bookTitle: link.bookTitle,
          page: link.page,
          difference: link.difference,
        });
        linksByIdea.set(link.coreIdeaId, arr);
      }

      verified = {
        ...verified,
        core_ideas: verified.core_ideas.map((ci) => ({
          ...ci,
          alsoIn: linksByIdea.get(ci.id) ?? [],
        })),
      };
    } catch {
      // Cross-book links are a bonus enrichment; never fail the digest build if skipped
    }
  }

  emit({
    stage: 5,
    label: 'Book Digest complete',
    detail: coverage.assessed
      ? `Verified and saved (${coverage.scorePct}% on ${coverage.chaptersSampled} of ${coverage.chaptersTotal} chapters tested).`
      : 'Saved. Coverage could not be assessed (no test questions came back).',
    percent: 100,
  });

  const actualWords = countDigestWords(verified);

  return {
    version: 2,
    builtAt: Date.now(),
    modelUsed,
    statusLabel: 'fast_overview',
    book_type: bookType,
    audience: classifyRes.audience || 'Technical practitioners and learners',
    purpose: classifyRes.purpose || verified.point.text,
    totalPages: pages[pages.length - 1]?.pageNumber ?? pages.length,
    totalBookWords,
    targetWords,
    actualWords,
    ocrPoorPages,
    chapters,
    tldr: verified.tldr,
    summary: verified.summary,
    key_insights: verified.key_insights,
    point: verified.point,
    core_ideas: verified.core_ideas,
    details: verified.details,
    do: verified.do,
    watch_out: verified.watch_out,
    chapter_map: verified.chapter_map,
    beyond_the_book: verified.beyond_the_book,
    verification: verificationSummary,
    synthesisInput,
    coverage: {
      scorePct: coverage.scorePct,
      answered: coverage.answered,
      total: coverage.total,
      refinedOnce,
      questions: coverage.questions,
      assessed: coverage.assessed,
      chaptersSampled: coverage.chaptersSampled,
      chaptersTotal: coverage.chaptersTotal,
    },
  };
}
