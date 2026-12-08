// The sync engine (1.1.0): a three-way merge between this device, the repo, and the state both
// had at the last sync ("base"), item by item.
//
//   changed here only   -> upload          changed there only -> take it
//   deleted here only   -> delete there    deleted there only -> delete here
//   changed on both     -> the newer change wins; the other is kept as a clash copy
//   edited vs deleted   -> the edit wins
//   a device's very first sync -> for items on both sides, the repo's copy wins
//
// Files in the repo: data/d/<hash>.enc holds one book; data/<col>/<0-f>.enc hold the other
// items, spread over 16 files per type. File and item names are hashes, so titles never show.
import { decryptText, encryptText, type EncryptedBlob } from './crypto';
import type { FileChange, GitHubClient } from './github';

export interface SyncItem {
  col: string;
  id: string;
  value: unknown;
}

export interface SyncBase {
  head: string;
  /** path -> blob sha at the last sync */
  files: Record<string, string>;
  /** item key -> [content hash, modifiedAt] at the last sync */
  items: Record<string, [string, number]>;
}

export interface SyncClash {
  col: string;
  id: string;
  /** Which copy was kept in the library. */
  kept: 'this device' | 'other device';
  /** The copy that was not kept. */
  other: unknown;
  at: number;
}

export interface SyncResult {
  items: SyncItem[];
  base: SyncBase;
  clashes: SyncClash[];
  uploaded: number;
  downloaded: number;
  /** True when the merged items differ from what this device had. */
  changedLocal: boolean;
  /** What to change on this device: items to add or replace, and items to remove. */
  patch: { set: SyncItem[]; del: Array<{ col: string; id: string }> };
}

interface RemoteEntry {
  h: string;
  m: number;
  v?: unknown;
}

type FileBody = Record<string, { c: string; h: string; m: number; v: unknown }>;

export const DATA_DIR = 'data/';
export const itemKey = (col: string, id: string) => `${col}\u0001${id}`;
const splitKey = (k: string) => {
  const i = k.indexOf('\u0001');
  return { col: k.slice(0, i), id: k.slice(i + 1) };
};

