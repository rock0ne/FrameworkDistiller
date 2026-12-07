// RSS / Atom security feeds. Feeds and their latest items are kept on this device.
// Windows fetches through the app's local server; Android fetches natively (no browser CORS limits).
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { assertPublicUrl, OutboundFetchError } from './safeFetch';

export interface FeedSource {
  id: string;
  url: string;
  title: string;
  addedAt: number;
  lastFetchedAt?: number;
  lastError?: string;
}

export interface FeedItem {
  id: string; // feedId + link/guid
  feedId: string;
  feedTitle: string;
  title: string;
  link: string;
  summary: string;
  publishedAt: number;
  firstSeenAt: number;
  read?: boolean;
  /** Saved TL;DR for this item (1.0.4). */
  tldr?: FeedTldr;
}

export interface FeedTldr {
  lines: string[];
  /** 'ai' = written by the chosen AI provider from the text; 'offline' = the article's own sentences, picked on this device. */
  by: 'ai' | 'offline';
  /** 'article' = from the fetched article page; 'feed' = from the short text in the feed. */
  source: 'article' | 'feed';
  at: number;
  /** Why the AI was not used, when it was asked for. */
  note?: string;
}

export interface FeedSettings {
  autoRefreshMinutes: number; // 0 = off
  notifyNew: boolean;
}

export const SUGGESTED_FEEDS: ReadonlyArray<{ title: string; url: string }> = [
  { title: 'CISA Cybersecurity Advisories', url: 'https://www.cisa.gov/cybersecurity-advisories/all.xml' },
  { title: 'NCSC UK (news, blogs, reports)', url: 'https://www.ncsc.gov.uk/api/1/services/v1/all-rss-feed.xml' },
  { title: 'SANS Internet Storm Center', url: 'https://isc.sans.edu/rssfeed_full.xml' },
  { title: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },
  { title: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews' },
  { title: 'Krebs on Security', url: 'https://krebsonsecurity.com/feed/' },
];

const SOURCES_KEY = 'fd.feeds.sources.v1';
const ITEMS_KEY = 'fd.feeds.items.v1';
const SETTINGS_KEY = 'fd.feeds.settings.v1';
const MAX_ITEMS = 400;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export const loadFeedSources = () => readJson<FeedSource[]>(SOURCES_KEY, []);
export const saveFeedSources = (s: FeedSource[]) => localStorage.setItem(SOURCES_KEY, JSON.stringify(s));
export const loadFeedItems = () => readJson<FeedItem[]>(ITEMS_KEY, []);
export const saveFeedItems = (items: FeedItem[]) =>
  localStorage.setItem(
    ITEMS_KEY,
    JSON.stringify([...items].sort((a, b) => b.publishedAt - a.publishedAt).slice(0, MAX_ITEMS))
  );
export const loadFeedSettings = (): FeedSettings => ({
  autoRefreshMinutes: 30,
  notifyNew: true,
  ...readJson<Partial<FeedSettings>>(SETTINGS_KEY, {}),
});
export const saveFeedSettings = (s: FeedSettings) => localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));

export function normaliseFeedUrl(input: string): string {
  let u = input.trim();
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  const parsed = new URL(u);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Use an http or https feed address.');
  return parsed.href;
}

/** The part of CapacitorHttp used here, so the guarded native fetch can be tested. */
export interface NativeHttp {
  get(options: {
    url: string;
    headers?: Record<string, string>;
    responseType?: 'text';
    connectTimeout?: number;
    readTimeout?: number;
    disableRedirects?: boolean;
  }): Promise<{ status: number; headers: Record<string, string>; data: unknown; url?: string }>;
}

export const FEED_MAX_BYTES = 5 * 1024 * 1024;
const FEED_MAX_REDIRECTS = 5;

const headerValue = (headers: Record<string, string> | undefined, name: string) => {
  if (!headers) return undefined;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return key ? headers[key] : undefined;
};

/**
 * Android feed fetch with the same safeguards as the Windows server route (review of 1.0.1,
 * finding 5): the address and every redirect hop must be public http(s), redirects are
 * followed by hand, and the response is refused above 5 MB. Android has no DNS API in the
 * WebView, so host names are checked by name and IP literal only.
 */
export async function fetchFeedNative(
  url: string,
  http: NativeHttp,
  opts: { accept?: string; label?: string } = {}
): Promise<string> {
  // The same guarded fetch serves article pages for feed TL;DRs (1.0.4); only the Accept
  // header and the name used in error messages differ.
  const what = opts.label ?? 'The feed';
  let current = new URL(url);
  for (let hop = 0; ; hop++) {
    await assertPublicUrl(current);
    const res = await http.get({
      url: current.href,
      headers: { Accept: opts.accept ?? 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
      responseType: 'text',
      connectTimeout: 15000,
      readTimeout: 20000,
      disableRedirects: true,
    });
    if (res.status >= 300 && res.status < 400) {
      const location = headerValue(res.headers, 'location');
      if (!location) throw new Error(`${what} returned HTTP ${res.status} without a new address.`);
      if (hop >= FEED_MAX_REDIRECTS) throw new OutboundFetchError(`${what} redirected too many times.`, 'too_many_redirects');
      current = new URL(location, current);
      continue;
    }
    if (res.status < 200 || res.status >= 300) throw new Error(`${what} returned HTTP ${res.status}.`);
    const declared = Number(headerValue(res.headers, 'content-length') || '0');
    if (declared > FEED_MAX_BYTES) throw new OutboundFetchError(`${what} is larger than 5 MB.`, 'too_large');
    const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
    if (new TextEncoder().encode(text).length > FEED_MAX_BYTES) {
      throw new OutboundFetchError(`${what} is larger than 5 MB.`, 'too_large');
    }
    return text;
  }
}

async function fetchFeedText(url: string): Promise<string> {
  if (Capacitor.isNativePlatform()) return fetchFeedNative(url, CapacitorHttp as unknown as NativeHttp);
  const res = await fetch('/api/feed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  if (!res.ok) {
    let msg = `Feed request failed (HTTP ${res.status}).`;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      // not JSON
    }
    throw new Error(msg);
  }
  return res.text();
}

