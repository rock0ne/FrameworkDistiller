import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Rss,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { buildFeedTldr } from '../lib/feedTldr';
import { buildCveSolution, cveIdOf, solutionText, type CveSolution } from '../lib/cveSolution';
import { CveSolutionCard } from './CveSolutionCard';
import { loadAppSettings, saveAppSettings } from '../lib/appSettings';
import type { FeedTldrMode } from '../lib/appSettings';
import {
  FEED_CATEGORIES,
  SECURITY_PACK_SOURCES,
  SUGGESTED_FEEDS,
  alertKeyOf,
  canonicalItemUrl,
  consumePendingSecurityAlert,
  effectiveCategory,
  effectiveSeverity,
  fetchAllFeeds,
  filterFeedItems,
  loadFeedItems,
  loadFeedSettings,
  loadFeedSources,
  mergeFeedResults,
  normaliseFeedUrl,
  reconcileFeedSources,
  saveFeedItems,
  saveFeedSettings,
  saveFeedSources,
  subscribeSecurityAlertTap,
  syncNativeSecurityAlerts,
} from '../lib/feeds';
import {
  configureDesktopAlerts,
  consumeDesktopAlertTap,
  isDesktopApp,
  subscribeDesktopAlertTap,
} from '../lib/desktopAlerts';
import type {
  FeedCategory,
  FeedItem,
  FeedSettings,
  FeedSeverity,
  FeedSource,
  FeedTldr,
  SecurityAlertMode,
  SecurityAlertTap,
} from '../lib/feeds';
import { ListenButton } from './ListenButton';
import { requestNotifyPermission } from '../lib/osNotify';

export interface SecurityFeeds {
  sources: FeedSource[];
  items: FeedItem[];
  settings: FeedSettings;
  refreshing: boolean;
  unread: number;
  focusedAlert: SecurityAlertTap | null;
  clearFocusedAlert: () => void;
  refresh: () => Promise<void>;
  addFeed: (url: string, title?: string) => Promise<string | null>;
  removeFeed: (id: string) => void;
  setSecurityPackEnabled: (enabled: boolean) => void;
  togglePackSource: (id: string, enabled: boolean) => void;
  setSecurityAlertMode: (mode: SecurityAlertMode) => void;
  markRead: (id: string, read?: boolean) => void;
  markAllRead: () => void;
  setTldr: (id: string, tldr: FeedTldr | undefined) => void;
  updateSettings: (s: FeedSettings) => void;
}

/** What Listen reads for one item: its TL;DR when there is one, else the feed summary. */
export function feedItemSpeech(item: Pick<FeedItem, 'title' | 'summary' | 'tldr'>): string {
  if (item.tldr?.lines.length) return `${item.title}.\nT L D R.\n${item.tldr.lines.join('\n')}`;
  return `${item.title}.\n${item.summary}`;
}

export function tldrLabel(t: FeedTldr): string {
  const by = t.by === 'ai' ? 'written by AI' : "on this device, the article's own sentences";
  const from = t.source === 'article' ? 'from the article' : "from the feed's summary";
  return `TL;DR · ${by}, ${from}`;
}

