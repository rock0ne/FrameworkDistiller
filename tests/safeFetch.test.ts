// P0 security: redirect validation for official-URL import and private-address blocking
// for the RSS feed fetcher.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPublicUrl, isPrivateAddress, OutboundFetchError, safeOutboundFetch } from '../src/lib/safeFetch.ts';

test('private, loopback, link-local and mapped addresses are recognised', () => {
  for (const ip of [
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.10', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1',
    '::ffff:7f00:1', '[::1]',
  ]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700::1111', '151.101.1.69']) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});

test('local and odd URLs are refused before any request', async () => {
  const bad = [
    'http://localhost/feed',
    'http://127.0.0.1:47831/api/health',
    'http://[::1]/',
    'http://10.0.0.5/rss',
    'http://169.254.169.254/latest/meta-data',
    'http://router/feed',
    'http://printer.local/feed',
    'https://user:pass@example.com/feed',
    'file:///C:/Windows/win.ini',
    'ftp://example.com/feed',
  ];
  for (const u of bad) {
    await assert.rejects(assertPublicUrl(new URL(u)), OutboundFetchError, u);
  }
  await assertPublicUrl(new URL('https://www.cisa.gov/news.xml'));
});

test('a public name that resolves to a private address is refused', async () => {
  const resolveHost = async () => ['192.168.0.1'];
  await assert.rejects(assertPublicUrl(new URL('https://evil.example.com/'), resolveHost), /local network/);
});

type FakeRoute = { status: number; headers?: Record<string, string>; body?: string };
function fakeFetch(routes: Record<string, FakeRoute>, calls: string[]): typeof fetch {
  return (async (url: string) => {
    calls.push(url);
    const r = routes[url];
    if (!r) throw new Error(`unexpected request ${url}`);
    return new Response(r.body ?? '', { status: r.status, headers: r.headers });
  }) as unknown as typeof fetch;
}

test('a redirect to a private address is blocked before it is requested', async () => {
  const calls: string[] = [];
  const fetchImpl = fakeFetch(
    { 'https://feeds.example.com/rss': { status: 302, headers: { location: 'http://127.0.0.1:47831/api/x' } } },
    calls
  );
  await assert.rejects(safeOutboundFetch('https://feeds.example.com/rss', { fetchImpl }), /local network/);
  assert.deepEqual(calls, ['https://feeds.example.com/rss'], 'the private hop was never fetched');
});

test('every hop of an allowlisted import is checked, not just the final URL', async () => {
  const calls: string[] = [];
  const allowUrl = (u: URL) => u.hostname === 'csrc.nist.gov';
  const fetchImpl = fakeFetch(
    {
      'https://csrc.nist.gov/doc.pdf': { status: 301, headers: { location: 'https://attacker.example/step' } },
      'https://attacker.example/step': { status: 302, headers: { location: 'https://csrc.nist.gov/final.pdf' } },
      'https://csrc.nist.gov/final.pdf': { status: 200, body: '%PDF-1.4' },
    },
    calls
  );
  await assert.rejects(
    safeOutboundFetch('https://csrc.nist.gov/doc.pdf', { allowUrl, fetchImpl, notAllowedMessage: 'off-list' }),
    /off-list/
  );
  assert.deepEqual(calls, ['https://csrc.nist.gov/doc.pdf'], 'the off-list hop was never requested');
});

test('allowed redirects are followed and the final URL is reported', async () => {
  const calls: string[] = [];
  const fetchImpl = fakeFetch(
    {
      'https://csrc.nist.gov/a': { status: 301, headers: { location: '/b' } },
      'https://csrc.nist.gov/b': { status: 200, headers: { 'content-type': 'application/pdf' }, body: 'ok' },
    },
    calls
  );
  const r = await safeOutboundFetch('https://csrc.nist.gov/a', { allowUrl: (u) => u.hostname === 'csrc.nist.gov', fetchImpl });
  assert.equal(r.finalUrl, 'https://csrc.nist.gov/b');
  assert.equal(new TextDecoder().decode(r.body), 'ok');
  assert.deepEqual(r.redirects, ['https://csrc.nist.gov/b']);
});

test('size limit and redirect limit are enforced', async () => {
  const big = fakeFetch({ 'https://example.com/big': { status: 200, body: 'x'.repeat(2048) } }, []);
  await assert.rejects(safeOutboundFetch('https://example.com/big', { fetchImpl: big, maxBytes: 1024 }), /larger than/);

  const loopRoutes: Record<string, FakeRoute> = {};
  for (let i = 0; i < 10; i++) loopRoutes[`https://example.com/${i}`] = { status: 302, headers: { location: `/${i + 1}` } };
  await assert.rejects(
    safeOutboundFetch('https://example.com/0', { fetchImpl: fakeFetch(loopRoutes, []), maxRedirects: 3 }),
    /Too many redirects/
  );
});
