// 1.0.7: InfoSec Feed folded into Feeds — Security pack (50+ HTTPS sources, CISA KEV, NVD),
// severity/exploit ranking, deduplication + 500-item cache, category chips + offline search,
// and background security alerts on Android via WorkManager.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CISA_KEV_URL,
  FEED_CATEGORIES,
  HOUR_MS,
  MAX_ITEMS,
  MAX_SECURITY_ALERTS_PER_CHECK,
  NVD_CVE_API_URL,
  RANK_BOOST_HOURS,
  SECURITY_PACK_SOURCES,
  alertKeyOf,
  canonicalItemUrl,
  compareRankedItems,
  dedupeAndRankItems,
  effectiveSeverity,
  evaluateSecurityAlerts,
  filterFeedItems,
  mergeFeedResults,
  parseCisaKev,
  parseNvdCves,
  rankScore,
  reconcileFeedSources,
} from '../src/lib/feeds.ts';
import type { FeedItem, FeedSettings, FeedSource } from '../src/lib/feeds.ts';
import { feedItemSpeech, tldrLabel } from '../src/components/FeedsView.tsx';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

const BASE_TIME = Date.UTC(2026, 4, 10, 12, 0, 0);

function makeItem(overrides: Partial<FeedItem> & { id: string }): FeedItem {
  return {
    feedId: 'sec:bleepingcomputer',
    feedTitle: 'BleepingComputer',
    title: `Item ${overrides.id}`,
    link: `https://example.com/${encodeURIComponent(overrides.id)}`,
    summary: 'Default security summary.',
    publishedAt: BASE_TIME,
    firstSeenAt: BASE_TIME,
    category: 'news',
    severity: 'INFO',
    ...overrides,
  };
}

