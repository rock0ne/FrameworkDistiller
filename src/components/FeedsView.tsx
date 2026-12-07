import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { AlertCircle, ExternalLink, Loader2, Plus, RefreshCw, Rss, Sparkles, Trash2 } from 'lucide-react';
import { buildFeedTldr } from '../lib/feedTldr';
import { loadAppSettings, saveAppSettings } from '../lib/appSettings';
import type { FeedTldrMode } from '../lib/appSettings';
import {
  SUGGESTED_FEEDS,
  loadFeedItems,
  loadFeedSettings,
  loadFeedSources,
  normaliseFeedUrl,
  fetchAllFeeds,
  mergeFeedResults,
  saveFeedItems,
  saveFeedSettings,
  saveFeedSources,
} from '../lib/feeds';
import type { FeedItem, FeedSettings, FeedSource, FeedTldr } from '../lib/feeds';
import { ListenButton } from './ListenButton';
import { requestNotifyPermission } from '../lib/osNotify';

export interface SecurityFeeds {
  sources: FeedSource[];
  items: FeedItem[];
  settings: FeedSettings;
  refreshing: boolean;
  unread: number;
  refresh: () => Promise<void>;
  addFeed: (url: string, title?: string) => Promise<string | null>;
  removeFeed: (id: string) => void;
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

/** Feed state for the whole app, so feeds keep refreshing (and notifying) on any screen. */
export function useSecurityFeeds(onNewItems: (items: FeedItem[]) => void): SecurityFeeds {
  const [sources, setSources] = useState<FeedSource[]>(loadFeedSources);
  const [items, setItems] = useState<FeedItem[]>(loadFeedItems);
  const [settings, setSettings] = useState<FeedSettings>(loadFeedSettings);
  const [refreshing, setRefreshing] = useState(false);
  const stateRef = useRef({ sources, items });
  stateRef.current = { sources, items };
  const notifyRef = useRef(onNewItems);
  notifyRef.current = onNewItems;
  const busyRef = useRef(false);

  const runRefresh = useCallback(async (list?: FeedSource[]) => {
    const target = list ?? stateRef.current.sources;
    if (busyRef.current || !target.length) return;
    busyRef.current = true;
    setRefreshing(true);
    try {
      const results = await fetchAllFeeds(target);
      // Merge into the state as it is NOW: feeds removed or items marked read while the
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
    const stale = stateRef.current.sources.some(
      (s) => !s.lastFetchedAt || Date.now() - s.lastFetchedAt > settings.autoRefreshMinutes * 60000
    );
    if (stale && navigator.onLine) void runRefresh();
    const t = window.setInterval(() => {
      if (navigator.onLine) void runRefresh();
    }, settings.autoRefreshMinutes * 60000);
    return () => window.clearInterval(t);
  }, [settings.autoRefreshMinutes, runRefresh]);

  const addFeed = useCallback(
    async (rawUrl: string, title = ''): Promise<string | null> => {
      let url: string;
      try {
        url = normaliseFeedUrl(rawUrl);
      } catch (err) {
        return err instanceof Error ? err.message : 'Enter a valid feed address.';
      }
      if (stateRef.current.sources.some((s) => s.url === url)) return 'You already follow this feed.';
      const feed: FeedSource = { id: `feed-${Date.now().toString(36)}`, url, title, addedAt: Date.now() };
      const next = [...stateRef.current.sources, feed];
      setSources(next);
      saveFeedSources(next);
      stateRef.current = { ...stateRef.current, sources: next };
      await runRefresh(next);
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
    stateRef.current = { sources: nextSources, items: nextItems };
    setSources(nextSources);
    setItems(nextItems);
    saveFeedSources(nextSources);
    saveFeedItems(nextItems);
  }, []);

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
    refresh: () => runRefresh(),
    addFeed,
    removeFeed,
    markRead: (id, read = true) => setItemsAndSave((prev) => prev.map((i) => (i.id === id ? { ...i, read } : i))),
    markAllRead: () => setItemsAndSave((prev) => prev.map((i) => ({ ...i, read: true }))),
    setTldr: (id, tldr) => setItemsAndSave((prev) => prev.map((i) => (i.id === id ? { ...i, tldr } : i))),
    updateSettings: (s) => {
      setSettings(s);
      saveFeedSettings(s);
    },
  };
}

function timeAgo(ts: number): string {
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

export function FeedsView({ feeds, isOnline }: { feeds: SecurityFeeds; isOnline: boolean }) {
  const [url, setUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [filterFeed, setFilterFeed] = useState<string>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [tldrMode, setTldrModeState] = useState<FeedTldrMode>(() => loadAppSettings().feedTldrMode);
  const [tldrBusy, setTldrBusy] = useState<Record<string, boolean>>({});
  const setTldrMode = (mode: FeedTldrMode) => {
    setTldrModeState(mode);
    saveAppSettings({ ...loadAppSettings(), feedTldrMode: mode });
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

  const visible = useMemo(
    () =>
      feeds.items
        .filter((i) => (filterFeed === 'all' || i.feedId === filterFeed) && (!unreadOnly || !i.read))
        .sort((a, b) => b.publishedAt - a.publishedAt)
        .slice(0, 150),
    [feeds.items, filterFeed, unreadOnly]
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

  const followed = new Set(feeds.sources.map((s) => s.url));
  const suggestions = SUGGESTED_FEEDS.filter((s) => !followed.has(s.url));

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            <Rss className="w-5 h-5 text-orange-500" />
            Security Feeds
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live advisories and news from RSS or Atom feeds you choose. Items are saved on this device.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {visible.length > 0 && <ListenButton text={headlines} label="Listen to latest" />}
          <button
            type="button"
            onClick={() => void feeds.refresh()}
            disabled={feeds.refreshing || !isOnline || !feeds.sources.length}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${feeds.refreshing ? 'animate-spin' : ''}`} />
            {feeds.refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Add a feed */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4 sm:p-5 space-y-3">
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
            placeholder="Paste an RSS or Atom feed address"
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
        {!isOnline && <p className="text-xs text-amber-700 dark:text-amber-400">You're offline. Saved items still show below.</p>}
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

      {/* Followed feeds and settings */}
      {feeds.sources.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => setShowSources((v) => !v)}
              className="font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              {showSources ? 'Hide' : 'Manage'} {feeds.sources.length} feed{feeds.sources.length === 1 ? '' : 's'}
            </button>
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
            <ul className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
              {feeds.sources.map((s) => (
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
        </section>
      )}

      {/* Items */}
      {feeds.sources.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <select
              value={filterFeed}
              onChange={(e) => setFilterFeed(e.target.value)}
              aria-label="Show feed"
              className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1016] px-2 py-1.5 text-slate-700 dark:text-slate-200"
            >
              <option value="all">All feeds</option>
              {feeds.sources.map((s) => (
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
          </div>

          {visible.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
              {feeds.refreshing ? 'Loading feeds…' : 'No items to show yet.'}
            </p>
          ) : (
            <ul className="space-y-3">
              {visible.map((item) => (
                <li
                  key={item.id}
                  data-speak-root
                  className={`rounded-xl border p-4 space-y-1.5 ${
                    item.read
                      ? 'border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-[#131922]/60'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131922]'
                  }`}
                >
                  <div data-no-speak className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {!item.read && <span className="h-1.5 w-1.5 rounded-full bg-blue-600" aria-label="Unread" />}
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
                      {item.tldr.note && (
                        <div data-no-speak className="text-[11px] text-slate-500 dark:text-slate-400">{item.tldr.note}</div>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <ListenButton text={() => {
                      feeds.markRead(item.id);
                      return feedItemSpeech(item);
                    }} />
                    <button
                      type="button"
                      onClick={() => void makeTldr(item)}
                      disabled={!!tldrBusy[item.id]}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-violet-500 disabled:opacity-60"
                    >
                      {tldrBusy[item.id] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {tldrBusy[item.id] ? 'Making TL;DR…' : item.tldr ? 'Redo TL;DR' : 'TL;DR'}
                    </button>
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
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
