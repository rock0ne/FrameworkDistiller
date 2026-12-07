// Review of 1.0.1, findings 1-4:
// 1. a correction must replace every field and is re-checked before it is shown as "fixed";
// 2. only checked items reach the brief, and the TL;DR / summary lines are checked too;
// 3. a long book keeps every chapter in the synthesis input;
// 4. a quote with a changed number or negation does not match.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyWithRecheck } from '../src/lib/digestVerify.ts';
import type { VerifyUnit, VerifyVerdict } from '../src/lib/digestVerify.ts';
import { condenseChapterNotesForSynthesis, fuzzyQuoteMatchesPages } from '../src/lib/digestPipeline.ts';
import { makeDocument, withFakeServer } from './helpers/fakeDigestServer.ts';

const unitOf = (id: string, fields: Record<string, string>): VerifyUnit => ({
  id,
  section: 'core_ideas',
  fields,
  pages: [1],
  pageContext: '[[p.1]]\nKeep logs for 365 days.',
});

test('a complete correction is re-checked and replaces every field', async () => {
  const seen: VerifyUnit[][] = [];
  const verify = async (units: VerifyUnit[]) => {
    seen.push(units);
    const m = new Map<string, VerifyVerdict>();
    for (const u of units) {
      if (JSON.stringify(u.fields).includes('30')) {
        m.set(u.id, { verdict: 'partly', fixedFields: { claim: 'Keep logs for 365 days', reasoning: 'A year of logs covers slow attacks.' } });
      } else m.set(u.id, { verdict: 'supported' });
    }
    return m;
  };
  const { outcomes, counts } = await verifyWithRecheck(
    [unitOf('a', { claim: 'Keep logs for 30 days', reasoning: 'Thirty days (30) is enough.' })],
    verify
  );
  const o = outcomes.get('a')!;
  assert.equal(o.status, 'fixed');
  assert.deepEqual((o as { fields: Record<string, string> }).fields, { claim: 'Keep logs for 365 days', reasoning: 'A year of logs covers slow attacks.' });
  assert.equal(seen.length, 2, 'the correction was sent back for a second check');
  assert.equal(seen[1][0].fields.claim, 'Keep logs for 365 days');
  assert.equal(counts.fixedCount, 1);
});

test('incomplete, rejected or unanswered corrections are never shown as fixed', async () => {
  const verify = async (units: VerifyUnit[]) => {
    const m = new Map<string, VerifyVerdict>();
    for (const u of units) {
      const t = JSON.stringify(u.fields);
      if (u.id === 'partial-not') m.set(u.id, { verdict: 'not_supported', fixedFields: { claim: 'Only the claim was fixed' } });
      if (u.id === 'partial-partly') m.set(u.id, { verdict: 'partly', fixedFields: { reasoning: 'Only the reasoning' } });
      if (u.id === 'rejected') m.set(u.id, t.includes('second try') ? { verdict: 'not_supported' } : { verdict: 'partly', fixedFields: { claim: 'second try', reasoning: 'second try reason' } });
      if (u.id === 'no-recheck' && !t.includes('fixed once')) m.set(u.id, { verdict: 'partly', fixedFields: { claim: 'fixed once', reasoning: 'fixed once reason' } });
      // 'silent' gets no verdict at all
    }
    return m;
  };
  const f = { claim: 'Claim text here', reasoning: 'Reasoning text here' };
  const { outcomes } = await verifyWithRecheck(
    ['partial-not', 'partial-partly', 'rejected', 'no-recheck', 'silent'].map((id) => unitOf(id, f)),
    verify
  );
  assert.equal(outcomes.get('partial-not')!.status, 'removed');
  assert.equal(outcomes.get('partial-partly')!.status, 'unverified');
  assert.equal(outcomes.get('rejected')!.status, 'removed');
  assert.equal(outcomes.get('no-recheck')!.status, 'unverified');
  assert.equal(outcomes.get('silent')!.status, 'unverified');
});

// Replaces every "30" with "14" in every field: the shape of a correct whole-item fix.
const fixThirty = (body: any) => ({
  results: body.items.map((it: any) => {
    const t = JSON.stringify(it.fields);
    if (!t.includes('30')) return { id: it.id, verdict: 'supported', fixedFields: null };
    const fixed: Record<string, string> = {};
    for (const [k, v] of Object.entries(it.fields as Record<string, string>)) fixed[k] = v.replace(/30/g, '14');
    return { id: it.id, verdict: 'partly', fixedFields: fixed };
  }),
});