test('Security pack ships 50+ HTTPS sources including CISA KEV and NVD, with no GitHub repos', () => {
  assert.ok(SECURITY_PACK_SOURCES.length >= 50, `expected >= 50 sources, got ${SECURITY_PACK_SOURCES.length}`);
  const ids = new Set<string>();
  const urls = new Set<string>();
  for (const s of SECURITY_PACK_SOURCES) {
    assert.ok(s.url.startsWith('https://'), `non-HTTPS URL in pack: ${s.url}`);
    assert.ok(!/^https:\/\/(www\.)?github\.com\//i.test(s.url), `GitHub URL should not be in pack: ${s.url}`);
    assert.ok(!ids.has(s.id), `duplicate pack id: ${s.id}`);
    assert.ok(!urls.has(s.url.toLowerCase()), `duplicate pack URL: ${s.url}`);
    ids.add(s.id);
    urls.add(s.url.toLowerCase());
  }
  const kev = SECURITY_PACK_SOURCES.find((s) => s.kind === 'cisa-kev');
  const nvd = SECURITY_PACK_SOURCES.find((s) => s.kind === 'nvd-cve');
  assert.equal(kev?.url, CISA_KEV_URL);
  assert.equal(nvd?.url, NVD_CVE_API_URL);
});

test('reconcileFeedSources preserves custom feeds, avoids duplicate URLs, and honors pack/per-source toggles', () => {
  const custom: FeedSource = { id: 'custom-1', url: 'https://custom.example.org/rss.xml', title: 'My Internal Blog', addedAt: 100 };
  const overlap: FeedSource = { id: 'user-krebs', url: 'https://krebsonsecurity.com/feed/', title: 'Krebs (user added)', addedAt: 200 };
  const settings: FeedSettings = {
    autoRefreshMinutes: 60,
    notifyNew: false,
    securityPackEnabled: true,
    disabledPackSourceIds: ['sec:nvd-cve'],
    securityAlertMode: 'off',
  };

  const merged = reconcileFeedSources([custom, overlap], settings);
  assert.ok(merged.some((s) => s.id === 'custom-1' && !s.pack));
  const krebsEntries = merged.filter((s) => s.url.toLowerCase().includes('krebsonsecurity.com/feed'));
  assert.equal(krebsEntries.length, 1, 'already-followed URL is not duplicated');
  const nvd = merged.find((s) => s.id === 'sec:nvd-cve');
  assert.equal(nvd?.enabled, false, 'individually disabled pack source stays disabled');
  const kev = merged.find((s) => s.id === 'sec:cisa-kev');
  assert.equal(kev?.enabled, true);

  const packOff = reconcileFeedSources(merged, { ...settings, securityPackEnabled: false });
  assert.ok(packOff.some((s) => s.id === 'custom-1'));
  assert.ok(packOff.every((s) => !s.pack), 'turning the Security pack off removes pack sources cleanly');
});

test('rankScore applies EXPLOITED +72h, CRITICAL +18h, HIGH +5h, GitHub -30h, and sorts undated last', () => {
  assert.equal(RANK_BOOST_HOURS.EXPLOITED, 72);
  assert.equal(RANK_BOOST_HOURS.CRITICAL, 18);
  assert.equal(RANK_BOOST_HOURS.HIGH, 5);
  assert.equal(RANK_BOOST_HOURS.GITHUB, -30);

  const infoNow = makeItem({ id: 'info', severity: 'INFO', publishedAt: BASE_TIME });
  const highOlder = makeItem({ id: 'high', severity: 'HIGH', publishedAt: BASE_TIME - 4 * HOUR_MS });
  const critOlder = makeItem({ id: 'crit', severity: 'CRITICAL', publishedAt: BASE_TIME - 15 * HOUR_MS });
  const kevOlder = makeItem({ id: 'kev', severity: 'EXPLOITED', exploited: true, publishedAt: BASE_TIME - 60 * HOUR_MS });
  const ghItem = makeItem({ id: 'gh', severity: 'INFO', link: 'https://github.com/org/repo/releases/tag/v1', publishedAt: BASE_TIME + 10 * HOUR_MS });
  const undatedExploited = makeItem({ id: 'undated', severity: 'EXPLOITED', exploited: true, publishedAt: 0 });

  assert.equal(rankScore(undatedExploited), -Infinity);
  assert.equal(rankScore(kevOlder), BASE_TIME + 12 * HOUR_MS);
  assert.equal(rankScore(critOlder), BASE_TIME + 3 * HOUR_MS);
  assert.equal(rankScore(highOlder), BASE_TIME + 1 * HOUR_MS);
  assert.equal(rankScore(ghItem), BASE_TIME - 20 * HOUR_MS);

  const sorted = [undatedExploited, ghItem, infoNow, highOlder, critOlder, kevOlder].sort(compareRankedItems);
  assert.deepEqual(sorted.map((i) => i.id), ['kev', 'crit', 'high', 'info', 'gh', 'undated']);
});

test('dedupeAndRankItems merges duplicate CVEs, canonical URLs, and titles while preserving TL;DR & read state', () => {
  const tldr = { lines: ['Patch immediately.'], by: 'offline' as const, source: 'feed' as const, at: BASE_TIME };
  const nvdItem = makeItem({
    id: 'sec:nvd-cve|CVE-2026-44444',
    feedId: 'sec:nvd-cve',
    feedTitle: 'NVD Recent Critical & High CVEs',
    title: 'CVE-2026-44444: Remote code execution in Gateway',
    link: 'https://nvd.nist.gov/vuln/detail/CVE-2026-44444',
    severity: 'CRITICAL',
    cvssScore: 9.8,
    cveIds: ['CVE-2026-44444'],
    publishedAt: BASE_TIME,
    read: true,
    tldr,
  });
  const kevItem = makeItem({
    id: 'sec:cisa-kev|CVE-2026-44444',
    feedId: 'sec:cisa-kev',
    feedTitle: 'CISA KEV (Known Exploited)',
    title: 'CVE-2026-44444: Gateway RCE',
    link: 'https://nvd.nist.gov/vuln/detail/CVE-2026-44444?utm_source=kev',
    severity: 'EXPLOITED',
    exploited: true,
    cveIds: ['CVE-2026-44444'],
    publishedAt: BASE_TIME - HOUR_MS,
  });
  const urlDupA = makeItem({ id: 'a1', title: 'Major Browser Zero-Day Patched Today', link: 'https://news.example.com/browser-0day?utm_campaign=rss&ref=home', publishedAt: BASE_TIME - 2 * HOUR_MS });
  const urlDupB = makeItem({ id: 'a2', title: 'Major Browser Zero-Day Patched Today (Copy)', link: 'https://news.example.com/browser-0day/', publishedAt: BASE_TIME - 3 * HOUR_MS });
  const titleDup = makeItem({ id: 'a3', title: 'major browser zero-day patched today!', link: 'https://syndicated.example.net/repost/1', publishedAt: BASE_TIME - 4 * HOUR_MS });

  assert.equal(canonicalItemUrl('https://news.example.com/browser-0day/?utm_source=feed#top'), 'news.example.com/browser-0day');

  const deduped = dedupeAndRankItems([nvdItem, kevItem, urlDupA, urlDupB, titleDup]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].cveIds?.[0], 'CVE-2026-44444');
  assert.equal(effectiveSeverity(deduped[0]), 'EXPLOITED', 'KEV wins severity over NVD');
  assert.equal(deduped[0].cvssScore, 9.8, 'merged CVE preserves CVSS score');
  assert.equal(deduped[0].read, true, 'merged CVE preserves read state');
  assert.deepEqual(deduped[0].tldr, tldr, 'merged CVE preserves existing TL;DR');
});

