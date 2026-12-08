// Cloud sync through your own private GitHub repo (1.1.0): connect, sync, disconnect.
import { computeSha256Hex } from '../db';
import { createRepoHeader, unlockRepo, type SyncRepoHeader } from './crypto';
import { syncOnce, type SyncBase, type SyncClash } from './engine';
import { GitHubError, createGitHubClient, parseRepoName, type FetchLike, type GitHubClient } from './github';
import { applySyncPatch, toSyncItems, type SyncedData } from './records';
import { secretStore, type SecretStore } from './secrets';

export const HEADER_PATH = 'fd-sync.json';
const CONFIG_KEY = 'fd.sync.config.v1';
const BASE_KEY = 'fd.sync.base.v1';
const CLASH_KEY = 'fd.sync.clashes.v1';
const TOKEN = 'fd.sync.token';
const PASS = 'fd.sync.passphrase';
const MAX_CLASHES = 30;
const MAX_CLASH_CHARS = 200_000;

export interface SyncConfig {
  repo: string;
  branch: string;
  device: string;
  connectedAt: number;
  lastSyncAt?: number;
  lastError?: string;
  lastSummary?: string;
}

export interface SyncDeps {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  secrets: SecretStore;
  fetchImpl?: FetchLike;
  makeClient?: (repo: string, token: string) => Pick<GitHubClient, 'info' | 'head' | 'files' | 'blob' | 'commit' | 'createFirstFile'>;
  hash?: (text: string) => Promise<string>;
  now?: () => number;
}

const defaultDeps = (): SyncDeps => ({ storage: localStorage, secrets: secretStore() });

