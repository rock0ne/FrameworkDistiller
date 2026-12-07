import type {
  BookDigest,
  DigestBookType,
  DigestChapterDef,
  DigestCoverageQuestion,
  DigestCrossBookLink,
  DigestKeyInsight,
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
} from './digestPipeline';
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

interface VerifyBatchItemInput {
  id: string;
  section: 'core_ideas' | 'details' | 'do' | 'watch_out' | 'key_insights';
  itemText: string;
  exact?: string | null;
  pages: number[];
  pageContext: string;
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
    limits: Array<{ text: string; beyond_the_book: boolean }>;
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
    fix: string | null;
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

function buildPageLookupText(pageMap: Map<number, PreparedPage>, citedPages: number[]): string {
  const parts: string[] = [];
  for (const pNum of citedPages.slice(0, 4)) {
    const page = pageMap.get(pNum);
    if (page) {
      parts.push(`[[p.${page.pageNumber}]]\n${page.text.slice(0, 4500)}`);
    }
  }
  return parts.join('\n\n');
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
          chapterNotes: chapterNotesList.map((cn) => ({
            chapter: cn.chapter,
            start_page: cn.startPage,
            end_page: cn.endPage,
            type: cn.chapterType,
            items: cn.items,
          })),
          fullBookText,
          coverageMisses,
        }),
      },
      { timeoutMs: 120_000, retries: 1 }
    );

    const base = applyDeterministicVerification(synthRes.digest, pages, chapters);
    return { base, modelUsed: synthRes.modelUsed || 'gemini-4-hydrogen' };
  };

  // TL;DR, Summary and Key Insights are written only AFTER the body has been checked
  // against the pages, so a claim the verifier removed cannot survive in the brief
  // (review P0 item 5: "summaries generated before verification").
  const buildBriefFromVerified = async (verified: BodyDigest) => {
    emit({
      stage: 2,
      label: 'Stage 2 · Writing TL;DR, Summary & Key Insights',
      detail: 'Synthesizing 30-second brief, 5-minute structured summary, and 7–12 non-obvious insights…',
      percent: 62,
    });

    const briefPackRes = await safeFetchJson<BriefPackApiResponse>(
      '/api/digest/brief-pack',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookTitle: document.title,
          digestJson: {
            point: verified.point,
            core_ideas: verified.core_ideas.map((c) => ({
              claim: c.claim,
              reasoning: c.reasoning,
              pages: c.pages,
            })),
            details: verified.details.map((d) => ({
              text: d.text,
              exact: d.exact,
              pages: d.pages,
            })),
            do: verified.do.map((a) => ({ action: a.action, when: a.when, pages: a.pages })),
            watch_out: verified.watch_out.map((w) => ({ text: w.text, pages: w.pages })),
            chapter_map: verified.chapter_map,
          },
          fullBookText,
        }),
      },
      { timeoutMs: 110_000, retries: 1 }
    );

    const validatedBrief = validateBriefPackDeterministic(
      briefPackRes,
      document.title,
      pages,
      verified.point,
      verified.core_ideas
    );

    // Attach optional 3-5 sentence per-chapter summary onto chapter_map entries
    const enrichedChapterMap = verified.chapter_map.map((cm) => ({
      ...cm,
      chapter_summary:
        validatedBrief.chapterSummariesByTitle.get(cm.chapter.toLowerCase()) ?? cm.chapter_summary,
    }));

    return {
      ...verified,
      chapter_map: enrichedChapterMap,
      tldr: validatedBrief.tldr,
      summary: validatedBrief.summary,
      key_insights: validatedBrief.key_insights,
      droppedCount: verified.droppedCount + validatedBrief.droppedCount,
    };
  };

  // --- STAGE 3: Model Verification against source pages (Prompt D) ---
  // scope 'body' checks core ideas, details, actions and watch-outs; scope 'insights'
  // checks the key insights written afterwards from the verified body.
  const runModelVerification = async <T extends BodyDigest & { key_insights?: DigestKeyInsight[] }>(
    current: T,
    scope: 'body' | 'insights'
  ) => {
    const toInput = (
      id: string,
      section: VerifyBatchItemInput['section'],
      itemText: string,
      itemPages: number[],
      exact?: string | null
    ): VerifyBatchItemInput => ({
      id,
      section,
      itemText,
      exact,
      pages: itemPages,
      pageContext: buildPageLookupText(pageMap, itemPages),
    });

    const itemsToVerify: VerifyBatchItemInput[] = [];
    if (scope === 'body') {
      // ALL Core-depth items across core_ideas, details, do, watch_out …
      for (const ci of current.core_ideas) {
        itemsToVerify.push(toInput(ci.id, 'core_ideas', `${ci.claim} ${ci.reasoning}`, ci.pages));
      }
      for (const dt of current.details.filter((d) => d.depth === 'core')) {
        itemsToVerify.push(toInput(dt.id, 'details', dt.text, dt.pages, dt.exact));
      }
      for (const ac of current.do.filter((a) => a.depth === 'core')) {
        itemsToVerify.push(toInput(ac.id, 'do', `${ac.action} (When: ${ac.when})`, ac.pages));
      }
      for (const wo of current.watch_out.filter((w) => w.depth === 'core')) {
        itemsToVerify.push(toInput(wo.id, 'watch_out', wo.text, wo.pages));
      }
      // … plus a sample of Full-depth items (up to 6). The rest stay marked unverified.
      for (const dt of current.details.filter((d) => d.depth === 'full').slice(0, 3)) {
        itemsToVerify.push(toInput(dt.id, 'details', dt.text, dt.pages, dt.exact));
      }
      for (const ac of current.do.filter((a) => a.depth === 'full').slice(0, 2)) {
        itemsToVerify.push(toInput(ac.id, 'do', `${ac.action} (When: ${ac.when})`, ac.pages));
      }
      for (const wo of current.watch_out.filter((w) => w.depth === 'full').slice(0, 1)) {
        itemsToVerify.push(toInput(wo.id, 'watch_out', wo.text, wo.pages));
      }
    } else {
      for (const ki of current.key_insights ?? []) {
        itemsToVerify.push(
          toInput(ki.id, 'key_insights', `${ki.insight} ${ki.why_it_matters} ${ki.apply_it}`, ki.pages)
        );
      }
    }

    // Items with no cited page have no page text to check against; they stay unverified.
    const queue = itemsToVerify.filter((it) => it.pageContext.length > 0);

    // Send in batches of 8 items so each HTTP call is fast and gateway-safe
    const batches: VerifyBatchItemInput[][] = [];
    for (let i = 0; i < queue.length; i += 8) {
      batches.push(queue.slice(i, i + 8));
    }

    const verdicts = new Map<
      string,
      { verdict: 'supported' | 'partly' | 'not_supported'; fix: string | null }
    >();

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      emit({
        stage: 3,
        label:
          scope === 'body'
            ? `Stage 3 · Verifying claims against pages (${bIdx + 1}/${Math.max(1, batches.length)})`
            : `Stage 3 · Verifying key insights (${bIdx + 1}/${Math.max(1, batches.length)})`,
        detail: `Checking ${queue.length} digest items against their cited pages…`,
        percent:
          scope === 'body'
            ? 60 + Math.round(((bIdx + 1) / Math.max(1, batches.length)) * 10)
            : 76 + Math.round(((bIdx + 1) / Math.max(1, batches.length)) * 4),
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
          verdicts.set(r.id, { verdict: r.verdict, fix: r.fix ?? null });
        }
      } catch {
        // Keep items unverified rather than aborting entire digest if one verify batch blips
      }
    }

    let supportedCount = 0;
    let fixedCount = 0;
    let removedCount = 0;
    let unverifiedCount = 0;

    const processList = <I extends { id: string; verificationStatus?: 'supported' | 'fixed' | 'unverified' }>(
      list: I[],
      applyFix: (item: I, fix: string) => I
    ): I[] => {
      const next: I[] = [];
      for (const item of list) {
        const v = verdicts.get(item.id);
        if (!v) {
          // Not checked by the model (no verdict, no page, or outside the sample).
          unverifiedCount += 1;
          next.push({ ...item, verificationStatus: 'unverified' });
          continue;
        }
        if (v.verdict === 'supported') {
          supportedCount += 1;
          next.push({ ...item, verificationStatus: 'supported' });
        } else if (v.fix && v.fix.trim().length >= 12 && (v.verdict === 'partly' || v.verdict === 'not_supported')) {
          fixedCount += 1;
          next.push({ ...applyFix(item, v.fix.trim()), verificationStatus: 'fixed' });
        } else if (v.verdict === 'not_supported') {
          removedCount += 1;
        } else {
          unverifiedCount += 1;
          next.push({ ...item, verificationStatus: 'unverified' });
        }
      }
      return next;
    };

    let updated: T = current;
    if (scope === 'body') {
      const nextCoreIdeas = processList(current.core_ideas, (ci, fix) => ({ ...ci, reasoning: fix }));
      // Re-ensure first 5 core ideas have depth 'brief' after any removals
      const briefTarget = Math.min(5, nextCoreIdeas.length);
      nextCoreIdeas.forEach((ci, idx) => {
        ci.depth = idx < briefTarget ? 'brief' : 'core';
      });
      updated = {
        ...current,
        core_ideas: nextCoreIdeas,
        details: processList(current.details, (dt, fix) => ({ ...dt, text: fix })),
        do: processList(current.do, (ac, fix) => ({ ...ac, action: fix })),
        watch_out: processList(current.watch_out, (wo, fix) => ({ ...wo, text: fix })),
      };
    } else if (current.key_insights) {
      updated = {
        ...current,
        key_insights: processList(current.key_insights, (ki, fix) => ({ ...ki, insight: fix })).map(
          (ki, idx) => ({ ...ki, rank: idx + 1 })
        ),
      };
    }

    return {
      updated,
      counts: { modelChecked: verdicts.size, supportedCount, fixedCount, removedCount, unverifiedCount },
    };
  };

  const combineVerification = (
    body: { modelChecked: number; supportedCount: number; fixedCount: number; removedCount: number; unverifiedCount: number },
    insights: { modelChecked: number; supportedCount: number; fixedCount: number; removedCount: number; unverifiedCount: number },
    deterministicDropped: number
  ): DigestVerificationSummary => ({
    method: 'model',
    deterministicDropped,
    modelChecked: body.modelChecked + insights.modelChecked,
    supportedCount: body.supportedCount + insights.supportedCount,
    fixedCount: body.fixedCount + insights.fixedCount,
    removedCount: body.removedCount + insights.removedCount,
    unverifiedCount: body.unverifiedCount + insights.unverifiedCount,
  });

  // Stage 2 → verify body → write brief from verified body → verify key insights.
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
    const bodyCheck = await runModelVerification(synth.base, 'body');
    const withBrief = await buildBriefFromVerified(bodyCheck.updated);
    const insightCheck = await runModelVerification(withBrief, 'insights');
    return {
      verified: insightCheck.updated,
      modelUsed: synth.modelUsed,
      summary: combineVerification(bodyCheck.counts, insightCheck.counts, stage1Dropped + withBrief.droppedCount),
    };
  };

  let { verified, modelUsed, summary: verificationSummary } = await synthesizeVerifyAndBrief();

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
