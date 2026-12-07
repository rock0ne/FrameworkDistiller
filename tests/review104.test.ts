// 1.0.4: Listen starts sooner, the key button no longer covers the bottom bar, feed TL;DR,
// bottom bar pin / unpin, Settings and FAQ.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { chunkForSpeech, chunksForListening, LISTEN_FIRST_CHUNK } from '../src/lib/speechChunks.ts';
import { DEFAULT_PINS, MAX_PINS, movePin, pin, prunePins, unpin } from '../src/lib/navPins.ts';
import type { PinId } from '../src/lib/navPins.ts';
import { articleTextFromHtml, buildFeedTldr, offlineTldr, TLDR_INPUT_CHARS } from '../src/lib/feedTldr.ts';
import { mergeFeedResults } from '../src/lib/feeds.ts';
import type { FeedItem, FeedSource } from '../src/lib/feeds.ts';
import { feedItemSpeech, tldrLabel } from '../src/components/FeedsView.tsx';

// ---------- Listen: short first part, nothing lost ----------

// The first sentence is long on purpose: Listen must not wait for all of it before speaking.
const LONG =
  'Zero trust is a security model that assumes no implicit trust is granted to assets or user accounts based only on their physical or network location, whether that is a local area network or the internet, or on who owns the asset, whether it belongs to the enterprise or to a person. ' +
  'It focuses on protecting resources, not network segments, because the network location is no longer seen as the prime part of the security posture of the resource. ' +
  'Authentication and authorization are discrete functions performed before a session to an enterprise resource is established. ' +
  'This document gives an abstract definition of zero trust architecture and general deployment models.';

test('Listen speaks a short first part so audio starts sooner, and loses no words', () => {
  const parts = chunksForListening(LONG);
  assert.ok(parts.length >= 2);
  assert.ok(parts[0].length <= LISTEN_FIRST_CHUNK, `first part is ${parts[0].length} chars`);
  const words = (s: string) => s.replace(/\s+/g, ' ').trim();
  assert.equal(words(parts.join(' ')), words(LONG));
  // The parts after the first are the normal size, not cut small as well.
  assert.ok(parts.slice(1).some((p) => p.length > LISTEN_FIRST_CHUNK));
  assert.deepEqual(chunksForListening(''), []);
  assert.deepEqual(chunksForListening('Short line.'), chunkForSpeech('Short line.'));
});

// ---------- Offline voice: one request at a time, stopped ones skipped ----------

class FakeWorker {
  static last: FakeWorker | null = null;
  posted: Array<{ id: number; text?: string }> = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(m: { id: number; text?: string }) {
    this.posted.push(m);
  }
  terminate() {}
  reply(id: number) {
    this.onmessage?.({ data: { id, ok: true, wav: new ArrayBuffer(4) } });
  }
}

test('offline voice sends one request at a time, in order, and skips stopped ones', async () => {
  (globalThis as unknown as { Worker: unknown }).Worker = FakeWorker;
  const k = await import('../src/lib/kokoro/kokoroClient.ts');
  const stopC = new AbortController();
  const a = k.kokoroSpeak('first', 'af_heart');
  const b = k.kokoroSpeak('second', 'af_heart');
  const c = k.kokoroSpeak('third', 'af_heart', stopC.signal);
  const d = k.kokoroSpeak('fourth', 'af_heart');
  const w = FakeWorker.last!;
  assert.deepEqual(w.posted.map((p) => p.text), ['first'], 'only the first is in the worker');
  assert.deepEqual(k.kokoroQueueState(), { waiting: 3, running: true });

  w.reply(w.posted[0].id);
  assert.ok((await a) instanceof Blob);
  assert.deepEqual(w.posted.map((p) => p.text), ['first', 'second']);

  stopC.abort();
  await assert.rejects(c, { name: 'AbortError' }, 'a stopped request rejects at once');
  w.reply(w.posted[1].id);
  await b;
  assert.deepEqual(w.posted.map((p) => p.text), ['first', 'second', 'fourth'], 'the stopped one never reached the worker');
  w.reply(w.posted[2].id);
  await d;
  assert.deepEqual(k.kokoroQueueState(), { waiting: 0, running: false });

  // Already stopped before asking: rejected and never sent.
  const pre = new AbortController();
  pre.abort();
  await assert.rejects(k.kokoroSpeak('never', 'af_heart', pre.signal), { name: 'AbortError' });
  assert.equal(w.posted.length, 3);
});

// ---------- Key button gone from the bottom of the screen ----------

test('Android has no floating key button; keys open from Settings', () => {
  const src = readFileSync(new URL('../mobile/bootstrap.ts', import.meta.url), 'utf8');
  assert.ok(!/addKeyButton/.test(src), 'floating key button removed');
  assert.match(src, /fdOpenKeySettings\s*=/);
  assert.match(src, /Settings &gt; AI provider &amp; API keys/);
  const main = readFileSync(new URL('../desktop/src/main.mjs', import.meta.url), 'utf8');
  assert.match(main, /ipcMain\.handle\('key:open'/);
  const build = readFileSync(new URL('../desktop/build-desktop.mjs', import.meta.url), 'utf8');
  assert.match(build, /for \(const f of \[[^\]]*'app-preload\.cjs'[^\]]*\]\)/, 'the preload ships in the Windows build');
});