/** JSON with object keys sorted, so the same value always gives the same hash. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stableStringify(x))).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`;
}

export type HashFn = (text: string) => Promise<string>;

export async function pathFor(col: string, id: string, hash: HashFn): Promise<string> {
  const h = await hash(`${col}:${id}`);
  return col === 'documents' ? `${DATA_DIR}d/${h.slice(0, 32)}.enc` : `${DATA_DIR}${col}/${h[0]}.enc`;
}

export async function syncOnce(opts: {
  client: Pick<GitHubClient, 'head' | 'files' | 'blob' | 'commit'>;
  branch: string;
  key: CryptoKey;
  local: SyncItem[];
  base: SyncBase | null;
  /** When this device's library last changed. */
  localModifiedAt: number;
  hash: HashFn;
  now?: number;
  device?: string;
}): Promise<SyncResult> {
  const { client, branch, key, base, hash } = opts;
  const now = opts.now ?? Date.now();
  const firstSync = !base;
  const head = await client.head(branch);
  if (!head) throw new Error('The sync repo is empty. Connect again to set it up.');
  const remoteFiles = new Map([...(await client.files(head))].filter(([p]) => p.startsWith(DATA_DIR)));

  // This device's items, hashed and grouped by file.
  const localByPath = new Map<string, Map<string, { item: SyncItem; h: string }>>();
  const localKeys = new Map<string, string>();
  for (const item of opts.local) {
    const k = itemKey(item.col, item.id);
    const path = await pathFor(item.col, item.id, hash);
    localKeys.set(k, path);
    const h = await hash(stableStringify(item.value));
    if (!localByPath.has(path)) localByPath.set(path, new Map());
    localByPath.get(path)!.set(k, { item, h });
  }
  const baseByPath = new Map<string, string[]>();
  for (const k of Object.keys(base?.items ?? {})) {
    const { col, id } = splitKey(k);
    const path = localKeys.get(k) ?? (await pathFor(col, id, hash));
    if (!baseByPath.has(path)) baseByPath.set(path, []);
    baseByPath.get(path)!.push(k);
  }

  const paths = new Set<string>([...localByPath.keys(), ...remoteFiles.keys(), ...Object.keys(base?.files ?? {}), ...baseByPath.keys()]);
  const merged: SyncItem[] = [];
  const nextItems: SyncBase['items'] = {};
  const nextFiles: SyncBase['files'] = {};
  const changes: FileChange[] = [];
  const clashes: SyncClash[] = [];
  const patch: SyncResult['patch'] = { set: [], del: [] };
  let downloaded = 0;
  let changedLocal = false;

  for (const path of [...paths].sort()) {
    const remoteSha = remoteFiles.get(path);
    const baseSha = base?.files[path];
    const remote = new Map<string, RemoteEntry>();
    const remoteCol = new Map<string, string>();
    if (remoteSha && remoteSha !== baseSha) {
      const body = JSON.parse(await decryptText(key, JSON.parse(await client.blob(remoteSha)) as EncryptedBlob)) as FileBody;
      downloaded++;
      for (const [id, e] of Object.entries(body)) {
        const k = itemKey(e.c, id);
        remote.set(k, { h: e.h, m: e.m, v: e.v });
        remoteCol.set(k, e.c);
      }
    } else if (remoteSha) {
      // Unchanged since the last sync: the repo holds exactly the base items of this file.
      for (const k of baseByPath.get(path) ?? []) remote.set(k, { h: base!.items[k][0], m: base!.items[k][1] });
    }
    const local = localByPath.get(path) ?? new Map();
    const keys = new Set<string>([...local.keys(), ...remote.keys(), ...(baseByPath.get(path) ?? [])]);

    const out = new Map<string, { col: string; id: string; h: string; m: number; v: unknown }>();
    let differsFromRemote = false;
    for (const k of keys) {
      const { col, id } = splitKey(k);
      const L = local.get(k);
      const R = remote.get(k);
      const B = base?.items[k];
      const lc = B ? L?.h !== B[0] : !!L;
      const rc = B ? R?.h !== B[0] : !!R;
      let pick: 'L' | 'R' | 'none';
      if (!lc && !rc) pick = L ? 'L' : 'none';
      else if (lc && !rc) pick = L ? 'L' : 'none';
      else if (!lc && rc) pick = R ? 'R' : 'none';
      else if (L && R) {
        if (L.h === R.h) pick = 'L';
        else {
          const localWins = !firstSync && opts.localModifiedAt >= R.m;
          pick = localWins ? 'L' : 'R';
          clashes.push({ col, id, kept: localWins ? 'this device' : 'other device', other: localWins ? R.v : L.item.value, at: now });
        }
      } else pick = L ? 'L' : R ? 'R' : 'none';

      if (pick === 'L' && L) {
        const m = R && R.h === L.h ? R.m : B && B[0] === L.h ? B[1] : opts.localModifiedAt;
        out.set(k, { col, id, h: L.h, m, v: L.item.value });
        if (!R || R.h !== L.h) differsFromRemote = true;
      } else if (pick === 'R' && R) {
        out.set(k, { col: remoteCol.get(k) ?? col, id, h: R.h, m: R.m, v: R.v });
        patch.set.push({ col, id, value: R.v });
        changedLocal = true;
      } else {
        if (R) differsFromRemote = true;
        if (L) {
          patch.del.push({ col, id });
          changedLocal = true;
        }
      }
    }

    for (const [k, e] of out) {
      nextItems[k] = [e.h, e.m];
      merged.push({ col: e.col, id: e.id, value: e.v });
    }
    if (differsFromRemote || (!remoteSha && out.size)) {
      if (out.size) {
        const body: FileBody = {};
        for (const e of out.values()) body[e.id] = { c: e.col, h: e.h, m: e.m, v: e.v };
        changes.push({ path, content: JSON.stringify(await encryptText(key, JSON.stringify(body))) });
      } else if (remoteSha) {
        changes.push({ path, content: null });
      }
    } else if (remoteSha) {
      nextFiles[path] = remoteSha;
    }
  }

  let newHead = head;
  if (changes.length) {
    const label = opts.device ? ` from ${opts.device}` : '';
    const res = await client.commit(branch, head, changes, `Sync${label}: ${changes.length} file(s)`);
    newHead = res.sha;
    for (const c of changes) if (c.content !== null && res.blobs.has(c.path)) nextFiles[c.path] = res.blobs.get(c.path)!;
  }

  return {
    items: merged,
    base: { head: newHead, files: nextFiles, items: nextItems },
    clashes,
    uploaded: changes.length,
    downloaded,
    changedLocal,
    patch,
  };
}