test('dedupeAndRankItems and mergeFeedResults cap offline cache at 500 items and keep top-ranked entries', () => {
  assert.equal(MAX_ITEMS, 500);
  const src: FeedSource = { id: 'sec:test', url: 'https://test.example/rss', title: 'Test Feed', addedAt: 0 };
  const many: FeedItem[] = Array.from({ length: 620 }, (_, i) =>
    makeItem({
      id: `sec:test|${i}`,
      feedId: src.id,
      feedTitle: src.title,
      title: `Unique Advisory #${i}`,
      link: `https://test.example/item/${i}`,
      publishedAt: BASE_TIME - i * 60_000,
    })
  );
  many[619] = { ...many[619], severity: 'EXPLOITED', exploited: true, cveIds: ['CVE-2026-99999'] };

  const merged = mergeFeedResults([src], [], [{ sourceId: src.id, fetchedAt: BASE_TIME, items: many }]);
  assert.equal(merged.items.length, 500);
  assert.equal(merged.items[0].id, 'sec:test|619', 'exploited item boosted to the top survives 500-item cap');
});

test('parseCisaKev parses CISA KEV JSON, marks EXPLOITED, extracts CVEs, and rejects invalid JSON', () => {
  const sample = JSON.stringify({
    title: 'CISA Catalog of Known Exploited Vulnerabilities',
    vulnerabilities: [
      {
        cveID: 'CVE-2026-10001',
        vendorProject: 'Acme',
        product: 'EdgeVPN',
        vulnerabilityName: 'Authentication Bypass',
        dateAdded: '2026-05-09',
        shortDescription: 'Acme EdgeVPN contains an authentication bypass exploited in the wild.',
        requiredAction: 'Apply vendor patch immediately.',
        dueDate: '2026-05-30',
        knownRansomwareCampaignUse: 'Known',
        notes: 'https://acme.example.com/advisories/2026-01 ; https://nvd.nist.gov/vuln/detail/CVE-2026-10001',
      },
      { cveID: 'CVE-2026-10002', vendorProject: 'Beta', product: 'Mail', vulnerabilityName: 'Command Injection', dateAdded: '', shortDescription: 'Undated entry test.' },
    ],
  });

  const parsed = parseCisaKev(sample, { id: 'sec:cisa-kev', title: 'CISA KEV (Known Exploited)' }, { now: BASE_TIME });
  assert.equal(parsed.items.length, 2);
  const first = parsed.items[0];
  assert.equal(first.id, 'sec:cisa-kev|CVE-2026-10001');
  assert.equal(first.severity, 'EXPLOITED');
  assert.equal(first.exploited, true);
  assert.equal(first.category, 'advisories');
  assert.deepEqual(first.cveIds, ['CVE-2026-10001']);
  assert.equal(first.link, 'https://acme.example.com/advisories/2026-01');
  assert.match(first.summary, /Known ransomware campaign use\./);
  assert.equal(first.publishedAt, Date.parse('2026-05-09T00:00:00Z'));

  const undated = parsed.items[1];
  assert.equal(undated.publishedAt, 0);
  assert.equal(undated.link, 'https://nvd.nist.gov/vuln/detail/CVE-2026-10002');

  assert.throws(() => parseCisaKev('not-json', { id: 'sec:cisa-kev', title: 'KEV' }), /valid JSON/);
});

