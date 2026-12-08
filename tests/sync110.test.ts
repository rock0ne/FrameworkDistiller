// 1.1.0: cloud sync through a private GitHub repo, encrypted on the device.
// Two "devices" sync through an in-memory stand-in for the GitHub repo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { connectSync, disconnectSync, loadClashes, loadSyncConfig, runSync, HEADER_PATH, type SyncDeps } from '../src/lib/sync/cloudSync.ts';
import { GitHubError, parseRepoName, type FileChange } from '../src/lib/sync/github.ts';
import { decryptText, createRepoHeader, unlockRepo } from '../src/lib/sync/crypto.ts';
import type { SyncedData } from '../src/lib/sync/records.ts';
import { mergeSyncedFeedSources, syncableFeedSources } from '../src/hooks/useCloudSync.ts';
import type { AppDatabaseSnapshot } from '../src/types.ts';
import type { FeedSettings, FeedSource } from '../src/lib/feeds.ts';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const PASS = 'correct horse battery staple';
const hash = async (t: string) => createHash('sha256').update(t).digest('hex');

// ---------- an in-memory GitHub repo ----------
function fakeRepo(opts: { isPrivate?: boolean } = {}) {
  let n = 0;
  const commits = new Map<string, Map<string, { sha: string; content: string }>>();
  const state = { head: null as string | null, failNextRef: false, commitCalls: 0 };
  const blobs = new Map<string, string>();
  const client = {
    async info() {
      return { fullName: 'me/fd-sync', private: opts.isPrivate ?? true, defaultBranch: 'main', canWrite: true };
    },
    async head() {
      return state.head;
    },
    async files(sha: string) {
      return new Map([...(commits.get(sha) ?? new Map())].map(([p, f]) => [p, f.sha]));
    },
    async blob(sha: string) {
      return blobs.get(sha)!;
    },
    async createFirstFile(path: string, content: string) {
      const sha = `b${++n}`;
      blobs.set(sha, content);
      const c = `c${++n}`;
      commits.set(c, new Map([[path, { sha, content }]]));
      state.head = c;
      return c;
    },
    async commit(_branch: string, parent: string, changes: FileChange[]) {
      state.commitCalls++;
      if (state.failNextRef) {
        state.failNextRef = false;
        throw new GitHubError('Another device synced at the same moment.', 409);
      }
      if (parent !== state.head) throw new GitHubError('not fast-forward', 409);
      const files = new Map(commits.get(parent));
      const written = new Map<string, string>();
      for (const ch of changes) {
        if (ch.content === null) files.delete(ch.path);
        else {
          const sha = `b${++n}`;
          blobs.set(sha, ch.content);
          files.set(ch.path, { sha, content: ch.content });
          written.set(ch.path, sha);
        }
      }
      const c = `c${++n}`;
      commits.set(c, files);
      state.head = c;
      return { sha: c, blobs: written };
    },
  };
  const current = () => commits.get(state.head!) ?? new Map();
  return { client, state, current };
}

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}
function memSecrets() {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => void m.set(k, v), remove: async (k: string) => void m.delete(k), where: 'test', m };
}

let clock = 1_000_000;
function device(repo: ReturnType<typeof fakeRepo>) {
  const deps: SyncDeps = { storage: memStorage(), secrets: memSecrets(), makeClient: () => repo.client, hash, now: () => clock };
  return deps;
}

const doc = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id,
  title,
  shortCode: id.toUpperCase(),
  sections: [
    { id: `${id}-1`, index: 0, title: 'One', refLabel: 'Chapter 1', content: `${title} chapter one full text.` },
    { id: `${id}-2`, index: 1, title: 'Two', refLabel: 'Chapter 2', content: `${title} chapter two full text.` },
  ],
  qaHistory: [],
  ...extra,
});

function library(over: Partial<AppDatabaseSnapshot> = {}): SyncedData {
  return {
    snapshot: {
      version: 2,
      exportedAt: 0,
      documents: [],
      nodes: [],
      edges: [],
      flashcards: [],
      quizzes: [],
      mistakes: [],
      selfRegLogs: [],
      distractionChains: [],
      diagnostic: null,
      ...over,
    } as unknown as AppDatabaseSnapshot,
    feedSettings: null,
    feedSources: null,
  };
}

