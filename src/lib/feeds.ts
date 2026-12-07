// RSS / Atom security feeds. Feeds and their latest items are kept on this device.
// Windows fetches through the app's local server; Android fetches natively (no browser CORS limits).
import { Capacitor, CapacitorHttp } from '@capacitor/core';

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

async function fetchFeedText(url: string): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({
      url,
      headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
      responseType: 'text',
      connectTimeout: 15000,
      readTimeout: 20000,
    });
    if (res.status < 200 || res.status >= 300) throw new Error(`Feed returned HTTP ${res.status}.`);
    return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
  }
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

/** Refreshes every feed; returns the merged list and the items not seen before. */
export async function refreshAllFeeds(
  sources: FeedSource[],
  existing: FeedItem[]
): Promise<{ sources: FeedSource[]; items: FeedItem[]; newItems: FeedItem[] }> {
  const known = new Map(existing.map((i) => [i.id, i]));
  const newItems: FeedItem[] = [];
  const updatedSources = await Promise.all(
    sources.map(async (s) => {
      try {
        const { title, items } = await fetchFeed(s);
        for (const item of items) {
          const prev = known.get(item.id);
          if (prev) {
            known.set(item.id, { ...item, firstSeenAt: prev.firstSeenAt, read: prev.read });
          } else {
            known.set(item.id, item);
            // A feed's first load is not "new"; only later arrivals are announced.
            if (s.lastFetchedAt) newItems.push(item);
          }
        }
        return { ...s, title: s.title || title, lastFetchedAt: Date.now(), lastError: undefined };
      } catch (err) {
        return { ...s, lastError: err instanceof Error ? err.message : 'Could not load this feed.' };
      }
    })
  );
  const liveIds = new Set(sources.map((s) => s.id));
  const items = [...known.values()].filter((i) => liveIds.has(i.feedId));
  return { sources: updatedSources, items, newItems };
}