test('parseNvdCves extracts CRITICAL and HIGH CVEs across CVSS v4.0/v3.1/v2 and skips MEDIUM/LOW', () => {
  const sample = JSON.stringify({
    vulnerabilities: [
      { cve: { id: 'CVE-2026-20001', published: '2026-05-10T08:00:00.000Z', descriptions: [{ lang: 'en', value: 'Critical heap overflow in Widget Server.' }], metrics: { cvssMetricV31: [{ cvssData: { baseScore: 9.8, baseSeverity: 'CRITICAL' } }] } } },
      { cve: { id: 'CVE-2026-20002', published: '2026-05-10T07:00:00.000Z', descriptions: [{ lang: 'en', value: 'High privilege escalation in Router OS.' }], metrics: { cvssMetricV40: [{ cvssData: { baseScore: 8.4, baseSeverity: 'HIGH' } }] } } },
      { cve: { id: 'CVE-2026-20003', published: '2026-05-10T06:00:00.000Z', descriptions: [{ lang: 'en', value: 'Medium XSS.' }], metrics: { cvssMetricV31: [{ cvssData: { baseScore: 5.3, baseSeverity: 'MEDIUM' } }] } } },
    ],
  });

  const parsed = parseNvdCves(sample, { id: 'sec:nvd-cve', title: 'NVD Recent Critical & High CVEs' }, { now: BASE_TIME });
  assert.equal(parsed.items.length, 2, 'MEDIUM CVE is filtered out');
  assert.equal(parsed.items[0].cveIds?.[0], 'CVE-2026-20001');
  assert.equal(parsed.items[0].severity, 'CRITICAL');
  assert.equal(parsed.items[0].cvssScore, 9.8);
  assert.equal(parsed.items[1].cveIds?.[0], 'CVE-2026-20002');
  assert.equal(parsed.items[1].severity, 'HIGH');
  assert.equal(parsed.items[1].cvssScore, 8.4);

  const critOnly = parseNvdCves(sample, { id: 'sec:nvd-cve', title: 'NVD' }, { minSeverity: 'CRITICAL', now: BASE_TIME });
  assert.equal(critOnly.items.length, 1);
  assert.equal(critOnly.items[0].cveIds?.[0], 'CVE-2026-20001');
  assert.throws(() => parseNvdCves('{"bad":true}', { id: 'sec:nvd-cve', title: 'NVD' }), /vulnerabilities/);
});