test('wrong claims, numbers, timing conditions and insight guidance are corrected in full', async () => {
  const doc = makeDocument(4, () => 'Keep logs for 14 days. Patch servers within 14 days of release. Rotate keys every 14 days.');
  await withFakeServer(
    {
      '/api/digest/synthesize': () => ({
        modelUsed: 'fake',
        digest: {
          point: { text: 'Logs must be reviewed on a schedule.', pages: [1] },
          core_ideas: [{ claim: 'Keep logs for 30 days', reasoning: 'The book sets 30 days as the minimum.', pages: [1] }],
          details: [{ text: 'Rotate keys every 30 days', pages: [2] }],
          do: [{ action: 'Patch servers', when: 'within 30 days of release', pages: [3] }],
          watch_out: [],
          chapter_map: [{ chapter: 'Only chapter', pages: [1, 4], line: 'Logging.' }],
          beyond_the_book: [],
        },
      }),
      '/api/digest/verify': fixThirty,
      '/api/digest/brief-pack': () => ({
        tldr: { lines: [{ text: 'Review access logs weekly.', pages: [1] }], start_with: { text: 'Start with the weekly review.', pages: [1] } },
        summary: { purpose: { text: 'A logging handbook.', pages: [1] }, approach: [], after_reading: 'x', limits: [] },
        key_insights: [{ insight: 'Short retention is a choice', why_it_matters: 'Retention costs money', apply_it: 'Set retention to 30 days', pages: [1], rank: 1 }],
      }),
    },
    async (calls) => {
      const { buildBookDigestPipeline } = await import('../src/lib/digestRunner.ts');
      const d = await buildBookDigestPipeline({ document: doc, otherDocuments: [] });
      const fixedItems = [d.core_ideas[0], d.details[0], d.do[0], d.key_insights[0]];
      for (const it of fixedItems) {
        assert.ok(it, 'item kept');
        assert.equal(it.verificationStatus, 'fixed');
        assert.ok(!JSON.stringify(it).includes('30'), `no field keeps the wrong number: ${JSON.stringify(it)}`);
      }
      assert.equal(d.core_ideas[0].reasoning, 'The book sets 14 days as the minimum.');
      assert.equal(d.do[0].when, 'within 14 days of release');
      assert.equal(d.key_insights[0].apply_it, 'Set retention to 14 days');
      // The brief writer saw the corrected claim, never the wrong one.
      const brief = calls.find((c) => c.path === '/api/digest/brief-pack')!;
      assert.ok(!JSON.stringify(brief.body.digestJson).includes('30 days'));
      // Every corrected item was sent to the verifier a second time with its corrected fields.
      const sent = calls.filter((c) => c.path === '/api/digest/verify').flatMap((c) => c.body.items);
      for (const it of fixedItems) {
        const id = it.id;
        assert.equal(sent.filter((s: any) => s.id === id).length, 2, `${id} rechecked`);
      }
      assert.equal(d.verification.fixedCount, 4);
    }
  );
});

test('items without a verifier response are kept as unverified and kept out of the brief', async () => {
  await withFakeServer(
    {
      '/api/digest/synthesize': () => ({
        modelUsed: 'fake',
        digest: {
          point: { text: 'Logs must be reviewed on a schedule.', pages: [1] },
          core_ideas: [
            { claim: 'Review access logs every week', reasoning: 'Weekly review catches misuse early.', pages: [1] },
            { claim: 'UNANSWERED idea about logs', reasoning: 'The verifier never answers this one.', pages: [2] },
          ],
          details: [{ text: 'UNANSWERED detail about review', pages: [2] }],
          do: [],
          watch_out: [{ text: 'UNANSWERED warning about logs', pages: [3] }],
          chapter_map: [{ chapter: 'Only chapter', pages: [1, 4], line: 'Logging.' }],
          beyond_the_book: [],
        },
      }),
      '/api/digest/verify': (body: any) => ({
        results: body.items
          .filter((it: any) => !JSON.stringify(it.fields).includes('UNANSWERED'))
          .map((it: any) => ({ id: it.id, verdict: 'supported', fixedFields: null })),
      }),
    },
    async (calls) => {
      const { buildBookDigestPipeline } = await import('../src/lib/digestRunner.ts');
      const d = await buildBookDigestPipeline({ document: makeDocument(4), otherDocuments: [] });
      const brief = calls.find((c) => c.path === '/api/digest/brief-pack')!;
      assert.ok(!JSON.stringify(brief.body.digestJson).includes('UNANSWERED'), 'unchecked items never reach the brief writer');
      const unanswered = [...d.core_ideas, ...d.details, ...d.watch_out].filter((i: any) => JSON.stringify(i).includes('UNANSWERED'));
      assert.equal(unanswered.length, 3, 'still shown to the reader');
      assert.ok(unanswered.every((i) => i.verificationStatus === 'unverified'));
      assert.ok((d.verification.unverifiedCount ?? 0) >= 3);
    }
  );
});