async function sync(deps: SyncDeps, data: { v: SyncedData }, modifiedAt = clock) {
  const r = await runSync(() => data.v, modifiedAt, () => data.v, deps);
  if (r.data) data.v = r.data;
  return r;
}

test('sync: a book added on Windows arrives on the phone with its full text and reading place', async () => {
  const repo = fakeRepo();
  const pc = device(repo);
  const phone = device(repo);
  const r1 = await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'PC' }, pc);
  assert.equal(r1.created, true);
  const pcData = { v: library({ documents: [doc('nist', 'NIST CSF', { readerPosition: { sectionIndex: 1, sentenceIndex: 4 } })] as never, flashcards: [{ id: 'f1', front: 'Q', back: 'A' }] as never }) };
  await sync(pc, pcData);

  assert.equal((await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'Phone' }, phone)).created, false);
  const phoneData = { v: library() };
  const r = await sync(phone, phoneData);
  assert.ok(r.downloaded > 0);
  const got = phoneData.v.snapshot.documents[0] as unknown as ReturnType<typeof doc> & { readerPosition: unknown };
  assert.equal(got.title, 'NIST CSF');
  assert.equal(got.sections.length, 2);
  assert.equal(got.sections[1].content, 'NIST CSF chapter two full text.');
  assert.deepEqual(got.readerPosition, { sectionIndex: 1, sentenceIndex: 4 });
  assert.equal(phoneData.v.snapshot.flashcards.length, 1);
});

test('sync: moving through a book uploads only the reading place, not the book again', async () => {
  const repo = fakeRepo();
  const pc = device(repo);
  const phone = device(repo);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'PC' }, pc);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'Phone' }, phone);
  const pcData = { v: library({ documents: [doc('a', 'Book A', { readerPosition: { sectionIndex: 0 } })] as never }) };
  await sync(pc, pcData);
  const phoneData = { v: library() };
  await sync(phone, phoneData);

  clock += 1000;
  const moved = { ...phoneData.v.snapshot.documents[0], readerPosition: { sectionIndex: 1 } };
  phoneData.v = { ...phoneData.v, snapshot: { ...phoneData.v.snapshot, documents: [moved] as never } };
  const up = await sync(phone, phoneData);
  assert.equal(up.uploaded, 1, 'one small file');
  const changed = [...repo.current().keys()].filter((p) => p.startsWith('data/d/'));
  assert.equal(changed.length, 1);

  const back = await sync(pc, pcData);
  assert.ok(back.downloaded >= 1);
  assert.deepEqual((pcData.v.snapshot.documents[0] as { readerPosition?: unknown }).readerPosition, { sectionIndex: 1 });
  assert.equal((await sync(pc, pcData)).uploaded, 0, 'nothing more to send');
});

test('sync: deleting on one device deletes on the other', async () => {
  const repo = fakeRepo();
  const pc = device(repo);
  const phone = device(repo);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'PC' }, pc);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'Phone' }, phone);
  const pcData = { v: library({ flashcards: [{ id: 'f1', front: 'one' }, { id: 'f2', front: 'two' }] as never }) };
  await sync(pc, pcData);
  const phoneData = { v: library() };
  await sync(phone, phoneData);
  assert.equal(phoneData.v.snapshot.flashcards.length, 2);

  phoneData.v = { ...phoneData.v, snapshot: { ...phoneData.v.snapshot, flashcards: phoneData.v.snapshot.flashcards.filter((f) => f.id !== 'f1') } };
  await sync(phone, phoneData);
  await sync(pc, pcData);
  assert.deepEqual(pcData.v.snapshot.flashcards.map((f) => f.id), ['f2']);
});