test('filterFeedItems supports all category chips combined with offline search over CVE, title, summary, source, and TL;DR', () => {
  assert.deepEqual(FEED_CATEGORIES.map((c) => c.label), ['All', 'Exploited', 'Vulnerabilities', 'Threat research', 'News', 'Advisories']);

  const items: FeedItem[] = [
    makeItem({ id: 'i-kev', feedId: 'sec:cisa-kev', feedTitle: 'CISA KEV (Known Exploited)', title: 'CVE-2026-30001: Ivanti Connect Secure RCE', summary: 'Actively exploited in enterprise appliances.', category: 'advisories', severity: 'EXPLOITED', exploited: true, cveIds: ['CVE-2026-30001'] }),
    makeItem({ id: 'i-vuln', feedId: 'sec:nvd-cve', feedTitle: 'NVD Recent Critical & High CVEs', title: 'CVE-2026-30002: OpenSSL buffer error', summary: 'Critical memory corruption.', category: 'vulnerabilities', severity: 'CRITICAL', cveIds: ['CVE-2026-30002'] }),
    makeItem({ id: 'i-research', feedId: 'sec:unit42', feedTitle: 'Unit 42', title: 'APT41 Supply-Chain Campaign', summary: 'Deep technical teardown.', category: 'threat-research', severity: 'INFO', tldr: { lines: ['Uses DLL sideloading against payroll servers.'], by: 'offline', source: 'article', at: BASE_TIME } }),
    makeItem({ id: 'i-news', feedId: 'sec:bleepingcomputer', feedTitle: 'BleepingComputer', title: 'Ransomware gang disrupts hospital network', summary: 'Incident response underway.', category: 'news', severity: 'HIGH' }),
  ];

  assert.deepEqual(filterFeedItems(items, { category: 'exploited' }).map((i) => i.id), ['i-kev']);
  assert.deepEqual(filterFeedItems(items, { category: 'vulnerabilities' }).map((i) => i.id), ['i-vuln']);
  assert.deepEqual(filterFeedItems(items, { category: 'threat-research' }).map((i) => i.id), ['i-research']);
  assert.deepEqual(filterFeedItems(items, { category: 'news' }).map((i) => i.id), ['i-news']);
  assert.deepEqual(filterFeedItems(items, { category: 'advisories' }).map((i) => i.id), ['i-kev']);

  assert.deepEqual(filterFeedItems(items, { category: 'exploited', query: 'CVE-2026-30001' }).map((i) => i.id), ['i-kev']);
  assert.deepEqual(filterFeedItems(items, { category: 'vulnerabilities', query: 'CVE-2026-30001' }).map((i) => i.id), []);
  assert.deepEqual(filterFeedItems(items, { category: 'threat-research', query: 'sideloading unit 42' }).map((i) => i.id), ['i-research']);
  assert.deepEqual(filterFeedItems(items, { category: 'all', query: 'openssl' }).map((i) => i.id), ['i-vuln']);
});

test('evaluateSecurityAlerts enforces modes, silent baseline on enable, max 5 per check, and exploited-first ordering', () => {
  assert.equal(MAX_SECURITY_ALERTS_PER_CHECK, 5);

  const candidates: FeedItem[] = [
    ...Array.from({ length: 4 }, (_, i) =>
      makeItem({ id: `crit-${i}`, title: `CVE-2026-5000${i}: Critical bug ${i}`, cveIds: [`CVE-2026-5000${i}`], severity: 'CRITICAL', publishedAt: BASE_TIME + i * 1000 })
    ),
    ...Array.from({ length: 3 }, (_, i) =>
      makeItem({ id: `kev-${i}`, title: `CVE-2026-6000${i}: Exploited bug ${i}`, cveIds: [`CVE-2026-6000${i}`], severity: 'EXPLOITED', exploited: true, publishedAt: BASE_TIME - (i + 1) * HOUR_MS })
    ),
    makeItem({ id: 'high-0', title: 'CVE-2026-70000: High bug', cveIds: ['CVE-2026-70000'], severity: 'HIGH', publishedAt: BASE_TIME + 50_000 }),
  ];

  assert.equal(evaluateSecurityAlerts('off', candidates, []).alerts.length, 0);

  const baseline = evaluateSecurityAlerts('kev_critical', candidates, [], { initializeOnly: true });
  assert.equal(baseline.alerts.length, 0);
  assert.equal(baseline.nextSeenIds.length, 7);

  const repeat = evaluateSecurityAlerts('kev_critical', candidates, baseline.nextSeenIds);
  assert.equal(repeat.alerts.length, 0);

  const kevOnly = evaluateSecurityAlerts('kev', candidates, []);
  assert.equal(kevOnly.alerts.length, 3);
  assert.ok(kevOnly.alerts.every((a) => effectiveSeverity(a) === 'EXPLOITED'));

  const both = evaluateSecurityAlerts('kev_critical', candidates, []);
  assert.equal(both.alerts.length, 5);
  assert.deepEqual(both.alerts.map((a) => effectiveSeverity(a)), ['EXPLOITED', 'EXPLOITED', 'EXPLOITED', 'CRITICAL', 'CRITICAL']);

  const critPrev = makeItem({ id: 'sec:nvd-cve|CVE-2026-88888', cveIds: ['CVE-2026-88888'], severity: 'CRITICAL' });
  const kevNow = makeItem({ id: 'sec:cisa-kev|CVE-2026-88888', cveIds: ['CVE-2026-88888'], severity: 'EXPLOITED', exploited: true });
  const escalated = evaluateSecurityAlerts('kev_critical', [kevNow], [alertKeyOf(critPrev)]);
  assert.equal(escalated.alerts.length, 1);
  assert.equal(escalated.alerts[0].id, kevNow.id);
});

