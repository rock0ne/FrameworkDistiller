// 1.1.1: the Solution button on CVE feed items.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  buildCveSolution,
  cveIdOf,
  kevActionOf,
  offlineSolution,
  parseNvdDetail,
  solutionText,
  gatherCveFacts,
} from '../src/lib/cveSolution.ts';
import { toSyncItems, fromSyncItems } from '../src/lib/sync/records.ts';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

const NVD = JSON.stringify({
  vulnerabilities: [
    {
      cve: {
        id: 'CVE-2026-1234',
        descriptions: [
          { lang: 'es', value: 'no' },
          { lang: 'en', value: 'A path traversal in Acme Gateway lets a remote attacker read files.' },
        ],
        weaknesses: [{ description: [{ lang: 'en', value: 'CWE-22' }, { lang: 'en', value: 'NVD-CWE-Other' }] }],
        metrics: { cvssMetricV31: [{ cvssData: { baseScore: 9.8, baseSeverity: 'CRITICAL', vectorString: 'CVSS:3.1/AV:N' } }] },
        references: [
          { url: 'https://example.com/blog', tags: ['Third Party Advisory'] },
          { url: 'https://acme.example/advisory', tags: ['Vendor Advisory'] },
          { url: 'https://acme.example/patch', tags: ['Patch'] },
          { url: 'http://insecure.example/x', tags: ['Patch'] },
        ],
        configurations: [
          {
            nodes: [
              {
                cpeMatch: [
                  { vulnerable: true, criteria: 'cpe:2.3:a:acme:gateway:*:*:*:*:*:*:*:*', versionStartIncluding: '2.0', versionEndExcluding: '2.4.1' },
                  { vulnerable: true, criteria: 'cpe:2.3:a:acme:edge_agent:*:*:*:*:*:*:*:*', versionEndIncluding: '1.9' },
                  { vulnerable: true, criteria: 'cpe:2.3:a:acme:legacy:3.0:*:*:*:*:*:*:*' },
                  { vulnerable: false, criteria: 'cpe:2.3:o:linux:linux_kernel:*:*:*:*:*:*:*:*', versionEndExcluding: '6.1' },
                ],
              },
            ],
          },
        ],
      },
    },
  ],
});

const kevItem = {
  id: 'sec:cisa-kev|CVE-2026-1234',
  title: 'CVE-2026-1234: Acme Gateway — Path Traversal',
  summary: 'Acme Gateway contains a path traversal. Action: Apply mitigations per vendor instructions or discontinue use. (Due 2026-12-20) Known ransomware campaign use.',
  link: 'https://acme.example/advisory',
  cveIds: ['CVE-2026-1234'],
  exploited: true,
};

test('cve: reads the CVE ID, and CISA KEV required action', () => {
  assert.equal(cveIdOf({ title: 'Patch now: cve-2025-0001 in X', cveIds: undefined }), 'CVE-2025-0001');
  assert.equal(cveIdOf({ title: 'No id here', cveIds: undefined }), null);
  assert.equal(kevActionOf(kevItem.summary), 'Apply mitigations per vendor instructions or discontinue use. (Due 2026-12-20)');
  assert.equal(kevActionOf('Nothing to do'), undefined);
  assert.equal(
    kevActionOf('X. Action: Apply mitigations per vendor instructions. Follow BOD 26-04 guidance (see Notes) and the Foll'),
    'Apply mitigations per vendor instructions. Follow BOD 26-04 guidance (see Notes)… (full text in the CISA KEV entry)',
    'an action cut off by the 600-character limit ends at a full sentence',
  );
});

test('cve: NVD record gives fixed versions, weakness, score and ranked https references', () => {
  const d = parseNvdDetail(NVD);
  assert.equal(d.description, 'A path traversal in Acme Gateway lets a remote attacker read files.');
  assert.deepEqual(d.weaknesses, ['CWE-22']);
  assert.equal(d.cvss?.score, 9.8);
  assert.deepEqual(d.affected, [
    'acme gateway: affected from 2.0 before 2.4.1; fixed in 2.4.1',
    'acme edge agent: affected up to and including 1.9; update to a later version',
    'acme legacy 3.0: affected',
  ]);
  assert.deepEqual(d.references.map((r) => r.label), ['Patch', 'Vendor Advisory', 'Third Party Advisory']);
  assert.ok(d.references.every((r) => r.url.startsWith('https://')));
});

test('cve: offline solution is built from the facts only, with CISA action first', async () => {
  const facts = await gatherCveFacts(kevItem, { online: true, fetchText: async () => NVD });
  const s = offlineSolution(facts, 5);
  assert.equal(s.by, 'offline');
  assert.equal(s.id, 'CVE-2026-1234');
  assert.match(s.actions[0], /^CISA required action: Apply mitigations/);
  assert.ok(s.actions.some((a) => /known to be exploited/.test(a)));
  assert.equal(s.fixedVersions.length, 3);
  assert.match(s.summary, /CVSS 9\.8 \(CRITICAL\)/);
  assert.match(s.summary, /Used in ransomware campaigns/);
  const labels = s.references.map((r) => r.label);
  assert.ok(labels.includes('NVD record') && labels.includes('CISA KEV entry'));
});

