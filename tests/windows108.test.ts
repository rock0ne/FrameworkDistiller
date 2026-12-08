// 1.0.8: Windows additions â€” tray, background security alerts, media keys, no throttling.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  configureDesktopAlerts,
  consumeDesktopAlertTap,
  deliverDesktopAlertTap,
  runDesktopAlertCheck,
  subscribeDesktopAlertTap,
  type DesktopAlertDeps,
} from '../src/lib/desktopAlerts.ts';
import { createMediaSessionBridge, createPhonePlayback, type MediaSessionLike } from '../src/lib/phonePlayback.ts';
import type { FeedItem } from '../src/lib/feeds.ts';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

const kevItem = (cve: string): FeedItem =>
  ({
    id: `kev-${cve}`,
    feedId: 'sec:cisa-kev',
    feedTitle: 'CISA KEV',
    title: `${cve} exploited`,
    link: `https://nvd.nist.gov/vuln/detail/${cve}`,
    summary: '',
    publishedAt: 1,
    cveIds: [cve],
    exploited: true,
    severity: 'EXPLOITED',
  }) as unknown as FeedItem;

function deps(over: Partial<DesktopAlertDeps>, kev: FeedItem[], storage = memStorage()) {
  const notified: FeedItem[] = [];
  const fetched: string[] = [];
  const d: DesktopAlertDeps = {
    mode: () => 'kev',
    online: () => true,
    fetchFeed: async (f) => {
      fetched.push(f.kind as string);
      return { items: f.kind === 'cisa-kev' ? kev : [] };
    },
    notify: (i) => notified.push(i),
    storage,
    ...over,
  };
  return { d, notified, fetched, storage };
}

test('windows alerts: turning on marks current KEV items as seen, then only new ones alert', async () => {
  const storage = memStorage();
  configureDesktopAlerts('kev', [], storage);
  const first = deps({}, [kevItem('CVE-2026-0001'), kevItem('CVE-2026-0002')], storage);
  assert.deepEqual(await runDesktopAlertCheck(first.d), []);
  assert.equal(first.notified.length, 0, 'old items never fire');

  const second = deps({}, [kevItem('CVE-2026-0001'), kevItem('CVE-2026-0002'), kevItem('CVE-2026-0003')], storage);
  const alerts = await runDesktopAlertCheck(second.d);
  assert.deepEqual(alerts.map((a) => a.cveIds?.[0]), ['CVE-2026-0003']);
  assert.equal(second.notified.length, 1);

  const third = deps({}, [kevItem('CVE-2026-0003')], storage);
  assert.equal((await runDesktopAlertCheck(third.d)).length, 0, 'an item alerts once');
});

test('windows alerts: at most 5 per check', async () => {
  const storage = memStorage();
  configureDesktopAlerts('kev', [], storage);
  await runDesktopAlertCheck(deps({}, [kevItem('CVE-2026-1000')], storage).d);
  const many = Array.from({ length: 9 }, (_, i) => kevItem(`CVE-2026-20${10 + i}`));
  assert.equal((await runDesktopAlertCheck(deps({}, many, storage).d)).length, 5);
});

test('windows alerts: off, offline, or a failed download does nothing', async () => {
  const storage = memStorage();
  configureDesktopAlerts('kev', [], storage);
  const off = deps({ mode: () => 'off' }, [kevItem('CVE-2026-3000')], storage);
  assert.deepEqual(await runDesktopAlertCheck(off.d), []);
  assert.deepEqual(off.fetched, []);
  const offline = deps({ online: () => false }, [kevItem('CVE-2026-3000')], storage);
  assert.deepEqual(await runDesktopAlertCheck(offline.d), []);
  assert.deepEqual(offline.fetched, []);
  const failing = deps({ fetchFeed: async () => { throw new Error('down'); } }, [], storage);
  assert.deepEqual(await runDesktopAlertCheck(failing.d), []);
  assert.equal(storage.getItem('fd.desktopAlerts.baselineNeeded'), '1', 'a failed check does not use up the silent first run');
});

