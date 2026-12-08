// Runs cloud sync for the app (1.1.0): shortly after start, about 20 seconds after a change,
// every 15 minutes, when the connection comes back, and when "Sync now" is pressed.
import { useCallback, useEffect, useRef } from 'react';
import type { AppDatabaseSnapshot } from '../types';
import {
  loadFeedSettings,
  loadFeedSources,
  reconcileFeedSources,
  saveFeedSettings,
  saveFeedSources,
  type FeedSettings,
  type FeedSource,
} from '../lib/feeds';
import { loadSyncConfig, runSync } from '../lib/sync/cloudSync';
import type { SyncedData } from '../lib/sync/records';

const MODIFIED_KEY = 'fd.sync.localModifiedAt';
export const SYNC_EVERY_MS = 15 * 60 * 1000;
const AFTER_CHANGE_MS = 20_000;

/** Your own feeds, without the fields that change on every refresh. Pack sources follow the settings. */
export function syncableFeedSources(sources: FeedSource[]) {
  return sources
    .filter((s) => !s.pack)
    .map(({ id, url, title, addedAt, kind, category, enabled }) => ({ id, url, title, addedAt, kind, category, enabled }));
}

export function mergeSyncedFeedSources(current: FeedSource[], synced: FeedSource[], settings: FeedSettings): FeedSource[] {
  const prev = new Map(current.map((s) => [s.id, s]));
  const custom = synced.map((s) => ({ ...s, lastFetchedAt: prev.get(s.id)?.lastFetchedAt, lastError: prev.get(s.id)?.lastError }));
  return reconcileFeedSources([...current.filter((s) => s.pack), ...custom], settings);
}

export function useCloudSync(opts: {
  hydrated: boolean;
  snapshot: () => AppDatabaseSnapshot | null;
  apply: (snapshot: AppDatabaseSnapshot) => void;
  /** Changes whenever the library changes. */
  changeToken: unknown;
}) {
  const applyingRef = useRef(false);
  const loadedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const getData = useCallback((): SyncedData => {
    const snap = optsRef.current.snapshot();
    if (!snap) throw new Error('The library is still loading.');
    return { snapshot: snap, feedSettings: loadFeedSettings(), feedSources: syncableFeedSources(loadFeedSources()) };
  }, []);

  const syncNow = useCallback(async () => {
    if (!loadSyncConfig()) return null;
    window.dispatchEvent(new CustomEvent('fd:sync-status', { detail: { running: true } }));
    try {
      const modified = Number(localStorage.getItem(MODIFIED_KEY) || 0);
      const res = await runSync(getData, modified, getData);
      if (res.data) {
        applyingRef.current = true;
        optsRef.current.apply(res.data.snapshot);
        const settings = (res.data.feedSettings as FeedSettings) ?? loadFeedSettings();
        saveFeedSettings(settings);
        saveFeedSources(mergeSyncedFeedSources(loadFeedSources(), (res.data.feedSources as FeedSource[]) ?? [], settings));
        window.dispatchEvent(new Event('fd:feeds-synced'));
      }
      return res;
    } catch {
      return null;
    } finally {
      window.dispatchEvent(new CustomEvent('fd:sync-status', { detail: { running: false } }));
    }
  }, [getData]);

  // A local change: remember when, and sync a little later.
  useEffect(() => {
    if (!opts.hydrated) return;
    // Loading the library at start is not a change.
    if (!loadedRef.current) {
      loadedRef.current = true;
      return;
    }
    if (applyingRef.current) {
      applyingRef.current = false;
      return;
    }
    localStorage.setItem(MODIFIED_KEY, String(Date.now()));
    if (!loadSyncConfig()) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => void syncNow(), AFTER_CHANGE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.changeToken]);

  // Start, every 15 minutes, back online, and "Sync now".
  useEffect(() => {
    if (!opts.hydrated) return;
    const first = window.setTimeout(() => void syncNow(), 3000);
    const every = window.setInterval(() => navigator.onLine && void syncNow(), SYNC_EVERY_MS);
    const online = () => void syncNow();
    const manual = () => void syncNow();
    window.addEventListener('online', online);
    window.addEventListener('fd:sync-now', manual);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
      window.removeEventListener('online', online);
      window.removeEventListener('fd:sync-now', manual);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [opts.hydrated, syncNow]);

  return { syncNow };
}