const SEVERITY_BADGE: Record<FeedSeverity, { label: string; cls: string }> = {
  EXPLOITED: { label: 'EXPLOITED', cls: 'bg-red-600 text-white border-red-700 dark:bg-red-600 dark:text-white' },
  CRITICAL: { label: 'CRITICAL', cls: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-800' },
  HIGH: { label: 'HIGH', cls: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-800' },
  MEDIUM: { label: 'MEDIUM', cls: 'bg-yellow-50 text-yellow-800 border-yellow-300 dark:bg-yellow-950/50 dark:text-yellow-200 dark:border-yellow-800' },
  LOW: { label: 'LOW', cls: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
  INFO: { label: 'INFO', cls: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/80 dark:text-slate-400 dark:border-slate-700' },
};

function matchesAlertTap(item: FeedItem, tap: SecurityAlertTap): boolean {
  if (tap.itemId && item.id === tap.itemId) return true;
  if (tap.cveId) {
    const needle = tap.cveId.toUpperCase();
    if (item.cveIds?.some((c) => c.toUpperCase() === needle)) return true;
    if (item.title.toUpperCase().includes(needle)) return true;
  }
  if (tap.link && item.link && canonicalItemUrl(item.link) === canonicalItemUrl(tap.link)) return true;
  return false;
}

/** Feed state for the whole app, so feeds keep refreshing (and notifying) on any screen. */
export function useSecurityFeeds(onNewItems: (items: FeedItem[]) => void): SecurityFeeds {
  const [settings, setSettings] = useState<FeedSettings>(loadFeedSettings);
  const [sources, setSources] = useState<FeedSource[]>(loadFeedSources);
  const [items, setItems] = useState<FeedItem[]>(loadFeedItems);
  const [refreshing, setRefreshing] = useState(false);
  const [focusedAlert, setFocusedAlert] = useState<SecurityAlertTap | null>(null);
  const stateRef = useRef({ sources, items, settings });
  stateRef.current = { sources, items, settings };
  const notifyRef = useRef(onNewItems);
  notifyRef.current = onNewItems;
  const busyRef = useRef(false);

  // 1.1.0: cloud sync brought in feed settings or your own feeds from another device.
  useEffect(() => {
    const reload = () => {
      const nextSettings = loadFeedSettings();
      const nextSources = loadFeedSources();
      const live = new Set(nextSources.filter((s) => s.enabled !== false).map((s) => s.id));
      setSettings(nextSettings);
      setSources(nextSources);
      setItems((prev) => {
        const next = prev.filter((i) => live.has(i.feedId));
        if (next.length !== prev.length) saveFeedItems(next);
        return next;
      });
    };
    window.addEventListener('fd:feeds-synced', reload);
    return () => window.removeEventListener('fd:feeds-synced', reload);
  }, []);

  const runRefresh = useCallback(async (list?: FeedSource[]) => {
    const target = (list ?? stateRef.current.sources).filter((s) => s.enabled !== false);
    if (busyRef.current || !target.length) return;
    busyRef.current = true;
    setRefreshing(true);
    try {
      const results = await fetchAllFeeds(target);
      // Merge into the state as it is NOW: feeds removed, disabled or marked read while the
      // refresh was running must stay that way.
      const r = mergeFeedResults(stateRef.current.sources, stateRef.current.items, results);
      setSources((prev) => {
        const next = mergeFeedResults(prev, [], results).sources;
        saveFeedSources(next);
        return next;
      });
      setItems((prev) => {
        const next = mergeFeedResults(stateRef.current.sources, prev, results).items;
        saveFeedItems(next);
        return next;
      });
      if (r.newItems.length) notifyRef.current(r.newItems);
    } finally {
      busyRef.current = false;
      setRefreshing(false);
    }
  }, []);

  // Refresh on start and on the chosen interval while the app is open.
  useEffect(() => {
    if (!settings.autoRefreshMinutes) return;
    const active = stateRef.current.sources.filter((s) => s.enabled !== false);
    const stale = active.some(
      (s) => !s.lastFetchedAt || Date.now() - s.lastFetchedAt > settings.autoRefreshMinutes * 60000
    );
    if (stale && navigator.onLine) void runRefresh();
    const t = window.setInterval(() => {
      if (navigator.onLine) void runRefresh();
    }, settings.autoRefreshMinutes * 60000);
    return () => window.clearInterval(t);
  }, [settings.autoRefreshMinutes, runRefresh]);

  // Listen for Android background security alert taps (cold start or while running).
  useEffect(() => {
    const handleTap = (tap: SecurityAlertTap) => {
      setFocusedAlert(tap);
      window.dispatchEvent(new CustomEvent('fd:open-feed-item', { detail: tap }));
      const found = stateRef.current.items.some((i) => matchesAlertTap(i, tap));
      if (!found && navigator.onLine) void runRefresh();
    };
    void consumePendingSecurityAlert().then((pending) => {
      if (pending) handleTap(pending);
    });
    // Windows (1.0.8): an alert clicked while Feeds was closed, and clicks from now on.
    const desktopPending = consumeDesktopAlertTap();
    if (desktopPending) handleTap(desktopPending);
    const offDesktop = subscribeDesktopAlertTap(handleTap);
    const offAndroid = subscribeSecurityAlertTap(handleTap);
    return () => {
      offDesktop();
      offAndroid();
    };
  }, [runRefresh]);

  const applySettings = useCallback(
    (nextSettings: FeedSettings, refreshIfAdded = false) => {
      const prevSettings = stateRef.current.settings;
      const nextSources = reconcileFeedSources(stateRef.current.sources, nextSettings);
      const liveIds = new Set(nextSources.filter((s) => s.enabled !== false).map((s) => s.id));
      const nextItems = stateRef.current.items.filter((i) => liveIds.has(i.feedId));

      stateRef.current = { sources: nextSources, items: nextItems, settings: nextSettings };
      setSettings(nextSettings);
      setSources(nextSources);
      setItems(nextItems);
      saveFeedSettings(nextSettings);
      saveFeedSources(nextSources);
      saveFeedItems(nextItems);

      if (nextSettings.securityAlertMode !== prevSettings.securityAlertMode) {
        const seenIds = nextItems
          .filter((i) => {
            const sev = effectiveSeverity(i);
            return sev === 'EXPLOITED' || sev === 'CRITICAL';
          })
          .map((i) => alertKeyOf(i));
        if (nextSettings.securityAlertMode !== 'off') void requestNotifyPermission();
        void syncNativeSecurityAlerts(nextSettings.securityAlertMode, seenIds);
        if (isDesktopApp()) configureDesktopAlerts(nextSettings.securityAlertMode, seenIds);
      }

      if (refreshIfAdded && navigator.onLine) {
        const unfetched = nextSources.filter((s) => s.enabled !== false && !s.lastFetchedAt);
        if (unfetched.length > 0) void runRefresh(unfetched);
      }
    },
    [runRefresh]
  );

  const addFeed = useCallback(
    async (rawUrl: string, title = ''): Promise<string | null> => {
      let url: string;
      try {
        url = normaliseFeedUrl(rawUrl);
      } catch (err) {
        return err instanceof Error ? err.message : 'Enter a valid feed address.';
      }
      if (stateRef.current.sources.some((s) => canonicalItemUrl(s.url) === canonicalItemUrl(url))) {
        return 'You already follow this feed.';
      }
      const feed: FeedSource = {
        id: `feed-${Date.now().toString(36)}`,
        url,
        title,
        addedAt: Date.now(),
        kind: 'rss',
        enabled: true,
      };
      const next = [...stateRef.current.sources, feed];
      setSources(next);
      saveFeedSources(next);
      stateRef.current = { ...stateRef.current, sources: next };
      await runRefresh([feed]);
      const loaded = loadFeedSources().find((s) => s.id === feed.id);
      return loaded?.lastError ?? null;
    },
    [runRefresh]
  );

  const removeFeed = useCallback((id: string) => {
    const nextSources = stateRef.current.sources.filter((s) => s.id !== id);
    const nextItems = stateRef.current.items.filter((i) => i.feedId !== id);
    // Update the ref at once so a refresh finishing before the next render cannot bring
    // this feed's items back.
    stateRef.current = { ...stateRef.current, sources: nextSources, items: nextItems };
    setSources(nextSources);
    setItems(nextItems);
    saveFeedSources(nextSources);
    saveFeedItems(nextItems);
  }, []);

  const setSecurityPackEnabled = useCallback(
    (enabled: boolean) => {
      applySettings({ ...stateRef.current.settings, securityPackEnabled: enabled }, enabled);
    },
    [applySettings]
  );

  const togglePackSource = useCallback(
    (id: string, enabled: boolean) => {
      const disabled = new Set(stateRef.current.settings.disabledPackSourceIds);
      if (enabled) disabled.delete(id);
      else disabled.add(id);
      applySettings({ ...stateRef.current.settings, disabledPackSourceIds: [...disabled] }, enabled);
    },
    [applySettings]
  );

  const setSecurityAlertMode = useCallback(
    (mode: SecurityAlertMode) => {
      applySettings({ ...stateRef.current.settings, securityAlertMode: mode }, false);
    },
    [applySettings]
  );

  const setItemsAndSave = (fn: (prev: FeedItem[]) => FeedItem[]) =>
    setItems((prev) => {
      const next = fn(prev);
      saveFeedItems(next);
      return next;
    });

  return {
    sources,
    items,
    settings,
    refreshing,
    unread: items.filter((i) => !i.read).length,
    focusedAlert,
    clearFocusedAlert: () => setFocusedAlert(null),
    refresh: () => runRefresh(),
    addFeed,
    removeFeed,
    setSecurityPackEnabled,
    togglePackSource,
    setSecurityAlertMode,
    markRead: (id, read = true) => setItemsAndSave((prev) => prev.map((i) => (i.id === id ? { ...i, read } : i))),
    markAllRead: () => setItemsAndSave((prev) => prev.map((i) => ({ ...i, read: true }))),
    setTldr: (id, tldr) => setItemsAndSave((prev) => prev.map((i) => (i.id === id ? { ...i, tldr } : i))),
    updateSettings: (s) => applySettings(s, s.securityPackEnabled && !stateRef.current.settings.securityPackEnabled),
  };
}

function timeAgo(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return 'Date unknown';
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.round(hrs / 24);
  return days < 14 ? `${days} d ago` : new Date(ts).toLocaleDateString();
}

function openLink(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  // Android hands web links to the phone's browser; Windows opens them in the default browser.
  if (Capacitor.isNativePlatform()) window.location.assign(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}

export function FeedsView({
  feeds,
  isOnline,
  solutions = [],
  onSaveSolution,
  onDeleteSolution,
}: {
  feeds: SecurityFeeds;
  isOnline: boolean;
  /** Saved CVE solutions (1.1.1); stored with the library, so they sync. */
  solutions?: CveSolution[];
  onSaveSolution?: (s: CveSolution) => void;
  onDeleteSolution?: (id: string) => void;
}) {
  const [solBusy, setSolBusy] = useState<Record<string, boolean>>({});
  const [solOpen, setSolOpen] = useState<Record<string, boolean>>({});
  const [showSaved, setShowSaved] = useState(false);
  const [savedQuery, setSavedQuery] = useState('');
  const solutionByCve = useMemo(() => new Map(solutions.map((s) => [s.cveId, s])), [solutions]);
  const [url, setUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [category, setCategory] = useState<'all' | FeedCategory>('all');
  const [query, setQuery] = useState('');
  const [filterFeed, setFilterFeed] = useState<string>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [tldrMode, setTldrModeState] = useState<FeedTldrMode>(() => loadAppSettings().feedTldrMode);
  const [tldrBusy, setTldrBusy] = useState<Record<string, boolean>>({});
  const itemRefs = useRef<Map<string, HTMLLIElement>>(new Map());

  const setTldrMode = (mode: FeedTldrMode) => {
    setTldrModeState(mode);
    saveAppSettings({ ...loadAppSettings(), feedTldrMode: mode });
  };

  const makeSolution = async (item: FeedItem) => {
    setSolBusy((b) => ({ ...b, [item.id]: true }));
    try {
      const s = await buildCveSolution(item, { online: isOnline, useAi: loadAppSettings().feedTldrMode === 'ai' });
      onSaveSolution?.(s);
      setSolOpen((o) => ({ ...o, [item.id]: true }));
      feeds.markRead(item.id);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    } finally {
      setSolBusy((b) => ({ ...b, [item.id]: false }));
    }
  };

  const makeTldr = async (item: FeedItem) => {
    setTldrBusy((b) => ({ ...b, [item.id]: true }));
    try {
      const tldr = await buildFeedTldr(item, loadAppSettings().feedTldrMode, { online: isOnline });
      feeds.setTldr(item.id, tldr);
      feeds.markRead(item.id);
    } finally {
      setTldrBusy((b) => ({ ...b, [item.id]: false }));
    }
  };

  // Focus and scroll to an item when the user tapped a background security alert.
  useEffect(() => {
    if (!feeds.focusedAlert) return;
    const match = feeds.items.find((i) => matchesAlertTap(i, feeds.focusedAlert!));
    if (!match) return;
    setCategory('all');
    setFilterFeed('all');
    setUnreadOnly(false);
    setQuery('');
    setHighlightedId(match.id);
    feeds.clearFocusedAlert();
    window.setTimeout(() => {
      itemRefs.current.get(match.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  }, [feeds.focusedAlert, feeds.items, feeds.clearFocusedAlert]);

  const categoryCounts = useMemo(() => {
    const counts: Record<'all' | FeedCategory, number> = {
      all: feeds.items.length,
      exploited: 0,
      vulnerabilities: 0,
      'threat-research': 0,
      news: 0,
      advisories: 0,
    };
    for (const item of feeds.items) {
      if (effectiveSeverity(item) === 'EXPLOITED') counts.exploited++;
      counts[effectiveCategory(item)]++;
    }
    return counts;
  }, [feeds.items]);

  const visible = useMemo(
    () => filterFeedItems(feeds.items, { category, query, feedId: filterFeed, unreadOnly }),
    [feeds.items, category, query, filterFeed, unreadOnly]
  );

  const add = async (feedUrl: string, title?: string) => {
    setAdding(true);
    setAddError(null);
    const err = await feeds.addFeed(feedUrl, title);
    setAdding(false);
    if (err) setAddError(err);
    else setUrl('');
    // Ask once for phone/desktop notifications so new items can be announced.
    if (feeds.settings.notifyNew) void requestNotifyPermission();
  };

  const headlines = () =>
    visible
      .slice(0, 10)
      .map((i) => `${i.title}. From ${i.feedTitle}. ${i.tldr?.lines.length ? i.tldr.lines.join(' ') : i.summary}`)
      .join('\n');

  const followed = new Set(feeds.sources.map((s) => canonicalItemUrl(s.url)));
  const suggestions = SUGGESTED_FEEDS.filter((s) => !followed.has(canonicalItemUrl(s.url)));
  const enabledCount = feeds.sources.filter((s) => s.enabled !== false).length;
  const packSources = feeds.sources.filter((s) => s.pack === 'security');
  const customSources = feeds.sources.filter((s) => s.pack !== 'security');

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            <Rss className="w-5 h-5 text-orange-500" />
            Security Feeds
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Exploited flaws, critical CVEs, threat research and advisories ranked by urgency. Up to 500 items are cached offline.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {visible.length > 0 && <ListenButton text={headlines} label="Listen to latest" />}
          <button
            type="button"
            onClick={() => void feeds.refresh()}
            disabled={feeds.refreshing || !isOnline || enabledCount === 0}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${feeds.refreshing ? 'animate-spin' : ''}`} />
            {feeds.refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {feeds.focusedAlert && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-900 dark:text-red-200">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
            <span className="truncate">
              Alert: <strong>{feeds.focusedAlert.cveId || feeds.focusedAlert.title || 'Security advisory'}</strong>
              {feeds.refreshing ? ' — loading latest feeds…' : ''}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {feeds.focusedAlert.link && (
              <button
                type="button"
                onClick={() => openLink(feeds.focusedAlert!.link!)}
                className="inline-flex items-center gap-1 rounded border border-red-300 dark:border-red-800 px-2 py-1 font-medium hover:bg-red-100 dark:hover:bg-red-900/40"
              >
                <ExternalLink className="w-3 h-3" />
                Open advisory
              </button>
            )}
            <button type="button" onClick={feeds.clearFocusedAlert} aria-label="Dismiss alert notice" className="p-1 opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100">
            <input
              type="checkbox"
              checked={feeds.settings.securityPackEnabled}
              onChange={(e) => feeds.setSecurityPackEnabled(e.target.checked)}
            />
            Security pack ({SECURITY_PACK_SOURCES.length} sources: CISA KEV, NVD &amp; InfoSec feeds)
          </label>
          <button
            type="button"
            onClick={() => setShowSources((v) => !v)}
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
          >
            {showSources ? 'Hide' : 'Manage'} sources ({enabledCount} active)
          </button>
        </div>

        <form
          className="flex flex-col sm:flex-row gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) void add(url);
          }}
        >
          <input
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Add a custom RSS or Atom feed address"
            aria-label="Feed address"
            className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1016] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={adding || !url.trim() || !isOnline}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-sm font-semibold text-white dark:text-slate-900 disabled:opacity-50"
          >
            {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Add feed
          </button>
        </form>
        {addError && (
          <p className="flex items-start gap-1.5 text-xs text-red-700 dark:text-red-400">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            {addError}
          </p>
        )}
        {!isOnline && <p className="text-xs text-amber-700 dark:text-amber-400">You're offline. Saved items and offline search still work below.</p>}
        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400 py-1">Suggested:</span>
            {suggestions.map((s) => (
              <button
                key={s.url}
                type="button"
                disabled={adding || !isOnline}
                onClick={() => void add(s.url, s.title)}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200 hover:border-blue-500 disabled:opacity-50"
              >
                <Plus className="w-3 h-3" />
                {s.title}
              </button>
            ))}
          </div>
        )}
      </section>

      {feeds.sources.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              Auto-refresh
              <select
                value={feeds.settings.autoRefreshMinutes}
                onChange={(e) => feeds.updateSettings({ ...feeds.settings, autoRefreshMinutes: Number(e.target.value) })}
                className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1016] px-1.5 py-1"
              >
                <option value={0}>Off</option>
                <option value={15}>15 min</option>
                <option value={30}>30 min</option>
                <option value={60}>1 hour</option>
                <option value={180}>3 hours</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={feeds.settings.notifyNew}
                onChange={(e) => {
                  feeds.updateSettings({ ...feeds.settings, notifyNew: e.target.checked });
                  if (e.target.checked) void requestNotifyPermission();
                }}
              />
              Notify me about new items
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              TL;DR
              <select
                value={tldrMode}
                onChange={(e) => setTldrMode(e.target.value === 'offline' ? 'offline' : 'ai')}
                className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1016] px-1.5 py-1"
              >
                <option value="ai">AI (falls back to this device)</option>
                <option value="offline">This device only</option>
              </select>
            </label>
          </div>

          {showSources && (
            <div className="space-y-3">
              {packSources.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Security pack sources ({packSources.filter((s) => s.enabled !== false).length} of {packSources.length} on)
                  </div>
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto">
                    {packSources.map((s) => {
                      const isOn = s.enabled !== false;
                      return (
                        <li key={s.id} className="flex items-start justify-between gap-3 p-3">
                          <label className="flex items-start gap-2.5 min-w-0 cursor-pointer flex-1">
                            <input
                              type="checkbox"
                              className="mt-1"
                              checked={isOn}
                              onChange={(e) => feeds.togglePackSource(s.id, e.target.checked)}
                            />
                            <span className="min-w-0">
                              <span className="block text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{s.title}</span>
                              <span className="block text-[11px] text-slate-500 dark:text-slate-400 break-all">{s.url}</span>
                              <span
                                className={`block text-[11px] mt-0.5 ${
                                  s.lastError ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {!isOn
                                  ? 'Turned off'
                                  : (s.lastError ?? (s.lastFetchedAt ? `Updated ${timeAgo(s.lastFetchedAt)}` : 'Not loaded yet'))}
                              </span>
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {customSources.length > 0 && (
                <ul className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
                  {customSources.map((s) => (
                    <li key={s.id} className="flex items-start justify-between gap-3 p-3.5">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{s.title || s.url}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 break-all">{s.url}</div>
                        <div className={`text-[11px] mt-0.5 ${s.lastError ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>
                          {s.lastError ?? (s.lastFetchedAt ? `Updated ${timeAgo(s.lastFetchedAt)}` : 'Not loaded yet')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => feeds.removeFeed(s.id)}
                        aria-label={`Remove ${s.title || s.url}`}
                        className="p-1.5 rounded text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      {(feeds.sources.length > 0 || feeds.items.length > 0) && (
        <section className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search offline by CVE ID, title, summary or source…"
              aria-label="Search security feed items"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131922] pl-9 pr-9 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Feed categories">
            {FEED_CATEGORIES.map((c) => {
              const active = category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(c.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? c.id === 'exploited'
                        ? 'bg-red-600 border-red-600 text-white'
                        : 'bg-slate-900 border-slate-900 text-white dark:bg-slate-100 dark:border-slate-100 dark:text-slate-900'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131922] text-slate-700 dark:text-slate-200 hover:border-blue-500'
                  }`}
                >
                  <span>{c.label}</span>
                  <span className="font-mono text-[11px] tabular-nums opacity-75">{categoryCounts[c.id]}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <select
              value={filterFeed}
              onChange={(e) => setFilterFeed(e.target.value)}
              aria-label="Show feed"
              className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1016] px-2 py-1.5 text-slate-700 dark:text-slate-200 max-w-xs"
            >
              <option value="all">All sources</option>
              {feeds.sources
                .filter((s) => s.enabled !== false)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title || s.url}
                  </option>
                ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
              Unread only ({feeds.unread})
            </label>
            {feeds.unread > 0 && (
              <button type="button" onClick={feeds.markAllRead} className="text-blue-700 dark:text-blue-400 hover:underline">
                Mark all read
              </button>
            )}
            <span className="ml-auto font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">{visible.length} shown</span>
          </div>

          {solutions.length > 0 && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 p-3 space-y-2">
              <button
                type="button"
                onClick={() => setShowSaved((v) => !v)}
                className="text-sm font-semibold text-emerald-800 dark:text-emerald-300"
              >
                {showSaved ? '▾' : '▸'} Saved solutions ({solutions.length})
              </button>
              {showSaved && (
                <>
                  <input
                    value={savedQuery}
                    onChange={(e) => setSavedQuery(e.target.value)}
                    placeholder="Search saved solutions (CVE, product, step)…"
                    className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1016] px-2.5 py-1.5 text-sm"
                  />
                  {solutions
                    .filter((s) => !savedQuery.trim() || solutionText(s).toLowerCase().includes(savedQuery.trim().toLowerCase()))
                    .map((s) => (
                      <details key={s.id} className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2">
                        <summary className="cursor-pointer text-sm font-medium text-slate-800 dark:text-slate-100">{s.title}</summary>
                        <div className="pt-2">
                          <CveSolutionCard solution={s} onOpenLink={openLink} onDelete={() => onDeleteSolution?.(s.id)} />
                        </div>
                      </details>
                    ))}
                </>
              )}
            </div>
          )}

          {visible.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
              {feeds.refreshing ? 'Loading feeds…' : query.trim() || category !== 'all' ? 'No matching items.' : 'No items to show yet.'}
            </p>
          ) : (
            <ul className="space-y-3">
              {visible.map((item) => {
                const sev = effectiveSeverity(item);
                const badge = SEVERITY_BADGE[sev];
                const isHighlighted = highlightedId === item.id;
                return (
                  <li
                    key={item.id}
                    ref={(el) => {
                      if (el) itemRefs.current.set(item.id, el);
                      else itemRefs.current.delete(item.id);
                    }}
                    data-speak-root
                    className={`rounded-xl border p-4 space-y-1.5 ${
                      isHighlighted
                        ? 'border-red-500 ring-2 ring-red-500/30 bg-white dark:bg-[#131922]'
                        : item.read
                          ? 'border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-[#131922]/60'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131922]'
                    }`}
                  >
                    <div data-no-speak className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {!item.read && <span className="h-1.5 w-1.5 rounded-full bg-blue-600" aria-label="Unread" />}
                      <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${badge.cls}`}>
                        {badge.label}
                        {item.cvssScore !== undefined ? ` ${item.cvssScore.toFixed(1)}` : ''}
                      </span>
                      <span className="font-medium text-slate-700 dark:text-slate-300">{item.feedTitle}</span>
                      <span>·</span>
                      <span>{timeAgo(item.publishedAt)}</span>
                    </div>
                    <h3 className="text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100">{item.title}</h3>
                    {item.summary && !item.tldr && (
                      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{item.summary}</p>
                    )}
                    {item.tldr && (
                      <div className="rounded-lg border border-violet-200 dark:border-violet-900/60 bg-violet-50/60 dark:bg-violet-950/20 p-3 space-y-1.5">
                        <div data-no-speak className="text-[11px] font-medium text-violet-700 dark:text-violet-300">{tldrLabel(item.tldr)}</div>
                        <ul className="list-disc pl-5 space-y-1 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                          {item.tldr.lines.map((l, n) => (
                            <li key={n}>{l}</li>
                          ))}
                        </ul>
                        {item.tldr.note && <div data-no-speak className="text-[11px] text-slate-500 dark:text-slate-400">{item.tldr.note}</div>}
                      </div>
                    )}
                    {cveIdOf(item) && solutionByCve.get(cveIdOf(item)!) && solOpen[item.id] && (
                      <CveSolutionCard
                        solution={solutionByCve.get(cveIdOf(item)!)!}
                        onOpenLink={openLink}
                        onDelete={() => onDeleteSolution?.(cveIdOf(item)!)}
                      />
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <ListenButton
                        text={() => {
                          feeds.markRead(item.id);
                          return feedItemSpeech(item);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => void makeTldr(item)}
                        disabled={!!tldrBusy[item.id]}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-violet-500 disabled:opacity-60"
                      >
                        {tldrBusy[item.id] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        {tldrBusy[item.id] ? 'Making TL;DR…' : item.tldr ? 'Redo TL;DR' : 'TL;DR'}
                      </button>
                      {cveIdOf(item) && onSaveSolution && (
                        solutionByCve.has(cveIdOf(item)!) && !solOpen[item.id] ? (
                          <button
                            type="button"
                            onClick={() => setSolOpen((o) => ({ ...o, [item.id]: true }))}
                            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 dark:border-emerald-800 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300 hover:border-emerald-500"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            Show solution
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void makeSolution(item)}
                            disabled={!!solBusy[item.id]}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-emerald-500 disabled:opacity-60"
                          >
                            {solBusy[item.id] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5" />}
                            {solBusy[item.id] ? 'Finding the fix…' : solutionByCve.has(cveIdOf(item)!) ? 'Redo solution' : 'Solution'}
                          </button>
                        )
                      )}
                      {item.tldr && (
                        <button
                          type="button"
                          onClick={() => feeds.setTldr(item.id, undefined)}
                          className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                        >
                          Show summary
                        </button>
                      )}
                      {item.link && (
                        <button
                          type="button"
                          onClick={() => {
                            feeds.markRead(item.id);
                            openLink(item.link);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open article
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => feeds.markRead(item.id, !item.read)}
                        className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                      >
                        Mark {item.read ? 'unread' : 'read'}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
