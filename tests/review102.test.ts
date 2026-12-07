// Review of 1.0.2 (source commit 572db2b):
// 1. the condenser keeps a note from every chapter when that fits, and names any it cannot;
// 2. chapter descriptions, chapter summaries and book-stated limits are checked; the
//    "after reading" outcome and beyond-the-book limits are labelled as interpretation;
// 3. quote matching keeps decimals, signs, operators, negation and number order;
// 4. confidence warnings are heard by Listen and kept by Copy;
// 5. smaller fixes: trailing-dot local names, one-character corrections, honest counts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { condenseChapterNotesForSynthesis, fuzzyQuoteMatchesPages } from '../src/lib/digestPipeline.ts';
import { verifyWithRecheck } from '../src/lib/digestVerify.ts';
import type { VerifyUnit, VerifyVerdict } from '../src/lib/digestVerify.ts';
import { CONFIDENCE_PHRASES, describeSynthesisInput, withConfidence } from '../src/lib/digestConfidence.ts';
import { assertPublicUrl } from '../src/lib/safeFetch.ts';
import { fetchFeedNative } from '../src/lib/feeds.ts';
import type { NativeHttp } from '../src/lib/feeds.ts';
import { speakableTextOf } from '../src/lib/readAloud.ts';
import type { BookDigest } from '../src/types.ts';
import { makeDocument, withFakeServer } from './helpers/fakeDigestServer.ts';

// ---------------------------------------------------------------- 1. condenser

const note = (len: number, importance: number) => ({ text: 'x'.repeat(len), importance });
const chapter = (name: string, i: number, items: Array<{ text: string; importance: number }>) => ({
  chapter: name,
  start_page: i,
  end_page: i,
  items,
});

test('condenser: a smaller note represents a chapter whose best note does not fit', () => {
  // The reviewer's case: C's first note is too big, its second note fits.
  const notes = [
    chapter('A', 1, [note(200, 3), note(300, 2)]),
    chapter('B', 2, [note(200, 3), note(200, 2)]),
    chapter('C', 3, [note(700, 3), note(100, 2)]),
  ];
  const { notes: out, report } = condenseChapterNotesForSynthesis(notes, 1000);
  assert.ok(JSON.stringify(out).length <= 1000);
  assert.equal(report.chaptersRepresented, 3);
  assert.deepEqual(report.omittedChapters, []);
  assert.ok(out.every((n) => n.items.length > 0), 'every chapter has a note');
});

test('condenser: 100 chapters of large notes at the real budget all keep a note', () => {
  const notes = Array.from({ length: 100 }, (_, i) => chapter(`Chapter ${i + 1}`, i + 1, [note(1800, 3), note(500, 2)]));
  const { notes: out, report } = condenseChapterNotesForSynthesis(notes, 170_000);
  assert.ok(JSON.stringify(out).length <= 170_000);
  assert.equal(report.chaptersRepresented, 100);
  assert.equal(report.chaptersTotal, 100);
});

test('condenser: when even the smallest notes do not fit, the left-out chapters are named', () => {
  const notes = Array.from({ length: 6 }, (_, i) => chapter(`Chapter ${i + 1}`, i + 1, [note(400, 3)]));
  const { notes: out, report } = condenseChapterNotesForSynthesis(notes, 1500);
  assert.ok(JSON.stringify(out).length <= 1500);
  assert.ok(report.chaptersRepresented < 6);
  assert.equal(report.omittedChapters!.length, 6 - report.chaptersRepresented);
  for (const name of report.omittedChapters!) {
    assert.equal(out.find((n) => n.chapter === name)!.items.length, 0, `${name} really is empty`);
  }
});

test('condenser: when only one note per chapter fits, it is the most important one', () => {
  const notes = Array.from({ length: 5 }, (_, i) =>
    chapter(`Chapter ${i + 1}`, i + 1, [note(300, 1), note(300, 1), { text: `KEY ${i + 1} ${'y'.repeat(295)}`, importance: 3 }])
  );
  const { notes: out, report } = condenseChapterNotesForSynthesis(notes, 2100);
  assert.equal(report.chaptersRepresented, 5);
  assert.equal(report.notesIncluded, 5, 'room for exactly one note each');
  out.forEach((n, i) => assert.ok(String(n.items[0].text).startsWith(`KEY ${i + 1}`), `chapter ${i + 1} kept its key note`));
});