/** Plain text from feed HTML: drops tags, scripts and images; collapses whitespace. */
export function feedHtmlToText(html: string, max = 600): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  doc.querySelectorAll('script, style, img, iframe, figure').forEach((n) => n.remove());
  const text = (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text;
}

const childText = (el: Element, ...names: string[]) => {
  for (const name of names) {
    const found = Array.from(el.children).find((c) => c.localName === name || c.nodeName === name);
    if (found?.textContent?.trim()) return found.textContent.trim();
  }
  return '';
};

export function parseFeed(xml: string, feed: Pick<FeedSource, 'id' | 'title'>): { title: string; items: FeedItem[] } {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('This address is not an RSS or Atom feed.');
  const root = doc.documentElement;
  const isAtom = root.localName === 'feed';
  const channel = isAtom ? root : (root.querySelector('channel') ?? root);
  const title = childText(channel, 'title') || feed.title;
  const entries = Array.from(doc.getElementsByTagName(isAtom ? 'entry' : 'item'));
  if (!entries.length && !isAtom && root.localName !== 'rss' && root.localName !== 'RDF') {
    throw new Error('This address is not an RSS or Atom feed.');
  }
  const now = Date.now();
  const items = entries.slice(0, 60).map((e) => {
    let link = '';
    if (isAtom) {
      const links = Array.from(e.children).filter((c) => c.localName === 'link');
      const alt = links.find((l) => !l.getAttribute('rel') || l.getAttribute('rel') === 'alternate') ?? links[0];
      link = alt?.getAttribute('href') ?? '';
    } else {
      link = childText(e, 'link') || childText(e, 'guid');
    }
    const dateText = childText(e, 'pubDate', 'published', 'updated', 'date', 'dc:date');
    const parsedDate = Date.parse(dateText);
    const rawSummary = childText(e, 'description', 'summary', 'content', 'encoded', 'content:encoded');
    const guid = childText(e, 'guid', 'id') || link || childText(e, 'title');
    return {
      id: `${feed.id}|${guid}`,
      feedId: feed.id,
      feedTitle: title,
      title: feedHtmlToText(childText(e, 'title') || '(untitled)', 300),
      link,
      summary: feedHtmlToText(rawSummary),
      publishedAt: Number.isFinite(parsedDate) ? parsedDate : now,
      firstSeenAt: now,
    } satisfies FeedItem;
  });
  return { title, items };
}

export async function fetchFeed(feed: FeedSource): Promise<{ title: string; items: FeedItem[] }> {
  return parseFeed(await fetchFeedText(feed.url), feed);
}

export interface FeedFetchResult {
  sourceId: string;
  fetchedAt: number;
  title?: string;
  items?: FeedItem[];
  error?: string;
}

/** Fetches every feed. Nothing is merged here: see mergeFeedResults. */
export async function fetchAllFeeds(sources: FeedSource[]): Promise<FeedFetchResult[]> {
  return Promise.all(
    sources.map(async (s): Promise<FeedFetchResult> => {
      try {
        const { title, items } = await fetchFeed(s);
        return { sourceId: s.id, fetchedAt: Date.now(), title, items };
      } catch (err) {
        return { sourceId: s.id, fetchedAt: Date.now(), error: err instanceof Error ? err.message : 'Could not load this feed.' };
      }
    })
  );
}

/**
 * Merges fetched results into the LATEST feed state, not the state from when the refresh
 * began (review of 1.0.1: a refresh could undo a removal or a "mark read" made meanwhile).
 * Feeds removed during the refresh stay removed; read flags and first-seen times come from
 * the latest items. Returns the merged lists and the items not seen before.
 */
export function mergeFeedResults(
  latestSources: FeedSource[],
  latestItems: FeedItem[],
  results: FeedFetchResult[]
): { sources: FeedSource[]; items: FeedItem[]; newItems: FeedItem[] } {
  const byId = new Map(results.map((r) => [r.sourceId, r]));
  const known = new Map(latestItems.map((i) => [i.id, i]));
  const newItems: FeedItem[] = [];
  const sources = latestSources.map((s) => {
    const r = byId.get(s.id);
    if (!r) return s;
    if (r.error !== undefined) return { ...s, lastError: r.error };
    for (const item of r.items ?? []) {
      const prev = known.get(item.id);
      if (prev) {
        known.set(item.id, { ...item, firstSeenAt: prev.firstSeenAt, read: prev.read, tldr: prev.tldr });
      } else {
        known.set(item.id, item);
        // A feed's first load is not "new"; only later arrivals are announced.
        if (s.lastFetchedAt) newItems.push(item);
      }
    }
    return { ...s, title: s.title || r.title || s.title, lastFetchedAt: r.fetchedAt, lastError: undefined };
  });
  const liveIds = new Set(sources.map((s) => s.id));
  const items = [...known.values()].filter((i) => liveIds.has(i.feedId));
  return { sources, items, newItems };
}

/** Refreshes every feed; returns the merged list and the items not seen before. */
export async function refreshAllFeeds(
  sources: FeedSource[],
  existing: FeedItem[]
): Promise<{ sources: FeedSource[]; items: FeedItem[]; newItems: FeedItem[] }> {
  return mergeFeedResults(sources, existing, await fetchAllFeeds(sources));
}