test('TL;DR and Listen helpers remain intact in FeedsView', () => {
  assert.equal(feedItemSpeech({ title: 'Alert', summary: 'Details' }), 'Alert.\nDetails');
  const tldr = { lines: ['Line 1.', 'Line 2.'], by: 'offline' as const, source: 'feed' as const, at: 1 };
  assert.equal(feedItemSpeech({ title: 'Alert', summary: 'Details', tldr }), 'Alert.\nT L D R.\nLine 1.\nLine 2.');
  assert.equal(tldrLabel(tldr), "TL;DR · on this device, the article's own sentences, from the feed's summary");
});

test('Android background alert worker, plugin, and Gradle wiring meet 1.0.7 spec', () => {
  const worker = read('android/app/src/main/java/uk/cybertecpro/frameworkdistiller/SecurityAlertWorker.java');
  assert.match(worker, /extends Worker/);
  assert.match(worker, /INTERVAL_MINUTES = 30/);
  assert.match(worker, /MAX_ALERTS_PER_CHECK = 5/);
  assert.match(worker, /PeriodicWorkRequest/);
  assert.match(worker, /NetworkType\.CONNECTED/);
  assert.match(worker, /known_exploited_vulnerabilities\.json/);
  assert.match(worker, /services\.nvd\.nist\.gov\/rest\/json\/cves\/2\.0/);
  assert.match(worker, /"https"\.equalsIgnoreCase/);
  assert.match(worker, /KEY_BASELINE_NEEDED/);
  assert.match(worker, /INPUT_SEED_ONLY/);
  assert.match(worker, /AppNotifyPlugin\.postSecurityAlert/);

  const plugin = read('android/app/src/main/java/uk/cybertecpro/frameworkdistiller/AppNotifyPlugin.java');
  assert.match(plugin, /CHANNEL_ID = "study-alerts"/);
  assert.match(plugin, /configureSecurityAlerts/);
  assert.match(plugin, /consumePendingAlert/);
  assert.match(plugin, /handleOnNewIntent/);
  assert.match(plugin, /postSecurityAlert/);
  assert.match(plugin, /notifyListeners\("alertTap"/);

  const gradle = read('android/app/build.gradle');
  assert.match(gradle, /androidx\.work:work-runtime:2\.9\.1/);
  assert.match(gradle, /noCompress 'onnx', 'bin'/);

  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android\.permission\.INTERNET/);
  assert.match(manifest, /android\.permission\.POST_NOTIFICATIONS/);
  assert.match(manifest, /android:launchMode="singleTask"/);
});

test('FeedsView, SettingsView, and FaqView expose Security pack, search, chips, alerts, and battery FAQ', () => {
  const feedsView = read('src/components/FeedsView.tsx');
  assert.match(feedsView, /FEED_CATEGORIES/);
  assert.match(feedsView, /filterFeedItems/);
  assert.match(feedsView, /SEVERITY_BADGE/);
  assert.match(feedsView, /setSecurityPackEnabled/);
  assert.match(feedsView, /togglePackSource/);
  assert.match(feedsView, /setSecurityAlertMode/);
  assert.match(feedsView, /fd:open-feed-item/);

  const settingsView = read('src/components/SettingsView.tsx');
  assert.match(settingsView, /Security pack/);
  assert.match(settingsView, /Background security alerts/);
  assert.match(settingsView, /KEV only/);
  assert.match(settingsView, /KEV \+ critical/);

  const faqView = read('src/components/FaqView.tsx');
  assert.match(faqView, /background security alerts/i);
  assert.match(faqView, /30 minutes/i);
  assert.match(faqView, /battery/i);
  assert.match(faqView, /screen off/i);
});
