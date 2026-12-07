// P0 items 2, 3, 5 and 6 end to end, with the AI server replaced by a fake:
// - long chapters are read in parts, each told only its own pages;
// - the body is verified BEFORE the TL;DR/summary/insights are written, and removed claims
//   never reach the brief; key insights are verified afterwards;
// - zero coverage questions = "not assessed", never 100%;
// - the offline build never claims a model check.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StudyDocument } from '../src/types.ts';
import { pageText } from './helpers/makePdf.ts';

(globalThis as any).window ??= globalThis;

function makeDocument(pageCount: number, bigPages: number[] = []): StudyDocument {
  const sections = Array.from({ length: pageCount }, (_, i) => {
    const n = i + 1;
    const base = `${pageText(n)}\nOperators should review access logs weekly and record every change to firewall rules on page ${n}.`;
    return {
      id: `s${n}`,
      index: n,
      title: `Page ${n}`,
      refLabel: `Page ${n}`,
      content: bigPages.includes(n) ? `${base}\n${'detail sentence about segmentation. '.repeat(2600)}` : base,
      pageNumber: n,
    };
  });
  return { id: 'doc-test', title: 'Test Handbook', sections } as unknown as StudyDocument;
}

test('AI digest: chunked notes, verify-before-brief, honest coverage', async () => {
  const calls: Array<{ path: string; body: any }> = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const path = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ path, body });
    const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    switch (path) {
      case '/api/digest/classify':
        return json({ book_type: 'practitioner', audience: 'SOC analysts', purpose: 'p', chapters: [{ title: 'Only chapter', start_page: 1, end_page: 4 }] });
      case '/api/digest/chapter-notes':
        return json({ chapter: 'Only chapter', items: [], droppedCount: 0 });
      case '/api/digest/synthesize':
        return json({
          modelUsed: 'fake-model',
          digest: {
            point: { text: 'Logs and firewall changes must be reviewed on a schedule.', pages: [1] },
            core_ideas: [
              { claim: 'Review access logs every week', reasoning: 'Weekly review catches misuse early.', pages: [1] },
              { claim: 'FABRICATED claim about quantum firewalls', reasoning: 'Not in the book at all.', pages: [2] },
            ],
            details: [],
            do: [],
            watch_out: [],
            chapter_map: [{ chapter: 'Only chapter', pages: [1, 4], line: 'Logging and change control.' }],
            beyond_the_book: [],
          },
        });
      case '/api/digest/verify':
        return json({
          results: body.items.map((it: any) => ({
            id: it.id,
            verdict: /FABRICATED|invented insight/.test(JSON.stringify(it.fields)) ? 'not_supported' : 'supported',
            fixedFields: null,
          })),
        });
      case '/api/digest/brief-pack':
        return json({
          tldr: { lines: [{ text: 'Review access logs weekly.', pages: [1] }], start_with: { text: 'Start with chapter one.', pages: [1] } },
          summary: { purpose: { text: 'A logging handbook.', pages: [1] }, approach: [], after_reading: 'You can run a log review.', limits: [] },
          key_insights: [
            { insight: 'Weekly log review is the cheapest control', why_it_matters: 'It finds misuse early', apply_it: 'Book a weekly slot', pages: [1], rank: 1 },
            { insight: 'An invented insight with no basis', why_it_matters: 'none', apply_it: 'none', pages: [3], rank: 2 },
          ],
        });
      case '/api/digest/coverage':
        return json({ questions: [] });
      default:
        throw new Error(`unexpected ${path}`);
    }
  }) as unknown as typeof fetch;

  try {
    const { buildBookDigestPipeline } = await import('../src/lib/digestRunner.ts');
    const digest = await buildBookDigestPipeline({ document: makeDocument(4, [2, 3]), otherDocuments: [] });

    // Long chapter read in parts; each part lists only its own pages.
    const notes = calls.filter((c) => c.path === '/api/digest/chapter-notes');
    assert.ok(notes.length >= 2, `chapter read in ${notes.length} parts`);
    for (const n of notes) {
      const inText = [...new Set([...String(n.body.chapterText).matchAll(/\[\[p\.(\d+)\]\]/g)].map((m) => Number(m[1])))];
      assert.deepEqual(n.body.validPages, inText, 'validPages match the text sent');
    }
    assert.deepEqual([...new Set(notes.flatMap((n) => n.body.validPages))].sort(), [1, 2, 3, 4], 'every page read');

    // Order: body verify → brief-pack → insights verify.
    const order = calls.map((c) => c.path);
    const firstVerify = order.indexOf('/api/digest/verify');
    const brief = order.indexOf('/api/digest/brief-pack');
    const lastVerify = order.lastIndexOf('/api/digest/verify');
    assert.ok(firstVerify >= 0 && firstVerify < brief, 'body verified before the brief is written');
    assert.ok(lastVerify > brief, 'the brief is verified after it is written');

    const briefInput = calls[brief].body.digestJson;
    assert.ok(
      !JSON.stringify(briefInput).includes('FABRICATED'),
      'a claim the verifier removed is not given to the brief writer'
    );
    assert.ok(!digest.core_ideas.some((c) => c.claim.includes('FABRICATED')));
    assert.ok(!digest.key_insights.some((k) => k.insight.includes('invented')), 'unsupported insight removed');
    assert.ok(digest.key_insights.every((k) => k.verificationStatus === 'supported'));

    assert.equal(digest.verification.method, 'model');
    assert.equal(digest.verification.removedCount, 2);

    // Zero questions → not assessed; no refinement loop on a non-score.
    assert.equal(digest.coverage.assessed, false);
    assert.equal(digest.coverage.total, 0);
    assert.notEqual(digest.coverage.scorePct, 100);
    assert.equal(digest.coverage.refinedOnce, false);
    assert.equal(order.filter((p) => p === '/api/digest/synthesize').length, 1);
    assert.equal(digest.coverage.chaptersSampled, digest.coverage.chaptersTotal);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('offline digest is labelled as not model-checked', async () => {
  const { buildOfflineBookDigest } = await import('../src/lib/offlineDigest.ts');
  const digest = await buildOfflineBookDigest({ document: makeDocument(14), otherDocuments: [] });
  assert.equal(digest.verification.method, 'deterministic');
  assert.equal(digest.verification.modelChecked, 0);
  assert.equal(digest.verification.supportedCount, 0);
  const all = [...digest.core_ideas, ...digest.details, ...digest.do, ...digest.watch_out, ...digest.key_insights];
  assert.ok(all.length > 0, 'offline build produced items');
  assert.ok(all.every((i) => i.verificationStatus !== 'supported'), 'no offline item claims to be verified');
  assert.equal(digest.verification.unverifiedCount, all.length);
  assert.ok(digest.coverage.chaptersSampled! <= Math.min(6, digest.coverage.chaptersTotal!));
  if (digest.coverage.total === 0) {
    assert.equal(digest.coverage.assessed, false);
  } else if (digest.coverage.refinedOnce) {
    assert.ok(digest.coverage.scorePct < 85, 'score reported from before the missed facts were pasted in');
  }
});

test('offline coverage records the chapters it actually sampled', async () => {
  const { buildOfflineBookDigest } = await import('../src/lib/offlineDigest.ts');
  const digest = await buildOfflineBookDigest({ document: makeDocument(200), otherDocuments: [] });
  assert.ok(digest.coverage.chaptersTotal! > 6, `book has ${digest.coverage.chaptersTotal} chapters`);
  assert.equal(digest.coverage.chaptersSampled, 6);
});