test('sync: changed on both devices, the newer change is kept and the other is listed as a clash', async () => {
  const repo = fakeRepo();
  const pc = device(repo);
  const phone = device(repo);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'PC' }, pc);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'Phone' }, phone);
  const pcData = { v: library({ flashcards: [{ id: 'f1', front: 'original' }] as never }) };
  await sync(pc, pcData);
  const phoneData = { v: library() };
  await sync(phone, phoneData);

  const edit = (d: { v: SyncedData }, front: string) =>
    (d.v = { ...d.v, snapshot: { ...d.v.snapshot, flashcards: [{ id: 'f1', front }] as never } });
  edit(pcData, 'PC edit');
  edit(phoneData, 'phone edit (newer)');
  clock += 1000;
  await sync(pc, pcData, clock - 500);
  await sync(phone, phoneData, clock);
  assert.equal((phoneData.v.snapshot.flashcards[0] as { front: string }).front, 'phone edit (newer)');
  const clashes = loadClashes(phone);
  assert.equal(clashes.length, 1);
  assert.equal(clashes[0].kept, 'this device');
  assert.deepEqual(clashes[0].other, { id: 'f1', front: 'PC edit' });
  await sync(pc, pcData);
  assert.equal((pcData.v.snapshot.flashcards[0] as { front: string }).front, 'phone edit (newer)');

  // And the other way: an older local edit loses to the repo's newer one.
  edit(pcData, 'old PC edit');
  edit(phoneData, 'newest phone edit');
  clock += 1000;
  await sync(phone, phoneData, clock);
  await sync(pc, pcData, clock - 900);
  assert.equal((pcData.v.snapshot.flashcards[0] as { front: string }).front, 'newest phone edit');
  assert.equal(loadClashes(pc)[0].kept, 'other device');
});

test("sync: a device's first sync keeps the repo's copy of items both sides have", async () => {
  const repo = fakeRepo();
  const pc = device(repo);
  const phone = device(repo);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'PC' }, pc);
  const pcData = { v: library({ documents: [doc('seed', 'Seed book', { readerPosition: { sectionIndex: 1 } })] as never }) };
  await sync(pc, pcData);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'Phone' }, phone);
  const phoneData = { v: library({ documents: [doc('seed', 'Seed book', { readerPosition: { sectionIndex: 0 } })] as never }) };
  await sync(phone, phoneData, clock + 99_999);
  assert.deepEqual((phoneData.v.snapshot.documents[0] as { readerPosition?: unknown }).readerPosition, { sectionIndex: 1 });
});

test('sync: GitHub only ever holds encrypted data, and file names do not show titles or ids', async () => {
  const repo = fakeRepo();
  const pc = device(repo);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'PC' }, pc);
  const pcData = { v: library({ documents: [doc('secret-doc', 'Incident at Contoso')] as never, flashcards: [{ id: 'f1', front: 'CVE-2026-9999 on prod-db-01' }] as never }) };
  await sync(pc, pcData);
  for (const [path, f] of repo.current()) {
    assert.ok(!/Contoso|prod-db|secret-doc|f1\b/.test(path + f.content), `leak in ${path}`);
    if (path === HEADER_PATH) continue;
    assert.match(path, /^data\/(d\/[0-9a-f]{32}|[a-zA-Z]+\/[0-9a-f])\.enc$/);
  }
  const header = JSON.parse(repo.current().get(HEADER_PATH)!.content);
  const key = await unlockRepo(header, PASS);
  const docFile = [...repo.current()].find(([p]) => p.startsWith('data/d/'))![1].content;
  assert.match(await decryptText(key!, JSON.parse(docFile)), /Incident at Contoso/);
  assert.equal(await unlockRepo(header, 'wrong passphrase!!'), null);
});

test('sync: connect refuses a public repo, a short passphrase, and a wrong passphrase', async () => {
  await assert.rejects(connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'x' }, device(fakeRepo({ isPrivate: false }))), /public/);
  const repo = fakeRepo();
  await assert.rejects(connectSync({ repo: 'me/fd-sync', token: 't', passphrase: 'short', device: 'x' }, device(repo)), /12 characters/);
  await assert.rejects(connectSync({ repo: 'not a repo', token: 't', passphrase: PASS, device: 'x' }, device(repo)), /owner\/name/);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'PC' }, device(repo));
  const other = device(repo);
  await assert.rejects(connectSync({ repo: 'me/fd-sync', token: 't', passphrase: 'a different passphrase', device: 'x' }, other), /does not match/);
  assert.equal(loadSyncConfig(other), null, 'nothing saved after a failed connect');
  assert.equal(parseRepoName('https://github.com/me/fd-sync.git'), 'me/fd-sync');
});