// ---------- Bottom bar pins ----------

test('pin, unpin, limit, prune and reorder the bottom bar', () => {
  assert.equal(DEFAULT_PINS.length, MAX_PINS);
  const full = [...DEFAULT_PINS];
  const refused = pin(full, 'page:settings');
  assert.ok(refused.error, 'a full bar refuses another pin');
  assert.deepEqual(refused.pins, full);

  const less = unpin(full, 'page:quizzes').pins;
  assert.equal(less.length, MAX_PINS - 1);
  assert.ok(!less.includes('page:quizzes'));
  const withDoc = pin(less, 'doc:nist-800-207').pins;
  assert.equal(withDoc.at(-1), 'doc:nist-800-207');
  assert.deepEqual(pin(withDoc, 'doc:nist-800-207').pins, withDoc, 'pinning twice changes nothing');

  assert.deepEqual(prunePins(withDoc, ['other']), less, 'pins for removed documents are dropped');
  assert.deepEqual(prunePins(withDoc, ['nist-800-207']), withDoc);

  const moved = movePin(withDoc, 'doc:nist-800-207', -1);
  assert.equal(moved[moved.length - 2], 'doc:nist-800-207');
  assert.deepEqual(movePin(moved, moved[0], -1), moved, 'cannot move past the start');
  assert.deepEqual(movePin(moved, moved.at(-1) as PinId, 1), moved, 'cannot move past the end');
});

// ---------- Feed TL;DR ----------

const PAGE = `<!doctype html><html><head><title>x</title><style>.a{}</style><script>var x = "Do not read me.";</script></head>
<body><nav>Home | News | Login</nav><header>Site header text</header>
<article><h1>Critical flaw in ExampleVPN</h1>
<p>ExampleVPN has released version 9.2.1 to fix CVE-2026-12345, a critical flaw that lets an attacker run code without logging in.</p>
<p>The flaw affects ExampleVPN gateways running versions 9.0 through 9.2.0 that expose the web portal to the internet.</p>
<p>Attackers have been exploiting the flaw since late November, according to the vendor&rsquo;s advisory &amp; two security firms.</p>
<p>Administrators should install 9.2.1 now and check gateway logs for unknown admin accounts created since November.</p>
<p>The company thanked the researchers who reported the issue and said more details would follow later this month.</p>
</article><aside>Related: other stories</aside><footer>Copyright footer</footer></body></html>`;

test('article text keeps the article and drops scripts, navigation, headers, side bars and footers', () => {
  const t = articleTextFromHtml(PAGE);
  assert.match(t, /^Critical flaw in ExampleVPN/);
  assert.match(t, /CVE-2026-12345/);
  assert.match(t, /vendor’s advisory & two security firms/, 'entities decoded');
  for (const gone of ['Do not read me', 'Home | News', 'Site header', 'Related:', 'Copyright footer', '.a{}']) {
    assert.ok(!t.includes(gone), `removed: ${gone}`);
  }
  // A page without <article> or <main>: the body is used, still without navigation and footer.
  const bare = articleTextFromHtml('<html><body><nav>Menu Login</nav><p>Story text here.</p><footer>Footer links</footer></body></html>');
  assert.equal(bare, 'Story text here.');
});

test('on-device TL;DR keeps the article order even when a later sentence scores higher', () => {
  const text = [
    'The company published a short note on its website on Monday morning for customers.',
    'Several customers asked questions about the note in the public support forum this week.',
    'Some readers said the note was hard to follow and asked for a clearer version.',
    'Patch ExampleVPN gateways for CVE-2026-12345 now because ExampleVPN gateways are attacked.',
  ].join(' ');
  const lines = offlineTldr('Patch ExampleVPN gateways CVE-2026-12345', text, 2);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /CVE-2026-12345/, 'the later, higher-scoring sentence stays second');
});

test('on-device TL;DR uses the article\'s own sentences, in order, at most three', () => {
  const t = articleTextFromHtml(PAGE);
  const lines = offlineTldr('Critical flaw in ExampleVPN', t);
  assert.ok(lines.length > 0 && lines.length <= 3);
  for (const l of lines) assert.ok(t.includes(l), `"${l}" is a sentence of the article`);
  const pos = lines.map((l) => t.indexOf(l));
  assert.deepEqual([...pos].sort((a, b) => a - b), pos, 'kept in article order');
  assert.ok(lines.some((l) => l.includes('CVE-2026-12345')), 'the CVE line is chosen');
  assert.deepEqual(offlineTldr('x', 'Too short.'), []);
});

test('on-device TL;DR does not repeat the headline or pick other headings', () => {
  const text = [
    'One Does Not Simply Panic About Agentic AI',
    'What the attackers changed this year in practice',
    'Attackers now use AI agents to scan for exposed services within minutes of a new advisory.',
    'Teams with an accurate asset inventory patched the exposed services first and saw no compromise.',
  ].join('\n');
  const lines = offlineTldr('One Does Not Simply Panic About Agentic AI, (Mon, Dec 7th)', text);
  assert.ok(!lines.some((l) => /Panic About Agentic AI/.test(l)), 'headline not repeated');
  assert.ok(!lines.some((l) => /What the attackers changed/.test(l)), 'subheading skipped');
  assert.equal(lines.length, 2);
});