const readJson = <T>(s: SyncDeps['storage'], k: string): T | null => {
  try {
    const raw = s.getItem(k);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

export function loadSyncConfig(deps: Pick<SyncDeps, 'storage'> = defaultDeps()): SyncConfig | null {
  return readJson<SyncConfig>(deps.storage, CONFIG_KEY);
}

export function loadClashes(deps: Pick<SyncDeps, 'storage'> = defaultDeps()): SyncClash[] {
  return readJson<SyncClash[]>(deps.storage, CLASH_KEY) ?? [];
}

export function clearClash(index: number, deps: Pick<SyncDeps, 'storage'> = defaultDeps()): void {
  const list = loadClashes(deps);
  list.splice(index, 1);
  deps.storage.setItem(CLASH_KEY, JSON.stringify(list));
}

function saveConfig(deps: SyncDeps, cfg: SyncConfig) {
  deps.storage.setItem(CONFIG_KEY, JSON.stringify(cfg));
}

const clientFor = (deps: SyncDeps, repo: string, token: string) =>
  deps.makeClient ? deps.makeClient(repo, token) : createGitHubClient(repo, token, deps.fetchImpl);

let cachedKey: { repo: string; key: CryptoKey } | null = null;

/**
 * Checks the repo and passphrase, sets the repo up if it is empty, and saves the token and
 * passphrase in this device's secure store. The next sync is this device's first.
 */
export async function connectSync(
  input: { repo: string; token: string; passphrase: string; device: string },
  deps: SyncDeps = defaultDeps(),
): Promise<{ created: boolean; repo: string }> {
  const repo = parseRepoName(input.repo);
  if (!repo) throw new Error('Enter the repo as owner/name, for example yourname/fd-sync.');
  const token = input.token.trim();
  if (!token) throw new Error('Paste the GitHub token.');
  if (input.passphrase.length < 12) throw new Error('Use a passphrase of at least 12 characters.');
  const client = clientFor(deps, repo, token);
  const info = await client.info();
  if (!info.private) throw new Error(`${info.fullName} is public. Sync only uses a private repo.`);
  if (!info.canWrite) throw new Error('The token can read this repo but not write to it. Give it "Contents: Read and write".');

  let created = false;
  let key: CryptoKey;
  const head = await client.head(info.defaultBranch);
  const files = head ? await client.files(head) : new Map<string, string>();
  const headerSha = files.get(HEADER_PATH);
  if (headerSha) {
    const header = JSON.parse(await client.blob(headerSha)) as SyncRepoHeader;
    const unlocked = await unlockRepo(header, input.passphrase);
    if (!unlocked) throw new Error('That passphrase does not match the one this repo was set up with.');
    key = unlocked;
  } else {
    const made = await createRepoHeader(input.passphrase, (deps.now ?? Date.now)());
    key = made.key;
    const text = JSON.stringify(made.header, null, 2);
    if (head) await client.commit(info.defaultBranch, head, [{ path: HEADER_PATH, content: text }], 'Set up Framework Distiller sync');
    else await client.createFirstFile(HEADER_PATH, text, 'Set up Framework Distiller sync');
    created = true;
  }

  await deps.secrets.set(TOKEN, token);
  await deps.secrets.set(PASS, input.passphrase);
  deps.storage.removeItem(BASE_KEY);
  saveConfig(deps, {
    repo: info.fullName,
    branch: info.defaultBranch,
    device: input.device.trim() || 'this device',
    connectedAt: (deps.now ?? Date.now)(),
  });
  cachedKey = { repo: info.fullName, key };
  return { created, repo: info.fullName };
}

/** Forgets the repo, token and passphrase on this device. Nothing in the repo is deleted. */
export async function disconnectSync(deps: SyncDeps = defaultDeps()): Promise<void> {
  await deps.secrets.remove(TOKEN).catch(() => undefined);
  await deps.secrets.remove(PASS).catch(() => undefined);
  deps.storage.removeItem(CONFIG_KEY);
  deps.storage.removeItem(BASE_KEY);
  cachedKey = null;
}

export interface SyncRunResult {
  data: SyncedData | null;
  uploaded: number;
  downloaded: number;
  clashes: number;
}

let running: Promise<SyncRunResult> | null = null;

/**
 * One sync. `getLocal` is read at the start; `getLatest` is read again at the end, and what
 * came in is applied on top of it, so edits made during the sync are kept.
 */
export function runSync(
  getLocal: () => SyncedData,
  localModifiedAt: number,
  getLatest: () => SyncedData = getLocal,
  deps: SyncDeps = defaultDeps(),
): Promise<SyncRunResult> {
  if (running) return running;
  running = (async () => {
    const cfg = loadSyncConfig(deps);
    if (!cfg) throw new Error('Sync is not set up on this device.');
    const now = deps.now ?? Date.now;
    try {
      const token = await deps.secrets.get(TOKEN);
      const passphrase = await deps.secrets.get(PASS);
      if (!token || !passphrase) throw new Error('The sync token or passphrase is missing on this device. Connect again.');
      const client = clientFor(deps, cfg.repo, token);
      if (!cachedKey || cachedKey.repo !== cfg.repo) {
        const head = await client.head(cfg.branch);
        const sha = head ? (await client.files(head)).get(HEADER_PATH) : undefined;
        if (!sha) throw new Error('The sync repo is not set up. Connect again.');
        const key = await unlockRepo(JSON.parse(await client.blob(sha)) as SyncRepoHeader, passphrase);
        if (!key) throw new Error('The saved passphrase no longer opens the sync repo. Connect again.');
        cachedKey = { repo: cfg.repo, key };
      }
      const hash = deps.hash ?? computeSha256Hex;
      const attempt = () =>
        syncOnce({
          client,
          branch: cfg.branch,
          key: cachedKey!.key,
          local: toSyncItems(getLocal()),
          base: readJson<SyncBase>(deps.storage, BASE_KEY),
          localModifiedAt,
          hash,
          now: now(),
          device: cfg.device,
        });
      let result;
      try {
        result = await attempt();
      } catch (err) {
        // Another device committed in between: read the repo again and merge once more.
        if (err instanceof GitHubError && err.status === 409) result = await attempt();
        else throw err;
      }
      deps.storage.setItem(BASE_KEY, JSON.stringify(result.base));
      if (result.clashes.length) {
        const kept = result.clashes.map((c) =>
          JSON.stringify(c.other ?? null).length > MAX_CLASH_CHARS ? { ...c, other: null } : c,
        );
        deps.storage.setItem(CLASH_KEY, JSON.stringify([...kept, ...loadClashes(deps)].slice(0, MAX_CLASHES)));
      }
      const data = result.changedLocal ? applySyncPatch(getLatest(), result.patch) : null;
      saveConfig(deps, {
        ...cfg,
        lastSyncAt: now(),
        lastError: undefined,
        lastSummary: `${result.uploaded} file(s) up, ${result.downloaded} down${result.clashes.length ? `, ${result.clashes.length} clash(es)` : ''}`,
      });
      return { data, uploaded: result.uploaded, downloaded: result.downloaded, clashes: result.clashes.length };
    } catch (err) {
      saveConfig(deps, { ...cfg, lastError: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  })().finally(() => {
    running = null;
  });
  return running;
}