test('sync: the token and passphrase go to the secure store, never to plain storage', async () => {
  const repo = fakeRepo();
  const d = device(repo);
  await connectSync({ repo: 'me/fd-sync', token: 'github_pat_SECRET', passphrase: PASS, device: 'PC' }, d);
  const plain = [...(d.storage as ReturnType<typeof memStorage>).m.values()].join(' ');
  assert.ok(!plain.includes('github_pat_SECRET') && !plain.includes(PASS));
  assert.equal(await d.secrets.get('fd.sync.token'), 'github_pat_SECRET');
  await disconnectSync(d);
  assert.equal(await d.secrets.get('fd.sync.token'), null);
  assert.equal(loadSyncConfig(d), null);
});

test('sync: edits made while a sync runs are kept, and another device committing first is handled', async () => {
  const repo = fakeRepo();
  const pc = device(repo);
  const phone = device(repo);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'PC' }, pc);
  await connectSync({ repo: 'me/fd-sync', token: 't', passphrase: PASS, device: 'Phone' }, phone);
  await sync(pc, { v: library({ flashcards: [{ id: 'f1', front: 'from pc' }] as never }) });

  const start = library();
  const during = library({ flashcards: [{ id: 'mine', front: 'added during sync' }] as never });
  const r = await runSync(() => start, clock, () => during, phone);
  const ids = r.data!.snapshot.flashcards.map((f) => f.id).sort();
  assert.deepEqual(ids, ['f1', 'mine']);

  repo.state.failNextRef = true;
  const before = repo.state.commitCalls;
  await sync(phone, { v: r.data! });
  assert.equal(repo.state.commitCalls, before + 2, 'retried once after the clash with another device');
});

test('sync: feeds sync your own sources without the refresh times', () => {
  const sources = [
    { id: 'my', url: 'https://x/rss', title: 'Mine', addedAt: 1, lastFetchedAt: 5, lastError: 'e' },
    { id: 'sec:cisa-kev', url: 'https://cisa', title: 'KEV', addedAt: 1, pack: 'security', lastFetchedAt: 9 },
  ] as FeedSource[];
  const s = syncableFeedSources(sources);
  assert.deepEqual(s.map((x) => x.id), ['my']);
  assert.ok(!('lastFetchedAt' in s[0]));
  const merged = mergeSyncedFeedSources(sources, [{ id: 'my', url: 'https://x/rss', title: 'Renamed', addedAt: 1 }] as FeedSource[], {
    securityPackEnabled: false,
    disabledPackSourceIds: [],
  } as unknown as FeedSettings);
  const mine = merged.find((x) => x.id === 'my')!;
  assert.equal(mine.title, 'Renamed');
  assert.equal(mine.lastFetchedAt, 5, 'this device keeps its own refresh time');
});

test('sync is wired in: Settings section, app hook, Windows secure store', () => {
  assert.match(read('src/components/SettingsView.tsx'), /<SyncSettings \/>/);
  assert.match(read('src/App.tsx'), /useCloudSync\(\{/);
  const main = read('desktop/src/main.mjs');
  assert.match(main, /SECRET_NAMES = new Set\(\['fd\.sync\.token', 'fd\.sync\.passphrase'\]\)/);
  assert.match(main, /cfg\.secrets = \{ \.\.\.\(cfg\.secrets \|\| \{\}\), \[name\]: encrypt\(value\) \}/);
  assert.match(read('desktop/src/app-preload.cjs'), /secretGet: \(name\) => ipcRenderer\.invoke\('secret:get', name\)/);
});

test('crypto: a new header unlocks with its passphrase only', async () => {
  const { header } = await createRepoHeader(PASS, 1, 1000);
  assert.ok(await unlockRepo(header, PASS));
  assert.equal(await unlockRepo(header, PASS + 'x'), null);
});