const ITEM = { title: 'Critical flaw in ExampleVPN', link: 'https://news.example.com/a', summary: 'ExampleVPN fixed a critical flaw.' };

test('AI TL;DR is written from the article text and labelled', async () => {
  const sent: Array<{ url: string; body: { title: string; text: string } }> = [];
  const fetchImpl = (async (url: string, init: { body: string }) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ lines: ['One.', ' Two. ', '', 'Three.'] }), { status: 200 });
  }) as unknown as typeof fetch;
  const r = await buildFeedTldr(ITEM, 'ai', { online: true, fetchArticle: async () => articleTextFromHtml(PAGE), fetchImpl });
  assert.equal(sent[0].url, '/api/feed/tldr');
  assert.match(sent[0].body.text, /CVE-2026-12345/);
  assert.deepEqual(r.lines, ['One.', 'Two.', 'Three.']);
  assert.equal(r.by, 'ai');
  assert.equal(r.source, 'article');
  assert.equal(tldrLabel(r), 'TL;DR · written by AI, from the article');
});

test('AI TL;DR sends at most the input limit', async () => {
  let sentLen = 0;
  const fetchImpl = (async (_u: string, init: { body: string }) => {
    sentLen = JSON.parse(init.body).text.length;
    return new Response(JSON.stringify({ lines: ['ok'] }), { status: 200 });
  }) as unknown as typeof fetch;
  await buildFeedTldr(ITEM, 'ai', { online: true, fetchArticle: async () => 'word '.repeat(10000), fetchImpl });
  assert.equal(sentLen, TLDR_INPUT_CHARS);
});

test('TL;DR falls back to this device without a key, offline, or when chosen, and says why', async () => {
  const noKey = (async () => new Response(JSON.stringify({ error: 'No API key set.' }), { status: 401 })) as unknown as typeof fetch;
  const a = await buildFeedTldr(ITEM, 'ai', { online: true, fetchArticle: async () => articleTextFromHtml(PAGE), fetchImpl: noKey });
  assert.equal(a.by, 'offline');
  assert.equal(a.note, 'AI TL;DR unavailable: No API key set.');
  assert.ok(a.lines.length > 0);

  let called = false;
  const spy = (async () => {
    called = true;
    return new Response('{}');
  }) as unknown as typeof fetch;
  const b = await buildFeedTldr(ITEM, 'offline', { online: true, fetchArticle: async () => articleTextFromHtml(PAGE), fetchImpl: spy });
  assert.equal(b.by, 'offline');
  assert.equal(called, false, '"This device only" never calls the AI');
  assert.equal(b.note, undefined);

  let fetchedArticle = false;
  const c = await buildFeedTldr(ITEM, 'ai', {
    online: false,
    fetchArticle: async () => {
      fetchedArticle = true;
      return '';
    },
    fetchImpl: spy,
  });
  assert.equal(fetchedArticle, false, 'offline: no article fetch');
  assert.equal(called, false);
  assert.equal(c.source, 'feed');
  assert.equal(c.note, 'Offline: TL;DR made on this device.');
  assert.deepEqual(c.lines, ['ExampleVPN fixed a critical flaw.'], 'too little text: the feed summary is shown');
});

test('a failed article fetch falls back to the feed summary', async () => {
  const r = await buildFeedTldr(
    { ...ITEM, summary: articleTextFromHtml(PAGE) },
    'offline',
    { online: true, fetchArticle: async () => { throw new Error('HTTP 403'); } }
  );
  assert.equal(r.source, 'feed');
  assert.ok(r.lines.length > 0);
  assert.equal(tldrLabel(r), "TL;DR · on this device, the article's own sentences, from the feed's summary");
});

test('Listen reads the TL;DR when there is one', () => {
  assert.equal(feedItemSpeech({ title: 'T', summary: 'S' }), 'T.\nS');
  const spoken = feedItemSpeech({ title: 'T', summary: 'S', tldr: { lines: ['A.', 'B.'], by: 'ai', source: 'article', at: 1 } });
  assert.match(spoken, /A\.\nB\./);
  assert.ok(!spoken.includes('S'), 'the summary is not read as well');
});

test('a refresh keeps TL;DRs already made', () => {
  const src: FeedSource = { id: 'A', url: 'https://a/', title: 'A', addedAt: 0 };
  const base: FeedItem = { id: 'A|1', feedId: 'A', feedTitle: 'A', title: 't', link: 'https://a/1', summary: '', publishedAt: 1, firstSeenAt: 1 };
  const tldr = { lines: ['x'], by: 'offline' as const, source: 'feed' as const, at: 5 };
  const r = mergeFeedResults([src], [{ ...base, tldr }], [{ sourceId: 'A', fetchedAt: 9, items: [{ ...base }] }]);
  assert.deepEqual(r.items[0].tldr, tldr);
});