test('the condensed notice states represented/total and names the left-out chapters', () => {
  const partial = describeSynthesisInput({ condensed: true, chaptersTotal: 100, chaptersRepresented: 89, notesTotal: 200, notesIncluded: 89, omittedChapters: ['Chapter 90', 'Chapter 91'] })!;
  assert.match(partial, /Only 89 of 100 chapters contributed notes/);
  assert.match(partial, /Left out: Chapter 90; Chapter 91/);
  assert.ok(!/all 89/.test(partial));
  const full = describeSynthesisInput({ condensed: true, chaptersTotal: 100, chaptersRepresented: 100, notesTotal: 200, notesIncluded: 101, omittedChapters: [] })!;
  assert.match(full, /each of the 100 chapters/);
  assert.equal(describeSynthesisInput({ condensed: false, chaptersTotal: 3, chaptersRepresented: 3, notesTotal: 6, notesIncluded: 6 }), null);
  const src = readFileSync(new URL('../src/components/BookDigestView.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes('describeSynthesisInput(digest.synthesisInput)'), 'the view uses this notice');
});

// ---------------------------------------------------------------- 2. remaining fields

const rejectMarked = (body: any) => ({
  results: body.items.map((it: any) => ({
    id: it.id,
    verdict: JSON.stringify(it.fields).includes('UNSUPPORTED') ? 'not_supported' : 'supported',
    fixedFields: null,
  })),
});

test('fabricated chapter descriptions, chapter summaries and book limits are checked and removed', async () => {
  await withFakeServer(
    {
      '/api/digest/classify': () => ({
        book_type: 'practitioner',
        audience: 'a',
        purpose: 'p',
        chapters: [
          { title: 'Logging', start_page: 1, end_page: 2 },
          { title: 'Change control', start_page: 3, end_page: 4 },
        ],
      }),
      '/api/digest/synthesize': () => ({
        modelUsed: 'fake',
        digest: {
          point: { text: 'Logs must be reviewed on a schedule.', pages: [1] },
          core_ideas: [{ claim: 'Review access logs every week', reasoning: 'Weekly review catches misuse early.', pages: [1] }],
          details: [],
          do: [],
          watch_out: [],
          chapter_map: [
            { chapter: 'Logging', pages: [1, 2], line: 'UNSUPPORTED: logs can be deleted after a day.' },
            { chapter: 'Change control', pages: [3, 4], line: 'Recording firewall changes.' },
          ],
          beyond_the_book: [],
        },
      }),
      '/api/digest/brief-pack': () => ({
        tldr: { lines: [{ text: 'Review access logs weekly.', pages: [1] }], start_with: { text: 'Start with the weekly review.', pages: [1] } },
        summary: {
          purpose: { text: 'A logging handbook.', pages: [1] },
          approach: [],
          after_reading: 'You can run a weekly log review.',
          limits: [
            { text: 'UNSUPPORTED: the book says cloud logging is out of scope.', beyond_the_book: false, pages: [2] },
            { text: 'The book does not cover log retention law.', beyond_the_book: false, pages: [3] },
            { text: 'The book does not say where this limit is stated.', beyond_the_book: false, pages: [] },
            { text: 'Some tooling advice may be dated by now.', beyond_the_book: true },
          ],
          chapter_summaries: [
            { chapter: 'Logging', summary: 'Weekly log review.' },
            { chapter: 'Change control', summary: 'UNSUPPORTED: change control is optional.' },
          ],
        },
        key_insights: [],
      }),
      '/api/digest/verify': rejectMarked,
    },
    async (calls) => {
      const { buildBookDigestPipeline } = await import('../src/lib/digestRunner.ts');
      const d = await buildBookDigestPipeline({ document: makeDocument(4), otherDocuments: [] });

      assert.ok(!JSON.stringify(d.chapter_map).includes('UNSUPPORTED'), JSON.stringify(d.chapter_map));
      assert.ok(!JSON.stringify(d.summary.limits).includes('UNSUPPORTED'));
      // A rejected chapter keeps its title and pages; the reader is told its text was removed.
      assert.equal(d.chapter_map.length, 2);
      assert.ok(d.chapter_map.every((cm) => cm.textRemoved === true), 'each chapter had a rejected line or summary');

      const sent = calls.filter((c) => c.path === '/api/digest/verify').flatMap((c) => c.body.items);
      const sections = new Set(sent.map((i: any) => i.section));
      assert.ok(sections.has('chapter_map') && sections.has('limit'));
      const chapterUnit = sent.find((i: any) => i.section === 'chapter_map' && i.fields.line === 'Recording firewall changes.');
      assert.equal(chapterUnit.fields.summary, 'UNSUPPORTED: change control is optional.', 'line and summary checked together');
      assert.ok(chapterUnit.pages.length > 0 && chapterUnit.pages.every((p: number) => p >= 3 && p <= 4), 'checked against the chapter’s own pages');

      const kept = d.summary.limits;
      const law = kept.find((l) => l.text.includes('retention law'))!;
      assert.equal(law.verificationStatus, 'supported');
      const noPage = kept.find((l) => l.text.includes('where this limit'))!;
      assert.equal(noPage.verificationStatus, 'unverified', 'a book limit with no page is marked, not trusted');
      const beyond = kept.find((l) => l.beyond_the_book)!;
      assert.equal(beyond.verificationStatus, undefined, 'beyond-the-book limits are labelled, not checked');
    }
  );
});

test('the "after reading" outcome and beyond-the-book limits are labelled as interpretation', () => {
  const src = readFileSync(new URL('../src/components/BookDigestView.tsx', import.meta.url), 'utf8');
  const after = src.slice(src.indexOf('{digest.summary.after_reading}{'), src.indexOf('{/* 4. Limits */}'));
  assert.match(after, /data-speak-as=\{CONFIDENCE_PHRASES\.interpretation\}/);
  assert.match(after, /\(the digest's interpretation\)/, 'visible label on screen');
  const limits = src.slice(src.indexOf('{/* 4. Limits */}'), src.indexOf('{/* 4. Limits */}') + 2000);
  assert.match(limits, /lm\.beyond_the_book \?[\s\S]*CONFIDENCE_PHRASES\.interpretation/);
  assert.match(src, /\*\*After reading\*\* \$\{CONFIDENCE_PHRASES\.interpretation\}/, 'copied text keeps the label');
});

// ---------------------------------------------------------------- 3. quote matching

test('quotes that change a value, sign, operator, negation or number order do not match', () => {
  const cases: Array<[string, string]> = [
    ['Use a timeout of 1.5 seconds.', 'Use a timeout of 15 seconds.'],
    ['The temperature limit is -20 degrees.', 'The temperature limit is 20 degrees.'],
    ['Raise an alert when latency is < 100 ms.', 'Raise an alert when latency is > 100 ms.'],
    ['Do not enable remote login and never disable audit logging.', 'Do enable remote login and never disable audit logging.'],
    ['Allow ports 80 and 443 and block port 22.', 'Allow port 22 and block ports 80 and 443.'],
    ['Allow ports 80 and 443 and block port 22.', 'Block ports 80 and 443 and allow port 22.'],
    ["You shouldn't store keys in code repositories.", 'You should store keys in code repositories.'],
    ['Keep audit logs for 365 days on every domain controller.', 'Keep audit logs for 36 days on every domain controller.'],
    // A one-digit change in a long number is not an OCR misread to forgive.
    ['Serve the admin console on port 8443 only.', 'Serve the admin console on port 8444 only.'],
    ['Lock the account after 5 failed attempts, not before.', 'Lock the account after 5 failed attempts before.'],
    // A quote that starts just after a "not" it left out.
    ['Do not enable remote login on domain controllers.', 'enable remote login on domain controllers'],
    ['Never disable audit logging on any server.', 'disable audit logging on any server'],
  ];
  for (const [source, quote] of cases) assert.equal(fuzzyQuoteMatchesPages(quote, [source]), false, quote);
});

test('harmless PDF extraction differences still match', () => {
  const cases: Array<[string, string]> = [
    ['Enable authen-\ntication for every account.', 'Enable authentication for every account.'],
    ['Enable authen- tication for every\naccount.', 'Enable authentication for every account.'],
    ['Keep au dit logs for\n365 days.', 'Keep audit logs for 365 days'],
    ['Use a timeout of 1.5 seconds.', 'Use a timeout of 1.5 seconds'],
    ['The temperature limit is −20 degrees.', 'The temperature limit is -20 degrees'],
    ['Raise an alert when latency is < 100 ms.', 'Raise an alert when latency is < 100 ms'],
    ['Keep audit logs for 365 days on every domain controller.', 'Keep audit loqs for 365 days on every domain controller'],
    ['It costs 1,000 dollars per seat.', 'It costs 1000 dollars per seat'],
    ['Operators review the access logs every week and record changes.', 'Operators review access logs every week and record changes'],
    ['Enable multi-factor authentication for every administrator account.', 'enable multi-factor authentication for every administrator'],
    ['Do “not” enable remote login.', 'Do not enable remote login'],
  ];
  for (const [source, quote] of cases) assert.equal(fuzzyQuoteMatchesPages(quote, [source]), true, quote);
});

// ---------------------------------------------------------------- 4. Listen and Copy

// A minimal DOM: enough for speakableTextOf (nodeType, tagName, attributes, matches).
class FakeText {
  nodeType = 3;
  constructor(public textContent: string) {}
}
class FakeEl {
  nodeType = 1;
  childNodes: Array<FakeEl | FakeText>;
  constructor(public tagName: string, public attrs: Record<string, string>, children: Array<FakeEl | FakeText | string>) {
    this.childNodes = children.map((c) => (typeof c === 'string' ? new FakeText(c) : c));
  }
  getAttribute(n: string) {
    return n in this.attrs ? this.attrs[n] : null;
  }
  matches(sel: string) {
    return sel.split(',').map((s) => s.trim()).some((s) => {
      const attr = /^\[([a-z-]+)\]$/.exec(s);
      if (attr) return attr[1] in this.attrs;
      return s === this.tagName.toLowerCase();
    });
  }
}

test('Listen reads a line together with its confidence warning, and never a page chip', () => {
  const root = new FakeEl('SECTION', {}, [
    new FakeEl('P', {}, [
      'Rotate keys every 90 days ',
      new FakeEl('BUTTON', {}, ['p.4']),
      new FakeEl('SPAN', { 'data-speak-as': CONFIDENCE_PHRASES.unconfirmed }, ['not confirmed']),
    ]),
    new FakeEl('P', {}, ['A line with no page ', new FakeEl('SPAN', { 'data-speak-as': CONFIDENCE_PHRASES.noSource }, ['no source page'])]),
    new FakeEl('P', {}, ['A line on a poor page ', new FakeEl('SPAN', { 'data-speak-as': CONFIDENCE_PHRASES.checkPage, 'data-no-speak': '' }, ['check the page'])]),
    new FakeEl('P', { 'data-no-speak': '' }, ['10-minute read']),
  ]);
  const spoken = speakableTextOf(root as unknown as Element);
  const lines = spoken.split('\n');
  assert.ok(lines[0].startsWith('Rotate keys every 90 days') && lines[0].includes(CONFIDENCE_PHRASES.unconfirmed), lines[0]);
  assert.ok(lines[1].includes(CONFIDENCE_PHRASES.noSource));
  assert.ok(lines[2].includes(CONFIDENCE_PHRASES.checkPage));
  assert.ok(!spoken.includes('p.4') && !spoken.includes('10-minute read'));
});

test('every confidence badge in the digest view is spoken, not skipped', () => {
  const src = readFileSync(new URL('../src/components/BookDigestView.tsx', import.meta.url), 'utf8');
  for (const key of ['unconfirmed', 'noSource', 'checkPage', 'interpretation', 'textRemoved']) {
    assert.ok(src.includes(`data-speak-as={CONFIDENCE_PHRASES.${key}}`), key);
  }
  for (const label of ['not confirmed', 'no source page', 'check the page']) {
    const at = src.indexOf(`\n${' '.repeat(label === 'check the page' ? 10 : label === 'no source page' ? 8 : 6)}${label}\n`);
    assert.ok(at > 0, label);
    const open = src.lastIndexOf('<span', at);
    assert.ok(!src.slice(open, at).includes('data-no-speak'), `${label} badge is not silenced`);
  }
});

test('copied lines keep their confidence', () => {
  assert.equal(withConfidence('Rotate keys', { pages: [4], verificationStatus: 'supported' }, true), 'Rotate keys');
  assert.equal(
    withConfidence('Rotate keys', { pages: [4], verificationStatus: 'unverified' }, true),
    `Rotate keys ${CONFIDENCE_PHRASES.unconfirmed}`
  );
  assert.ok(withConfidence('Rotate keys', { pages: [], ocrWarning: false }, true).includes(CONFIDENCE_PHRASES.noSource));
  assert.ok(withConfidence('Rotate keys', { pages: [4], ocrWarning: true }, true).includes(CONFIDENCE_PHRASES.checkPage));
  const src = readFileSync(new URL('../src/components/BookDigestView.tsx', import.meta.url), 'utf8');
  const copy = src.slice(src.indexOf('const handleCopyDigest'), src.indexOf('const handleCopyExact'));
  for (const item of ['(l)', '(digest.point)', '(c)', '(ki)', '(d)', '(a)', '(w)', '(p)', '(digest.summary.purpose)']) {
    assert.ok(copy.includes(`\${q${item}}`), `copy keeps confidence for ${item}`);
  }
});

// ---------------------------------------------------------------- 5. smaller fixes

test('local names with a trailing dot are refused, directly and as a redirect', async () => {
  for (const url of ['http://localhost./rss', 'http://router.local./rss', 'http://router./x', 'http://LOCALHOST../x']) {
    await assert.rejects(assertPublicUrl(new URL(url)), /local network/, url);
  }
  const asked: string[] = [];
  const http: NativeHttp = {
    async get(o) {
      asked.push(o.url);
      return { status: 302, headers: { Location: 'http://localhost./admin' }, data: '' };
    },
  };
  await assert.rejects(fetchFeedNative('https://feeds.example.com/rss', http), /local network/);
  assert.deepEqual(asked, ['https://feeds.example.com/rss'], 'the redirect target was never requested');
});

test('a one-character correction is accepted and re-checked', async () => {
  const unit: VerifyUnit = { id: 'd1', section: 'details', fields: { text: 'Debug mode default', exact: '1' }, pages: [1], pageContext: '[[p.1]]\nDebug mode defaults to 0.' };
  const verify = async (units: VerifyUnit[]) => {
    const m = new Map<string, VerifyVerdict>();
    for (const u of units) {
      m.set(u.id, u.fields.exact === '0' ? { verdict: 'supported' } : { verdict: 'partly', fixedFields: { text: 'Debug mode default', exact: '0' } });
    }
    return m;
  };
  const { outcomes } = await verifyWithRecheck([unit], verify);
  const o = outcomes.get('d1')!;
  assert.equal(o.status, 'fixed');
  assert.equal((o as { fields: Record<string, string> }).fields.exact, '0');
});

/** Counts every status-bearing line the reader is shown. */
function displayed(d: BookDigest) {
  const items: Array<{ verificationStatus?: string }> = [
    d.point,
    ...d.core_ideas,
    ...d.details,
    ...d.do,
    ...d.watch_out,
    ...d.tldr.lines,
    d.tldr.start_with,
    d.summary.purpose,
    ...d.summary.approach,
    ...d.key_insights,
    ...d.summary.limits.filter((l) => !l.beyond_the_book),
    ...d.chapter_map.filter((c) => !c.textRemoved),
  ];
  return {
    checked: items.filter((i) => i.verificationStatus === 'supported' || i.verificationStatus === 'fixed').length,
    unverified: items.filter((i) => i.verificationStatus === 'unverified').length,
  };
}

test('verification counts match what the reader sees when rejected lines are kept, marked', async () => {
  await withFakeServer(
    {
      '/api/digest/synthesize': () => ({
        modelUsed: 'fake',
        digest: {
          point: { text: 'UNSUPPORTED point about the book.', pages: [1] },
          core_ideas: [{ claim: 'UNSUPPORTED idea', reasoning: 'UNSUPPORTED reasoning here.', pages: [1] }],
          details: [{ text: 'Review access logs weekly on page one.', pages: [1] }],
          do: [],
          watch_out: [],
          chapter_map: [{ chapter: 'Only chapter', pages: [1, 4], line: 'Logging.' }],
          beyond_the_book: [],
        },
      }),
      '/api/digest/brief-pack': () => ({
        tldr: { lines: [{ text: 'Review access logs weekly.', pages: [1] }], start_with: { text: 'UNSUPPORTED start.', pages: [1] } },
        summary: { purpose: { text: 'UNSUPPORTED purpose.', pages: [1] }, approach: [], after_reading: 'x', limits: [] },
        key_insights: [],
      }),
      '/api/digest/verify': rejectMarked,
    },
    async () => {
      const { buildBookDigestPipeline } = await import('../src/lib/digestRunner.ts');
      const d = await buildBookDigestPipeline({ document: makeDocument(4), otherDocuments: [] });
      // The point, the start line and the purpose have no checked fallback: shown, marked.
      assert.equal(d.point.verificationStatus, 'unverified');
      assert.equal(d.tldr.start_with.verificationStatus, 'unverified');
      assert.equal(d.summary.purpose.verificationStatus, 'unverified');
      assert.equal(d.verification.rejectedKeptCount, 3);
      const shown = displayed(d);
      assert.equal(d.verification.unverifiedCount, shown.unverified, 'unverified count = lines shown unconfirmed');
      assert.equal(d.verification.supportedCount + d.verification.fixedCount, shown.checked, 'checked count = lines shown checked');
      assert.equal(d.verification.removedCount, 1, 'only the core idea was actually removed');
    }
  );
});