test('cve: without NVD (offline or unreachable) it still gives a solution from the feed item', async () => {
  const off = await buildCveSolution(kevItem, { online: false, useAi: true, now: 1 });
  assert.equal(off.by, 'offline');
  assert.match(off.note!, /Offline/);
  assert.match(off.actions[0], /CISA required action/);
  const down = await buildCveSolution(kevItem, { online: true, useAi: false, fetchText: async () => { throw new Error('429'); }, now: 1 });
  assert.equal(down.by, 'offline');
  assert.equal(down.note, undefined);
  assert.equal(down.fixedVersions.length, 0);
});

test('cve: AI writes the steps, but references always come from NVD/CISA', async () => {
  let sent: { facts?: { cveId?: string; references?: string[] } } = {};
  const fetchImpl = (async (_u: string, init?: RequestInit) => {
    sent = JSON.parse(String(init?.body));
    return new Response(
      JSON.stringify({
        summary: 'AI summary.',
        actions: ['Upgrade Acme Gateway to 2.4.1', ''],
        fixed_versions: ['Acme Gateway 2.4.1'],
        workarounds: ['Block /../ in the WAF'],
        detection: ['Search logs for ../ sequences'],
        references: [{ url: 'https://made-up.example', label: 'fake' }],
      }),
      { status: 200 },
    );
  }) as typeof fetch;
  const s = await buildCveSolution(kevItem, { online: true, useAi: true, fetchText: async () => NVD, fetchImpl, now: 1 });
  assert.equal(s.by, 'ai');
  assert.deepEqual(s.actions, ['Upgrade Acme Gateway to 2.4.1']);
  assert.deepEqual(s.workarounds, ['Block /../ in the WAF']);
  assert.ok(!s.references.some((r) => r.url.includes('made-up')), 'no AI links');
  assert.ok(s.references.some((r) => r.url === 'https://acme.example/patch'));
  assert.match(s.note!, /Check the vendor advisory/);
  assert.equal(sent.facts?.cveId, 'CVE-2026-1234');
  assert.ok(sent.facts?.references?.some((r) => r.includes('acme.example/patch')), 'the AI is given the real references');
});

test('cve: when the AI fails or has no key, the solution comes from the record and says why', async () => {
  const failing = (async () => new Response(JSON.stringify({ error: 'No API key.' }), { status: 401 })) as typeof fetch;
  const s = await buildCveSolution(kevItem, { online: true, useAi: true, fetchText: async () => NVD, fetchImpl: failing, now: 1 });
  assert.equal(s.by, 'offline');
  assert.match(s.note!, /AI unavailable: No API key\. Built from the CVE record instead\./);
  const errorWithSteps = (async () => new Response(JSON.stringify({ actions: ['half-written step'], error: 'Upstream timeout' }), { status: 502 })) as typeof fetch;
  const e = await buildCveSolution(kevItem, { online: true, useAi: true, fetchText: async () => NVD, fetchImpl: errorWithSteps });
  assert.equal(e.by, 'offline', 'an error response is never used, even with steps in it');
  const empty = (async () => new Response(JSON.stringify({ actions: [] }), { status: 200 })) as typeof fetch;
  assert.equal((await buildCveSolution(kevItem, { online: true, useAi: true, fetchText: async () => NVD, fetchImpl: empty })).by, 'offline');
  await assert.rejects(buildCveSolution({ ...kevItem, title: 'no id', cveIds: [] }, { online: false, useAi: false }), /no CVE ID/);
});

test('cve: saved solutions travel with sync and can be searched as text', async () => {
  const s = offlineSolution(await gatherCveFacts(kevItem, { online: true, fetchText: async () => NVD }), 1);
  const snap = { documents: [], nodes: [], edges: [], flashcards: [], quizzes: [], mistakes: [], selfRegLogs: [], distractionChains: [], diagnostic: null };
  const data = { snapshot: { ...snap, cveSolutions: [s] } as never, feedSettings: null, feedSources: null };
  const items = toSyncItems(data);
  assert.ok(items.some((i) => i.col === 'cveSolutions' && i.id === 'CVE-2026-1234'));
  const back = fromSyncItems(items, { ...data, snapshot: { ...snap, cveSolutions: [] } as never });
  assert.equal(back.snapshot.cveSolutions?.[0].cveId, 'CVE-2026-1234');
  assert.match(solutionText(s), /Fixed versions:\n- acme gateway/);
});

test('cve: wired in — server route, Feeds button, quiet key errors on Android, App state', () => {
  const server = read('server.ts');
  assert.match(server, /app\.post\('\/api\/cve\/solution'/);
  assert.match(server, /Never invent version numbers, product names or URLs/);
  const view = read('src/components/FeedsView.tsx');
  assert.match(view, /'Finding the fix…' : solutionByCve\.has\(cveIdOf\(item\)!\) \? 'Redo solution' : 'Solution'/);
  assert.match(view, /Saved solutions \(\{solutions\.length\}\)/);
  assert.match(read('mobile/bootstrap.ts'), /url\.pathname === '\/api\/cve\/solution'/);
  const app = read('src/App.tsx');
  assert.match(app, /setCveSolutions\(snap\.cveSolutions \?\? \[\]\)/);
  assert.match(app, /cveSolutions,\n\s+diagnostic,\n\s+\};/);
});