test('windows alerts: KEV + critical also asks NVD; KEV only does not', async () => {
  const a = deps({}, [kevItem('CVE-2026-4000')]);
  await runDesktopAlertCheck(a.d);
  assert.deepEqual(a.fetched, ['cisa-kev']);
  const b = deps({ mode: () => 'kev_critical' }, [kevItem('CVE-2026-4000')]);
  await runDesktopAlertCheck(b.d);
  assert.deepEqual(b.fetched, ['cisa-kev', 'nvd-cve']);
});

test('windows alerts: a click opens Feeds now, or waits until Feeds opens', () => {
  const opened: unknown[] = [];
  (globalThis as { window?: unknown }).window = { dispatchEvent: (e: unknown) => opened.push(e) };
  (globalThis as { CustomEvent?: unknown }).CustomEvent ??= class { constructor(public type: string, public init?: unknown) {} };
  deliverDesktopAlertTap({ cveId: 'CVE-1' });
  assert.equal(opened.length, 1);
  assert.deepEqual(consumeDesktopAlertTap(), { cveId: 'CVE-1' });
  assert.equal(consumeDesktopAlertTap(), null);

  const got: unknown[] = [];
  const off = subscribeDesktopAlertTap((t) => got.push(t));
  deliverDesktopAlertTap({ cveId: 'CVE-2' });
  off();
  assert.deepEqual(got, [{ cveId: 'CVE-2' }]);
  assert.equal(consumeDesktopAlertTap(), null, 'a delivered click is not delivered twice');
  delete (globalThis as { window?: unknown }).window;
});

test('media keys: Windows media buttons reach the player that is reading', async () => {
  const handlers = new Map<string, () => void>();
  const session: MediaSessionLike = {
    metadata: null,
    playbackState: 'none',
    setActionHandler: (a, h) => void (h ? handlers.set(a, h) : handlers.delete(a)),
  };
  const pb = createPhonePlayback(createMediaSessionBridge(session, (o) => o));
  const calls: string[] = [];
  pb.register('listen', { play: () => calls.push('play'), pause: () => calls.push('pause'), next: () => calls.push('next'), previous: () => calls.push('prev') });
  pb.report('listen', 'playing', 'Book', 'Part 1 of 3');
  await Promise.resolve();
  assert.equal(session.playbackState, 'playing');
  assert.deepEqual(session.metadata, { title: 'Book', artist: 'Part 1 of 3', album: 'Framework Distiller' });
  for (const a of ['pause', 'play', 'nexttrack', 'previoustrack']) handlers.get(a)!();
  assert.deepEqual(calls, ['pause', 'play', 'next', 'prev']);

  pb.toggle();
  assert.equal(calls.at(-1), 'pause', 'tray toggle pauses while playing');
  pb.report('listen', 'paused', 'Book', 'Part 1 of 3');
  pb.toggle();
  assert.equal(calls.at(-1), 'play', 'and resumes when paused');
  pb.report('listen', 'stopped', '');
  await Promise.resolve();
  assert.equal(session.playbackState, 'none');
  assert.equal(session.metadata, null);
});

test('windows shell: tray, close hides, quit really quits, no background throttling', () => {
  const main = read('desktop/src/main.mjs');
  assert.match(main, /new Tray\(/);
  assert.match(main, /mainWindow\.on\('close', \(event\) => \{\s*if \(quitting\) return;\s*event\.preventDefault\(\);\s*mainWindow\.hide\(\);/);
  assert.match(main, /backgroundThrottling: false/);
  assert.match(main, /label: 'Quit'.*click: \(\) => quitApp\(\)/);
  assert.match(main, /ipcMain\.handle\('app:show'/);
  const preload = read('desktop/src/app-preload.cjs');
  assert.match(preload, /showWindow: \(\) => ipcRenderer\.invoke\('app:show'\)/);
  assert.match(preload, /media:toggle/);
  const app = read('src/App.tsx');
  assert.match(app, /runDesktopAlertCheck\(/);
  assert.match(app, /DESKTOP_ALERT_INTERVAL_MS/);
});