test('unsupported TL;DR and summary lines that cite real pages are removed', async () => {
  await withFakeServer(
    {
      '/api/digest/brief-pack': () => ({
        tldr: {
          lines: [
            { text: 'Review access logs weekly.', pages: [1] },
            { text: 'UNSUPPORTED: firewalls are optional.', pages: [2] },
          ],
          start_with: { text: 'UNSUPPORTED: start by disabling logging.', pages: [1] },
        },
        summary: {
          purpose: { text: 'UNSUPPORTED: a book about cooking.', pages: [1] },
          approach: [
            { part: 'Weekly review', text: 'Review access logs weekly.', pages: [1] },
            { part: 'Invented', text: 'UNSUPPORTED: buy a product.', pages: [3] },
          ],
          after_reading: 'x',
          limits: [],
        },
        key_insights: [],
      }),
      '/api/digest/verify': (body: any) => ({
        results: body.items.map((it: any) => ({
          id: it.id,
          verdict: JSON.stringify(it.fields).includes('UNSUPPORTED') ? 'not_supported' : 'supported',
          fixedFields: null,
        })),
      }),
    },
    async (calls) => {
      const { buildBookDigestPipeline } = await import('../src/lib/digestRunner.ts');
      const d = await buildBookDigestPipeline({ document: makeDocument(4), otherDocuments: [] });
      const shown = JSON.stringify({ tldr: d.tldr, summary: d.summary });
      assert.ok(!shown.includes('UNSUPPORTED'), shown);
      assert.equal(d.tldr.start_with.text, 'Review access logs every week', 'falls back to the top checked core idea');
      assert.equal(d.summary.purpose.text, 'Logs must be reviewed on a schedule.', 'falls back to the checked point');
      assert.equal(d.summary.approach.length, 1);
      const sections = new Set(calls.filter((c) => c.path === '/api/digest/verify').flatMap((c) => c.body.items.map((i: any) => i.section)));
      for (const s of ['tldr', 'start_with', 'purpose', 'approach']) assert.ok(sections.has(s), `${s} checked`);
    }
  );
});

test('a long book keeps a decisive warning from its final chapter in the synthesis input', async () => {
  const CH = 40;
  const filler = 'background material about network operations and routine maintenance tasks. '.repeat(4);
  await withFakeServer(
    {
      '/api/digest/classify': () => ({
        book_type: 'practitioner',
        audience: 'a',
        purpose: 'p',
        chapters: Array.from({ length: CH }, (_, i) => ({ title: `Chapter ${i + 1}`, start_page: i + 1, end_page: i + 1 })),
      }),
      '/api/digest/chapter-notes': (body: any) => {
        const p = body.validPages[0];
        const items = Array.from({ length: 30 }, (_, k) => ({
          kind: 'detail',
          text: `Chapter ${p} note ${k}: ${filler}`,
          why: filler,
          exact: null,
          quote: filler,
          pages: [p],
          importance: 2,
          depends_on: [],
        }));
        if (p === CH) items.push({ kind: 'trap', text: 'DECISIVE: never expose the admin port to the internet', why: 'it is the attack path', exact: null, quote: 'never expose', pages: [p], importance: 3, depends_on: [] });
        return { chapter: `Chapter ${p}`, items, droppedCount: 0 };
      },
    },
    async (calls) => {
      const { buildBookDigestPipeline } = await import('../src/lib/digestRunner.ts');
      const d = await buildBookDigestPipeline({ document: makeDocument(CH), otherDocuments: [] });
      const synth = calls.find((c) => c.path === '/api/digest/synthesize')!;
      const notes = synth.body.chapterNotes as Array<{ chapter: string; items: unknown[] }>;
      assert.ok(JSON.stringify(notes).length <= 170_000, 'fits the budget');
      assert.ok(JSON.stringify(notes).includes('DECISIVE'), 'final-chapter warning survives');
      assert.equal(notes.filter((n) => n.items.length > 0).length, CH, 'every chapter represented');
      assert.equal(d.synthesisInput?.condensed, true);
      assert.equal(d.synthesisInput?.chaptersRepresented, CH);
    }
  );
});

test('condensing picks every chapter before any chapter gets a second note', () => {
  const notes = Array.from({ length: 10 }, (_, c) => ({
    chapter: `C${c}`,
    start_page: c + 1,
    end_page: c + 1,
    items: Array.from({ length: 50 }, (_, k) => ({ text: `c${c} n${k} ${'x'.repeat(300)}`, importance: k === 0 ? 3 : 1 })),
  }));
  const { notes: out, report } = condenseChapterNotesForSynthesis(notes, 12_000);
  assert.equal(report.condensed, true);
  assert.equal(report.chaptersRepresented, 10);
  assert.ok(out.every((n) => n.items.length >= 1 && String((n.items[0] as any).text).includes('n0')), 'top note of each chapter kept');
});

test('quotes with a changed number or negation do not match', () => {
  const page = ['Keep audit logs for 365 days. Do not enable remote login on domain controllers.'];
  assert.equal(fuzzyQuoteMatchesPages('Keep audit logs for 30 days', page), false);
  assert.equal(fuzzyQuoteMatchesPages('Keep audit logs for 365 days', page), true);
  assert.equal(fuzzyQuoteMatchesPages('Do enable remote login on domain controllers', page), false);
  assert.equal(fuzzyQuoteMatchesPages('Do not enable remote login on domain controllers', page), true);
  assert.equal(fuzzyQuoteMatchesPages('Do not enable remote login', ['Do enable remote login on domain controllers.']), false);
  // OCR spacing differences still match.
  assert.equal(fuzzyQuoteMatchesPages('Keep audit logs for 365 days', ['Keep au dit logs for 365 days.']), true);
});
