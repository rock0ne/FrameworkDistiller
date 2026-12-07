// Review of 1.0.1: Android feed fetches get the same safeguards as the server route, and a
// refresh merges into the latest state instead of overwriting changes made while it ran.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchFeedNative, FEED_MAX_BYTES, mergeFeedResults } from '../src/lib/feeds.ts';
import type { FeedItem, FeedSource, NativeHttp } from '../src/lib/feeds.ts';

const RSS = '<rss><channel><title>T</title></channel></rss>';

function fakeHttp(routes: Record<string, { status: number; headers?: Record<string, string>; data?: unknown }>) {
  const asked: Array<{ url: string; disableRedirects?: boolean }> = [];
  const http: NativeHttp = {
    async get(o) {
      asked.push({ url: o.url, disableRedirects: o.disableRedirects });
      const r = routes[o.url];
      if (!r) throw new Error(`unexpected ${o.url}`);
      return { status: r.status, headers: r.headers ?? {}, data: r.data ?? '' };
    },
  };
  return { http, asked };
}

test('Android feed fetch refuses local addresses before any request', async () => {
  for (const url of ['http://127.0.0.1/feed', 'http://localhost/rss', 'http://169.254.169.254/latest', 'http://192.168.1.10/x', 'http://router/x', 'file:///etc/passwd']) {
    const { http, asked } = fakeHttp({});
    await assert.rejects(fetchFeedNative(url, http), Error, url);
    assert.equal(asked.length, 0, `no request made for ${url}`);
  }
});

test('Android feed fetch checks every redirect hop and turns off automatic redirects', async () => {
  const { http, asked } = fakeHttp({
    'https://feeds.example.com/rss': { status: 302, headers: { Location: 'http://10.0.0.5/internal' } },
  });
  await assert.rejects(fetchFeedNative('https://feeds.example.com/rss', http), /local network/);
  assert.deepEqual(asked, [{ url: 'https://feeds.example.com/rss', disableRedirects: true }]);

  const ok = fakeHttp({
    'https://a.example.com/rss': { status: 301, headers: { location: '/new' } },
    'https://a.example.com/new': { status: 200, data: RSS },
  });
  assert.equal(await fetchFeedNative('https://a.example.com/rss', ok.http), RSS);
});

test('Android feed fetch enforces the size and redirect limits', async () => {
  const declared = fakeHttp({ 'https://b.example.com/rss': { status: 200, headers: { 'Content-Length': String(FEED_MAX_BYTES + 1) }, data: RSS } });
  await assert.rejects(fetchFeedNative('https://b.example.com/rss', declared.http), /larger than 5 MB/);
  const actual = fakeHttp({ 'https://b.example.com/rss': { status: 200, data: 'x'.repeat(FEED_MAX_BYTES + 1) } });
  await assert.rejects(fetchFeedNative('https://b.example.com/rss', actual.http), /larger than 5 MB/);
  const loop = fakeHttp({ 'https://c.example.com/rss': { status: 302, headers: { Location: 'https://c.example.com/rss' } } });
  await assert.rejects(fetchFeedNative('https://c.example.com/rss', loop.http), /too many times/);
});

const item = (feedId: string, n: number, extra: Partial<FeedItem> = {}): FeedItem => ({
  id: `${feedId}|${n}`,
  feedId,
  feedTitle: feedId,
  title: `Item ${n}`,
  link: `https://x/${n}`,
  summary: '',
  publishedAt: n,
  firstSeenAt: 1,
  ...extra,
});

test('a refresh keeps feeds removed and items marked read while it was running', () => {
  const a: FeedSource = { id: 'A', url: 'https://a/', title: 'A', addedAt: 0, lastFetchedAt: 10 };
  const b: FeedSource = { id: 'B', url: 'https://b/', title: 'B', addedAt: 0, lastFetchedAt: 10 };
  // While the refresh ran: feed B was removed and item A|1 was marked read.
  const latestSources = [a];
  const latestItems = [item('A', 1, { read: true })];
  const results = [
    { sourceId: 'A', fetchedAt: 99, items: [item('A', 1), item('A', 2)] },
    { sourceId: 'B', fetchedAt: 99, items: [item('B', 1)] },
  ];
  const r = mergeFeedResults(latestSources, latestItems, results);
  assert.deepEqual(r.sources.map((s) => s.id), ['A'], 'removed feed stays removed');
  assert.ok(!r.items.some((i) => i.feedId === 'B'), 'removed feed items not brought back');
  assert.equal(r.items.find((i) => i.id === 'A|1')!.read, true, 'read flag kept');
  assert.deepEqual(r.newItems.map((i) => i.id), ['A|2']);
  assert.equal(r.sources[0].lastFetchedAt, 99);
});
