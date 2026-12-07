// P0 items 2 and 4: no silent chapter truncation, every page inside a chapter, honest
// citations (no invented page 1), and no empty-quote bypass.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyDeterministicVerification,
  chunkPagesWithMarkers,
  fuzzyQuoteMatchesPages,
  normalizeAndSplitChapters,
  validateBriefPackDeterministic,
} from '../src/lib/digestPipeline.ts';
import type { PreparedPage } from '../src/lib/digestPipeline.ts';

function page(n: number, text: string): PreparedPage {
  return {
    pageNumber: n,
    refLabel: `Page ${n}`,
    title: `Page ${n}`,
    text,
    wordCount: text.split(/\s+/).length,
    ocrPoor: false,
  } as PreparedPage;
}

test('empty and blank quotes no longer pass verification', () => {
  const pages = ['Enable multi-factor authentication for every administrator account.'];
  assert.equal(fuzzyQuoteMatchesPages('', pages), false);
  assert.equal(fuzzyQuoteMatchesPages('   ', pages), false);
  assert.equal(fuzzyQuoteMatchesPages('!!!', pages), false);
  assert.equal(fuzzyQuoteMatchesPages('enable multi-factor authentication for every administrator', pages), true);
  assert.equal(fuzzyQuoteMatchesPages('rotate the backup encryption keys quarterly', pages), false);
});

test('short quotes must appear as whole words, not fuzzily', () => {
  const pages = ['Use TLS 1.3 for all external services.'];
  assert.equal(fuzzyQuoteMatchesPages('TLS 1.3', pages), true);
  assert.equal(fuzzyQuoteMatchesPages('SSH 2', pages), false);
  assert.equal(fuzzyQuoteMatchesPages('LS 1', pages), false, 'no partial-word match');
});

test('chunkPagesWithMarkers keeps all text and tells each chunk only its own pages', () => {
  const pages = Array.from({ length: 40 }, (_, i) => page(i + 1, `p${i + 1} `.repeat(800).trim()));
  // one oversized page that must be split across chunks
  pages.push(page(41, 'huge '.repeat(30_000).trim()));
  const chunks = chunkPagesWithMarkers(pages, 75_000);

  assert.ok(chunks.length > 1, 'long chapter is split, not truncated');
  for (const c of chunks) {
    assert.ok(c.text.length <= 75_000, 'each chunk within the limit');
    const markers = [...c.text.matchAll(/\[\[p\.(\d+)\]\]/g)].map((m) => Number(m[1]));
    assert.deepEqual([...new Set(markers)], c.pages, 'validPages = exactly the pages in the chunk');
  }
  const allText = chunks.map((c) => c.text.replace(/\[\[p\.\d+\]\]\n/g, '')).join('');
  const original = pages.map((p) => p.text).join('');
  assert.equal(allText.replace(/\s+/g, '').length, original.replace(/\s+/g, '').length, 'no characters lost');
  const pagesSeen = new Set(chunks.flatMap((c) => c.pages));
  assert.equal(pagesSeen.size, 41, 'every page appears in some chunk');
});

test('pages between or after the model’s chapters get their own chapter', () => {
  const pages = Array.from({ length: 60 }, (_, i) => page(i + 1, `text for page ${i + 1}`));
  const chapters = normalizeAndSplitChapters(
    [
      { title: 'Intro', start_page: 1, end_page: 10 },
      { title: 'Middle', start_page: 21, end_page: 30 },
    ],
    pages,
    'practitioner'
  );
  for (const p of pages) {
    assert.ok(
      chapters.some((c) => p.pageNumber >= c.start_page && p.pageNumber <= c.end_page),
      `page ${p.pageNumber} is inside a chapter`
    );
  }
  assert.ok(chapters.some((c) => c.start_page === 11 && c.end_page === 20), 'gap 11–20 covered');
  assert.ok(chapters.some((c) => c.end_page === 60), 'tail 31–60 covered');
  assert.ok(chapters.every((c) => c.end_page - c.start_page + 1 <= 25), 'still split at 25 pages');
});

const emptyRaw = {
  core_ideas: [],
  details: [],
  do: [],
  watch_out: [],
  chapter_map: [],
  beyond_the_book: [],
};

test('a point with no valid page is left unsourced, not given page 1', () => {
  const pages = [page(3, 'alpha'), page(4, 'beta')];
  const out = applyDeterministicVerification(
    { ...emptyRaw, point: { text: 'The book argues for layered defence.', pages: [999] } },
    pages,
    []
  );
  assert.deepEqual(out.point.pages, []);
});

test('brief-pack lines keep only real pages; borrowed text borrows its own pages', () => {
  const pages = [page(10, 'x'), page(11, 'y'), page(12, 'z')];
  const point = { text: 'Defence in depth beats single controls.', pages: [11] };
  const ideas = [
    { id: 'c1', claim: 'Segment networks by trust level.', reasoning: 'r', pages: [12], depth: 'brief' as const },
  ];
  const brief = validateBriefPackDeterministic(
    {
      tldr: { lines: [], start_with: { text: 'Start with the asset inventory chapter.', pages: [77] } },
      summary: { purpose: { text: 'A field guide to SOC operations.', pages: [] }, approach: [] },
      key_insights: [],
    },
    'Test Book',
    pages,
    point,
    ideas
  );
  assert.deepEqual(brief.tldr.start_with.pages, [], 'model text with an invalid page stays unsourced');
  assert.deepEqual(brief.summary.purpose.pages, [], 'model purpose with no page is not given page 10');

  const borrowed = validateBriefPackDeterministic({ tldr: { lines: [] }, summary: {} }, 'Test Book', pages, point, ideas);
  assert.equal(borrowed.tldr.start_with.text, ideas[0].claim);
  assert.deepEqual(borrowed.tldr.start_with.pages, [12], 'fallback text keeps its own source page');
  assert.equal(borrowed.summary.purpose.text, point.text);
  assert.deepEqual(borrowed.summary.purpose.pages, [11]);
});
