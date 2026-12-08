// RSS / Atom / JSON security feeds. Feeds and their latest items are kept on this device.
// Windows fetches through the app's local server; Android fetches natively (no browser CORS limits).
// 1.0.7: built-in InfoSec Security pack (CISA KEV, NVD CVE API 2.0, 50 RSS sources),
// severity/exploit ranking, deduplication, 500-item offline cache, search/category filtering,
// and Android background alert configuration.
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { assertPublicUrl, OutboundFetchError } from './safeFetch';

export type FeedCategory =
  | 'exploited'
  | 'vulnerabilities'
  | 'threat-research'
  | 'news'
  | 'advisories';

export type SourceCategory = Exclude<FeedCategory, 'exploited'>;

export type FeedSeverity = 'EXPLOITED' | 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

export type FeedSourceKind = 'rss' | 'cisa-kev' | 'nvd-cve';

export type SecurityAlertMode = 'off' | 'kev' | 'kev_critical';

export interface FeedSource {
  id: string;
  url: string;
  title: string;
  addedAt: number;
  lastFetchedAt?: number;
  lastError?: string;
  /** Built-in Security pack metadata (1.0.7). Absent on user-added custom feeds. */
  pack?: 'security';
  kind?: FeedSourceKind;
  category?: SourceCategory;
  /** False when the user switched this source off individually (defaults to true). */
  enabled?: boolean;
}

export interface FeedItem {
  id: string; // feedId + link/guid
  feedId: string;
  feedTitle: string;
  title: string;
  link: string;
  summary: string;
  /** Epoch milliseconds, or 0 when the source gave no usable date (sorted last). */
  publishedAt: number;
  firstSeenAt: number;
  read?: boolean;
  /** Saved TL;DR for this item (1.0.4). */
  tldr?: FeedTldr;
  /** InfoSec Feed metadata (1.0.7). */
  severity?: FeedSeverity;
  category?: SourceCategory;
  cveIds?: string[];
  cvssScore?: number;
  exploited?: boolean;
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
  /** Built-in InfoSec Security pack on/off (1.0.7). */
  securityPackEnabled: boolean;
  /** IDs of Security pack sources the user switched off individually (1.0.7). */
  disabledPackSourceIds: string[];
  /** Background security alert mode for CISA KEV / NVD critical CVEs (1.0.7). */
  securityAlertMode: SecurityAlertMode;
}

export interface SecurityAlertTap {
  itemId?: string;
  cveId?: string;
  link?: string;
  title?: string;
}

export const CISA_KEV_URL =
  'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
export const NVD_CVE_API_URL = 'https://services.nvd.nist.gov/rest/json/cves/2.0';

export const FEED_CATEGORIES: ReadonlyArray<{ id: 'all' | FeedCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'exploited', label: 'Exploited' },
  { id: 'vulnerabilities', label: 'Vulnerabilities' },
  { id: 'threat-research', label: 'Threat research' },
  { id: 'news', label: 'News' },
  { id: 'advisories', label: 'Advisories' },
];

export interface SecurityPackDefinition {
  id: string;
  title: string;
  url: string;
  kind: FeedSourceKind;
  category: SourceCategory;
}

/**
 * Built-in InfoSec Feed 1.3.0 Security pack (1.0.7): CISA KEV, NVD CVE API 2.0, and 50
 * HTTPS security RSS/Atom sources. GitHub repositories are intentionally left out.
 */
export const SECURITY_PACK_SOURCES: ReadonlyArray<SecurityPackDefinition> = [
  // Structured vulnerability feeds
  { id: 'sec:cisa-kev', title: 'CISA KEV (Known Exploited)', url: CISA_KEV_URL, kind: 'cisa-kev', category: 'advisories' },
  { id: 'sec:nvd-cve', title: 'NVD Recent Critical & High CVEs', url: NVD_CVE_API_URL, kind: 'nvd-cve', category: 'vulnerabilities' },

  // Advisories
  { id: 'sec:cisa-advisories', title: 'CISA Cybersecurity Advisories', url: 'https://www.cisa.gov/cybersecurity-advisories/all.xml', kind: 'rss', category: 'advisories' },
  { id: 'sec:ncsc-uk', title: 'NCSC UK', url: 'https://www.ncsc.gov.uk/api/1/services/v1/all-rss-feed.xml', kind: 'rss', category: 'advisories' },
  { id: 'sec:msrc', title: 'Microsoft MSRC', url: 'https://api.msrc.microsoft.com/update-guide/rss', kind: 'rss', category: 'advisories' },
  { id: 'sec:zdi', title: 'Zero Day Initiative', url: 'https://www.zerodayinitiative.com/rss/published/', kind: 'rss', category: 'advisories' },
  { id: 'sec:jpcert', title: 'JPCERT/CC', url: 'https://blogs.jpcert.or.jp/en/atom.xml', kind: 'rss', category: 'advisories' },
  { id: 'sec:full-disclosure', title: 'Full Disclosure', url: 'https://seclists.org/rss/fulldisclosure.rss', kind: 'rss', category: 'advisories' },
  { id: 'sec:exploit-db', title: 'Exploit-DB', url: 'https://www.exploit-db.com/rss.xml', kind: 'rss', category: 'vulnerabilities' },

  // Threat research
  { id: 'sec:talos', title: 'Cisco Talos', url: 'https://blog.talosintelligence.com/rss/', kind: 'rss', category: 'threat-research' },
  { id: 'sec:unit42', title: 'Palo Alto Unit 42', url: 'https://unit42.paloaltonetworks.com/feed/', kind: 'rss', category: 'threat-research' },
  { id: 'sec:microsoft-security', title: 'Microsoft Security Blog', url: 'https://www.microsoft.com/en-us/security/blog/feed/', kind: 'rss', category: 'threat-research' },
  { id: 'sec:crowdstrike', title: 'CrowdStrike', url: 'https://www.crowdstrike.com/en-us/blog/feed/', kind: 'rss', category: 'threat-research' },
  { id: 'sec:sentinelone', title: 'SentinelOne Labs', url: 'https://www.sentinelone.com/labs/feed/', kind: 'rss', category: 'threat-research' },
  { id: 'sec:eset', title: 'ESET WeLiveSecurity', url: 'https://www.welivesecurity.com/en/rss/feed/', kind: 'rss', category: 'threat-research' },
  { id: 'sec:checkpoint', title: 'Check Point Research', url: 'https://research.checkpoint.com/feed/', kind: 'rss', category: 'threat-research' },
  { id: 'sec:trendmicro', title: 'Trend Micro Research', url: 'https://feeds.feedburner.com/TrendMicroResearch', kind: 'rss', category: 'threat-research' },
  { id: 'sec:huntress', title: 'Huntress', url: 'https://www.huntress.com/blog/rss.xml', kind: 'rss', category: 'threat-research' },
  { id: 'sec:rapid7', title: 'Rapid7', url: 'https://www.rapid7.com/blog/rss/', kind: 'rss', category: 'threat-research' },
  { id: 'sec:redcanary', title: 'Red Canary', url: 'https://redcanary.com/blog/feed/', kind: 'rss', category: 'threat-research' },
  { id: 'sec:malwarebytes', title: 'Malwarebytes Labs', url: 'https://www.malwarebytes.com/blog/feed/index.xml', kind: 'rss', category: 'threat-research' },
  { id: 'sec:elastic', title: 'Elastic Security Labs', url: 'https://www.elastic.co/security-labs/rss/feed.xml', kind: 'rss', category: 'threat-research' },
  // Review fix: Google's /en-us/ address returns 404; InfoSec 1.3.0's address works.
  { id: 'sec:bitdefender', title: 'Bitdefender Labs', url: 'https://www.bitdefender.com/blog/api/rss/labs/', kind: 'rss', category: 'threat-research' },
  { id: 'sec:objective-see', title: 'Objective-See', url: 'https://objective-see.org/rss.xml', kind: 'rss', category: 'threat-research' },

  // News
  { id: 'sec:the-hacker-news', title: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews', kind: 'rss', category: 'news' },
  { id: 'sec:bleepingcomputer', title: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/', kind: 'rss', category: 'news' },
  { id: 'sec:the-record', title: 'The Record', url: 'https://therecord.media/feed', kind: 'rss', category: 'news' },
  { id: 'sec:securityweek', title: 'SecurityWeek', url: 'https://www.securityweek.com/feed/', kind: 'rss', category: 'news' },
  { id: 'sec:darkreading', title: 'Dark Reading', url: 'https://www.darkreading.com/rss.xml', kind: 'rss', category: 'news' },
  { id: 'sec:infosecurity-mag', title: 'Infosecurity Magazine', url: 'https://www.infosecurity-magazine.com/rss/news/', kind: 'rss', category: 'news' },
  { id: 'sec:cyberscoop', title: 'CyberScoop', url: 'https://cyberscoop.com/feed/', kind: 'rss', category: 'news' },
  { id: 'sec:the-register', title: 'The Register Security', url: 'https://www.theregister.com/security/headlines.atom', kind: 'rss', category: 'news' },
  { id: 'sec:helpnetsecurity', title: 'Help Net Security', url: 'https://www.helpnetsecurity.com/feed/', kind: 'rss', category: 'news' },
  { id: 'sec:krebs', title: 'Krebs on Security', url: 'https://krebsonsecurity.com/feed/', kind: 'rss', category: 'news' },
  { id: 'sec:graham-cluley', title: 'Graham Cluley', url: 'https://grahamcluley.com/feed/', kind: 'rss', category: 'news' },

  // Deep vulnerability research & practitioner blogs
  { id: 'sec:project-zero', title: 'Google Project Zero', url: 'https://googleprojectzero.blogspot.com/feeds/posts/default', kind: 'rss', category: 'vulnerabilities' },
  { id: 'sec:google-security', title: 'Google Security Blog', url: 'https://security.googleblog.com/feeds/posts/default', kind: 'rss', category: 'threat-research' },
  { id: 'sec:portswigger', title: 'PortSwigger Research', url: 'https://portswigger.net/research/rss', kind: 'rss', category: 'vulnerabilities' },
  { id: 'sec:watchtowr', title: 'watchTowr Labs', url: 'https://labs.watchtowr.com/rss/', kind: 'rss', category: 'vulnerabilities' },
  { id: 'sec:cloudflare', title: 'Cloudflare Security Blog', url: 'https://blog.cloudflare.com/tag/security/rss/', kind: 'rss', category: 'threat-research' },
  { id: 'sec:schneier', title: 'Schneier on Security', url: 'https://www.schneier.com/feed/atom/', kind: 'rss', category: 'news' },
  { id: 'sec:troy-hunt', title: 'Troy Hunt', url: 'https://www.troyhunt.com/rss/', kind: 'rss', category: 'news' },
  { id: 'sec:trail-of-bits', title: 'Trail of Bits', url: 'https://blog.trailofbits.com/index.xml', kind: 'rss', category: 'threat-research' },
  { id: 'sec:qualys', title: 'Qualys Security Blog', url: 'https://blog.qualys.com/feed', kind: 'rss', category: 'vulnerabilities' },
  { id: 'sec:tenable', title: 'Tenable Blog', url: 'https://www.tenable.com/blog/feed', kind: 'rss', category: 'vulnerabilities' },
  // Review fix: Google's /api/feed/blog address returns 404; InfoSec 1.3.0's address works.
  { id: 'sec:wiz', title: 'Wiz Security Blog', url: 'https://www.wiz.io/blog/rss.xml', kind: 'rss', category: 'threat-research' },
  { id: 'sec:snyk', title: 'Snyk Security Blog', url: 'https://snyk.io/blog/feed/', kind: 'rss', category: 'vulnerabilities' },
  { id: 'sec:horizon3', title: 'Horizon3.ai', url: 'https://www.horizon3.ai/feed/', kind: 'rss', category: 'vulnerabilities' },
  { id: 'sec:assetnote', title: 'Assetnote Research', url: 'https://www.assetnote.io/resources/research/rss.xml', kind: 'rss', category: 'vulnerabilities' },
  { id: 'sec:sans-isc', title: 'SANS Internet Storm Center', url: 'https://isc.sans.edu/rssfeed_full.xml', kind: 'rss', category: 'threat-research' },
  { id: 'sec:reddit-netsec', title: 'r/netsec', url: 'https://www.reddit.com/r/netsec/.rss', kind: 'rss', category: 'threat-research' },
  { id: 'sec:reddit-blueteamsec', title: 'r/blueteamsec', url: 'https://www.reddit.com/r/blueteamsec/.rss', kind: 'rss', category: 'threat-research' },
];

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

export const MAX_ITEMS = 500;
export const HOUR_MS = 60 * 60 * 1000;
export const MAX_SECURITY_ALERTS_PER_CHECK = 5;

export const RANK_BOOST_HOURS = {
  EXPLOITED: 72,
  CRITICAL: 18,
  HIGH: 5,
  GITHUB: -30,
} as const;

const SEVERITY_PRIORITY: Record<FeedSeverity, number> = {
  EXPLOITED: 5,
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
  INFO: 0,
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export const loadFeedSettings = (): FeedSettings => {
  const saved = readJson<Partial<FeedSettings>>(SETTINGS_KEY, {});
  const mode: SecurityAlertMode =
    saved.securityAlertMode === 'kev' || saved.securityAlertMode === 'kev_critical'
      ? saved.securityAlertMode
      : 'off';
  return {
    autoRefreshMinutes: typeof saved.autoRefreshMinutes === 'number' ? saved.autoRefreshMinutes : 30,
    notifyNew: typeof saved.notifyNew === 'boolean' ? saved.notifyNew : true,
    securityPackEnabled: typeof saved.securityPackEnabled === 'boolean' ? saved.securityPackEnabled : true,
    disabledPackSourceIds: Array.isArray(saved.disabledPackSourceIds)
      ? saved.disabledPackSourceIds.filter((x): x is string => typeof x === 'string')
      : [],
    securityAlertMode: mode,
  };
};

export const saveFeedSettings = (s: FeedSettings) => writeJson(SETTINGS_KEY, s);

/**
 * Combines stored user feeds with the built-in Security pack according to `settings`.
 * Existing custom feeds are preserved untouched; if a user already followed a pack URL
 * manually before 1.0.7, that custom entry is kept without creating a duplicate source.
 */
export function reconcileFeedSources(stored: FeedSource[], settings: FeedSettings): FeedSource[] {
  const custom = stored.filter((s) => s.pack !== 'security');
  const prevPackById = new Map(stored.filter((s) => s.pack === 'security').map((s) => [s.id, s]));
  const customUrls = new Set(custom.map((s) => canonicalItemUrl(s.url)));
  if (!settings.securityPackEnabled) return custom;

  const disabled = new Set(settings.disabledPackSourceIds);
  const packSources: FeedSource[] = [];
  for (const def of SECURITY_PACK_SOURCES) {
    if (customUrls.has(canonicalItemUrl(def.url))) continue;
    const prev = prevPackById.get(def.id);
    packSources.push({
      id: def.id,
      url: def.url,
      title: def.title,
      addedAt: prev?.addedAt ?? 0,
      lastFetchedAt: prev?.lastFetchedAt,
      lastError: prev?.lastError,
      pack: 'security',
      kind: def.kind,
      category: def.category,
      enabled: !disabled.has(def.id),
    });
  }
  return [...packSources, ...custom];
}

export const loadFeedSources = () => reconcileFeedSources(readJson<FeedSource[]>(SOURCES_KEY, []), loadFeedSettings());
export const saveFeedSources = (s: FeedSource[]) => writeJson(SOURCES_KEY, s);
export const loadFeedItems = () => readJson<FeedItem[]>(ITEMS_KEY, []);
export const saveFeedItems = (items: FeedItem[]) => writeJson(ITEMS_KEY, dedupeAndRankItems(items, MAX_ITEMS));

export function normaliseFeedUrl(input: string): string {
  let u = input.trim();
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  const parsed = new URL(u);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Use an http or https feed address.');
  return parsed.href;
}

// ---------- Severity, CVE extraction, ranking & deduplication (1.0.7) ----------

const CVE_RE = /\bCVE-\d{4}-\d{4,7}\b/gi;

export function extractCveIds(text: string): string[] {
  const seen = new Set<string>();
  for (const m of text.match(CVE_RE) ?? []) seen.add(m.toUpperCase());
  return [...seen];
}

export function inferSeverityFromText(text: string): FeedSeverity {
  if (/\b(?:actively\s+exploited|exploited\s+in\s+the\s+wild|cisa\s+kev|known\s+exploited\s+vulnerabilit|under\s+active\s+exploitation)\b/i.test(text)) {
    return 'EXPLOITED';
  }
  if (/\b(?:critical(?:\s+(?:flaw|vuln\w*|rce|bug|patch|update|security|cve))?|cvss\s*(?:v?[34](?:\.\d)?)?\s*[:=]?\s*(?:9\.\d|10(?:\.0)?)|remote\s+code\s+execution|pre-?auth\s+rce|unauthenticated\s+rce|zero-?day|0-?day)\b/i.test(text)) {
    return 'CRITICAL';
  }
  if (/\b(?:high[- ]severity|cvss\s*(?:v?[34](?:\.\d)?)?\s*[:=]?\s*[78]\.\d|privilege\s+escalation|auth(?:entication)?\s+bypass|sql\s+injection|ransomware|supply[- ]chain\s+attack|backdoor|apt\d+|malware\s+campaign)\b/i.test(text)) {
    return 'HIGH';
  }
  if (/\b(?:medium[- ]severity|moderate[- ]severity|cvss\s*(?:v?[34](?:\.\d)?)?\s*[:=]?\s*[456]\.\d|cross-?site\s+scripting|xss|csrf|denial\s+of\s+service)\b/i.test(text)) {
    return 'MEDIUM';
  }
  return 'INFO';
}

export function effectiveSeverity(item: Pick<FeedItem, 'severity' | 'exploited' | 'title' | 'summary'>): FeedSeverity {
  if (item.exploited || item.severity === 'EXPLOITED') return 'EXPLOITED';
  if (item.severity) return item.severity;
  return inferSeverityFromText(`${item.title} ${item.summary}`);
}

export function effectiveCategory(item: Pick<FeedItem, 'category' | 'feedId' | 'feedTitle' | 'title' | 'cveIds'>): SourceCategory {
  if (item.category) return item.category;
  const pack = SECURITY_PACK_SOURCES.find((s) => s.id === item.feedId);
  if (pack) return pack.category;
  const hay = `${item.feedTitle} ${item.title}`.toLowerCase();
  if (/\b(?:cisa|ncsc|msrc|advisory|advisories|cert|jpcert)\b/.test(hay)) return 'advisories';
  if ((item.cveIds?.length ?? 0) > 0 || /\bcve-\d{4}-\d{4,7}\b/i.test(item.title)) return 'vulnerabilities';
  return 'news';
}

export function isGitHubItem(item: Pick<FeedItem, 'link' | 'feedTitle'>): boolean {
  try {
    if (item.link) {
      const host = new URL(item.link).hostname.toLowerCase();
      if (host === 'github.com' || host.endsWith('.github.com')) return true;
    }
  } catch {
    // ignore invalid URL
  }
  return /\bgithub\b/i.test(item.feedTitle);
}

/**
 * Ranking score: publish time plus severity boost (EXPLOITED +72h, CRITICAL +18h, HIGH +5h,
 * GitHub -30h). Undated items (publishedAt <= 0) return -Infinity so they always sort last.
 */
export function rankScore(
  item: Pick<FeedItem, 'publishedAt' | 'severity' | 'exploited' | 'link' | 'feedTitle' | 'title' | 'summary'>
): number {
  if (!Number.isFinite(item.publishedAt) || item.publishedAt <= 0) return -Infinity;
  const sev = effectiveSeverity(item);
  let boostHours = 0;
  if (sev === 'EXPLOITED') boostHours = RANK_BOOST_HOURS.EXPLOITED;
  else if (sev === 'CRITICAL') boostHours = RANK_BOOST_HOURS.CRITICAL;
  else if (sev === 'HIGH') boostHours = RANK_BOOST_HOURS.HIGH;
  if (isGitHubItem(item)) boostHours += RANK_BOOST_HOURS.GITHUB;
  return item.publishedAt + boostHours * HOUR_MS;
}

export function compareRankedItems(a: FeedItem, b: FeedItem): number {
  const sa = rankScore(a);
  const sb = rankScore(b);
  if (sa !== sb) {
    if (sa === -Infinity) return 1;
    if (sb === -Infinity) return -1;
    return sb - sa;
  }
  const sevDiff = SEVERITY_PRIORITY[effectiveSeverity(b)] - SEVERITY_PRIORITY[effectiveSeverity(a)];
  if (sevDiff !== 0) return sevDiff;
  if (b.publishedAt !== a.publishedAt) return b.publishedAt - a.publishedAt;
  return a.id.localeCompare(b.id);
}

export function canonicalItemUrl(link: string): string {
  const trimmed = (link || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    const keep: Array<[string, string]> = [];
    u.searchParams.forEach((v, k) => {
      if (!/^(?:utm_|fbclid|gclid|mc_cid|mc_eid|ref|ref_src)/i.test(k)) keep.push([k, v]);
    });
    keep.sort(([a], [b]) => a.localeCompare(b));
    const qs = keep.map(([k, v]) => `${k}=${v}`).join('&');
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.hostname.toLowerCase()}${path}${qs ? `?${qs}` : ''}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

function normTitleKey(title: string): string {
  const cleaned = title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return cleaned.length >= 28 ? cleaned : '';
}

function structuredCveKey(item: FeedItem): string {
  if (item.feedId === 'sec:cisa-kev' || item.feedId === 'sec:nvd-cve') {
    const cve = item.cveIds?.[0] ?? extractCveIds(item.title)[0];
    return cve ? cve.toUpperCase() : '';
  }
  return '';
}

function mergeDuplicate(winner: FeedItem, dup: FeedItem): FeedItem {
  const winSev = effectiveSeverity(winner);
  const dupSev = effectiveSeverity(dup);
  const bestSeverity = SEVERITY_PRIORITY[dupSev] > SEVERITY_PRIORITY[winSev] ? dupSev : winSev;
  const cves = [...new Set([...(winner.cveIds ?? []), ...(dup.cveIds ?? [])])];
  return {
    ...winner,
    severity: bestSeverity,
    exploited: Boolean(winner.exploited || dup.exploited || bestSeverity === 'EXPLOITED'),
    cvssScore: winner.cvssScore ?? dup.cvssScore,
    cveIds: cves.length ? cves : winner.cveIds,
    read: Boolean(winner.read || dup.read),
    tldr: winner.tldr ?? dup.tldr,
    firstSeenAt: Math.min(winner.firstSeenAt || dup.firstSeenAt, dup.firstSeenAt || winner.firstSeenAt),
    publishedAt: winner.publishedAt > 0 ? winner.publishedAt : dup.publishedAt,
  };
}

/**
 * Removes duplicates (by id, canonical URL, structured KEV/NVD CVE ID, or identical long title),
 * keeps the higher-ranked copy while preserving read/TL;DR state, ranks by boost score with
 * undated items last, and caps at `limit` (500) items for offline reading.
 */
export function dedupeAndRankItems(items: FeedItem[], limit = MAX_ITEMS): FeedItem[] {
  const ordered = [...items].sort(compareRankedItems);
  const out: FeedItem[] = [];
  const byId = new Map<string, number>();
  const byUrl = new Map<string, number>();
  const byTitle = new Map<string, number>();
  const byCve = new Map<string, number>();

  for (const item of ordered) {
    const urlKey = canonicalItemUrl(item.link);
    const titleKey = normTitleKey(item.title);
    const cveKey = structuredCveKey(item);
    const existingIdx =
      byId.get(item.id) ??
      (cveKey ? byCve.get(cveKey) : undefined) ??
      (urlKey ? byUrl.get(urlKey) : undefined) ??
      (titleKey ? byTitle.get(titleKey) : undefined);

    if (existingIdx !== undefined) {
      out[existingIdx] = mergeDuplicate(out[existingIdx], item);
      if (urlKey && !byUrl.has(urlKey)) byUrl.set(urlKey, existingIdx);
      if (titleKey && !byTitle.has(titleKey)) byTitle.set(titleKey, existingIdx);
      if (cveKey && !byCve.has(cveKey)) byCve.set(cveKey, existingIdx);
      continue;
    }

    const idx = out.length;
    out.push(item);
    byId.set(item.id, idx);
    if (urlKey) byUrl.set(urlKey, idx);
    if (titleKey) byTitle.set(titleKey, idx);
    if (cveKey) byCve.set(cveKey, idx);
  }

  return out.sort(compareRankedItems).slice(0, limit);
}

/**
 * Offline filter combining category chips, text search (CVE ID, title, summary, source, TL;DR),
 * source filter, and unread-only toggle.
 */
export function filterFeedItems(
  items: FeedItem[],
  opts: {
    category?: 'all' | FeedCategory;
    query?: string;
    feedId?: string;
    unreadOnly?: boolean;
  }
): FeedItem[] {
  const category = opts.category ?? 'all';
  const feedId = opts.feedId ?? 'all';
  const unreadOnly = Boolean(opts.unreadOnly);
  const tokens = (opts.query ?? '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return items
    .filter((item) => {
      if (feedId !== 'all' && item.feedId !== feedId) return false;
      if (unreadOnly && item.read) return false;
      if (category === 'exploited') {
        if (effectiveSeverity(item) !== 'EXPLOITED') return false;
      } else if (category !== 'all') {
        if (effectiveCategory(item) !== category) return false;
      }
      if (tokens.length > 0) {
        const hay = [
          ...(item.cveIds ?? []),
          item.title,
          item.summary,
          item.feedTitle,
          ...(item.tldr?.lines ?? []),
        ]
          .join(' ')
          .toLowerCase();
        for (const tok of tokens) {
          if (!hay.includes(tok)) return false;
        }
      }
      return true;
    })
    .sort(compareRankedItems);
}

// ---------- Alert policy (1.0.7) ----------

export function alertKeyOf(item: Pick<FeedItem, 'id' | 'cveIds' | 'severity' | 'exploited' | 'title' | 'summary'>): string {
  const sev = effectiveSeverity(item);
  const cve = item.cveIds?.[0]?.toUpperCase() ?? extractCveIds(item.title)[0];
  return cve ? `${sev}:${cve}` : `${sev}:${item.id}`;
}

export interface SecurityAlertEvaluation {
  alerts: FeedItem[];
  nextSeenIds: string[];
}

/**
 * Decides which items fire security alerts:
 * - Modes: 'off' (none), 'kev' (EXPLOITED only), 'kev_critical' (EXPLOITED + CRITICAL).
 * - Turning alerts on (`initializeOnly: true`) marks all current items as seen so old ones never fire.
 * - At most `maxPerCheck` (5) alerts per check, exploited items first.
 */
export function evaluateSecurityAlerts(
  mode: SecurityAlertMode,
  candidates: FeedItem[],
  seenIds: Iterable<string>,
  opts: { initializeOnly?: boolean; maxPerCheck?: number } = {}
): SecurityAlertEvaluation {
  const seen = new Set<string>(seenIds);
  if (mode === 'off') return { alerts: [], nextSeenIds: [...seen] };

  const eligible = candidates.filter((item) => {
    const sev = effectiveSeverity(item);
    return mode === 'kev' ? sev === 'EXPLOITED' : sev === 'EXPLOITED' || sev === 'CRITICAL';
  });

  const ordered = [...eligible].sort((a, b) => {
    const aExp = effectiveSeverity(a) === 'EXPLOITED' ? 1 : 0;
    const bExp = effectiveSeverity(b) === 'EXPLOITED' ? 1 : 0;
    if (aExp !== bExp) return bExp - aExp;
    return compareRankedItems(a, b);
  });

  if (opts.initializeOnly) {
    for (const item of ordered) seen.add(alertKeyOf(item));
    return { alerts: [], nextSeenIds: [...seen] };
  }

  const max = opts.maxPerCheck ?? MAX_SECURITY_ALERTS_PER_CHECK;
  const unseen = ordered.filter((item) => !seen.has(alertKeyOf(item)));
  const alerts = unseen.slice(0, max);
  for (const item of ordered) seen.add(alertKeyOf(item));
  return { alerts, nextSeenIds: [...seen] };
}

// ---------- Guarded fetch ----------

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
      headers: {
        Accept:
          opts.accept ??
          'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, */*',
      },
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

export async function fetchFeedText(url: string, accept?: string): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    return fetchFeedNative(url, CapacitorHttp as unknown as NativeHttp, accept ? { accept } : {});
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

// ---------- Parsers: RSS/Atom, CISA KEV JSON, NVD CVE API 2.0 JSON ----------

/** Plain text from feed HTML: drops tags, scripts and images; collapses whitespace. */
export function feedHtmlToText(html: string, max = 600): string {
  if (typeof DOMParser === 'undefined') {
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text;
  }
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

export function parseFeed(
  xml: string,
  feed: Pick<FeedSource, 'id' | 'title' | 'category'>
): { title: string; items: FeedItem[] } {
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
    const cleanTitle = feedHtmlToText(childText(e, 'title') || '(untitled)', 300);
    const cleanSummary = feedHtmlToText(rawSummary);
    const cveIds = extractCveIds(`${cleanTitle} ${cleanSummary}`);
    const severity = inferSeverityFromText(`${cleanTitle} ${cleanSummary}`);
    return {
      id: `${feed.id}|${guid}`,
      feedId: feed.id,
      feedTitle: title,
      title: cleanTitle,
      link,
      summary: cleanSummary,
      // Undated items get 0 so ranking puts them last instead of bumping them to "now".
      publishedAt: Number.isFinite(parsedDate) ? parsedDate : 0,
      firstSeenAt: now,
      severity,
      exploited: severity === 'EXPLOITED',
      category: feed.category ?? effectiveCategory({ feedId: feed.id, feedTitle: title, title: cleanTitle, cveIds }),
      cveIds: cveIds.length ? cveIds : undefined,
    } satisfies FeedItem;
  });

  return { title, items };
}

interface RawKevEntry {
  cveID?: string;
  vendorProject?: string;
  product?: string;
  vulnerabilityName?: string;
  dateAdded?: string;
  shortDescription?: string;
  requiredAction?: string;
  dueDate?: string;
  knownRansomwareCampaignUse?: string;
  notes?: string;
}

/** Parses CISA's Known Exploited Vulnerabilities JSON catalog; every item is marked EXPLOITED. */
export function parseCisaKev(
  jsonText: string,
  feed: Pick<FeedSource, 'id' | 'title'>,
  opts: { maxItems?: number; now?: number } = {}
): { title: string; items: FeedItem[] } {
  let parsed: { title?: string; vulnerabilities?: unknown };
  try {
    parsed = JSON.parse(jsonText) as { title?: string; vulnerabilities?: unknown };
  } catch {
    throw new Error('CISA KEV did not return valid JSON.');
  }
  if (!Array.isArray(parsed.vulnerabilities)) {
    throw new Error('CISA KEV JSON is missing the vulnerabilities list.');
  }

  const now = opts.now ?? Date.now();
  const maxItems = opts.maxItems ?? 80;
  const feedTitle = feed.title || parsed.title || 'CISA KEV (Known Exploited)';

  const rawEntries = (parsed.vulnerabilities as RawKevEntry[])
    .filter((v) => typeof v?.cveID === 'string' && v.cveID.trim().length > 0)
    .map((v) => {
      const dateStr = typeof v.dateAdded === 'string' ? v.dateAdded.trim() : '';
      const ts = dateStr ? Date.parse(/T/.test(dateStr) ? dateStr : `${dateStr}T00:00:00Z`) : NaN;
      return { v, publishedAt: Number.isFinite(ts) ? ts : 0 };
    })
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, maxItems);

  const items: FeedItem[] = rawEntries.map(({ v, publishedAt }) => {
    const cve = v.cveID!.trim().toUpperCase();
    const vendor = (v.vendorProject ?? '').trim();
    const product = (v.product ?? '').trim();
    const vulnName = (v.vulnerabilityName ?? '').trim();
    const prefix = [vendor, product].filter(Boolean).join(' ');
    const headline =
      vulnName && prefix && !vulnName.toLowerCase().includes(product.toLowerCase())
        ? `${cve}: ${prefix} — ${vulnName}`
        : `${cve}: ${vulnName || prefix || 'Known exploited vulnerability'}`;

    const parts: string[] = [];
    if (v.shortDescription?.trim()) parts.push(v.shortDescription.trim());
    if (v.requiredAction?.trim()) {
      const due = v.dueDate?.trim() ? ` (Due ${v.dueDate.trim()})` : '';
      parts.push(`Action: ${v.requiredAction.trim()}${due}`);
    }
    if (v.knownRansomwareCampaignUse === 'Known') parts.push('Known ransomware campaign use.');

    const noteLink = (v.notes ?? '').match(/https:\/\/[^\s;),]+/i)?.[0];
    const link = noteLink ?? `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cve)}`;

    return {
      id: `${feed.id}|${cve}`,
      feedId: feed.id,
      feedTitle,
      title: headline,
      link,
      summary: parts.join(' ').slice(0, 600),
      publishedAt,
      firstSeenAt: now,
      severity: 'EXPLOITED',
      exploited: true,
      category: 'advisories',
      cveIds: [cve],
    };
  });

  return { title: feedTitle, items };
}

interface RawNvdMetric {
  cvssData?: { baseScore?: number; baseSeverity?: string };
  baseSeverity?: string;
}

interface RawNvdWrapper {
  cve?: {
    id?: string;
    published?: string;
    lastModified?: string;
    descriptions?: Array<{ lang?: string; value?: string }>;
    metrics?: {
      cvssMetricV40?: RawNvdMetric[];
      cvssMetricV31?: RawNvdMetric[];
      cvssMetricV30?: RawNvdMetric[];
      cvssMetricV2?: RawNvdMetric[];
    };
  };
}

function parseNvdTimestamp(raw?: string): number {
  if (!raw || typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const iso = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed) ? trimmed : `${trimmed}Z`;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : 0;
}

function extractNvdCvss(metrics?: NonNullable<RawNvdWrapper['cve']>['metrics']): {
  severity: FeedSeverity;
  score?: number;
} {
  if (!metrics) return { severity: 'INFO' };
  const buckets = [
    ...(metrics.cvssMetricV40 ?? []),
    ...(metrics.cvssMetricV31 ?? []),
    ...(metrics.cvssMetricV30 ?? []),
    ...(metrics.cvssMetricV2 ?? []),
  ];
  let bestSeverity: FeedSeverity = 'INFO';
  let bestScore: number | undefined;
  for (const m of buckets) {
    const score = typeof m.cvssData?.baseScore === 'number' ? m.cvssData.baseScore : undefined;
    const rawSev = (m.cvssData?.baseSeverity ?? m.baseSeverity ?? '').toUpperCase();
    let sev: FeedSeverity = 'INFO';
    if (rawSev === 'CRITICAL' || (score !== undefined && score >= 9.0)) sev = 'CRITICAL';
    else if (rawSev === 'HIGH' || (score !== undefined && score >= 7.0)) sev = 'HIGH';
    else if (rawSev === 'MEDIUM' || (score !== undefined && score >= 4.0)) sev = 'MEDIUM';
    else if (rawSev === 'LOW' || (score !== undefined && score > 0)) sev = 'LOW';
    if (SEVERITY_PRIORITY[sev] > SEVERITY_PRIORITY[bestSeverity] || (sev === bestSeverity && (score ?? 0) > (bestScore ?? 0))) {
      bestSeverity = sev;
      bestScore = score;
    }
  }
  return { severity: bestSeverity, score: bestScore };
}

/** Parses NVD CVE API 2.0 JSON, keeping CRITICAL and HIGH vulnerabilities (or CRITICAL only). */
export function parseNvdCves(
  jsonText: string,
  feed: Pick<FeedSource, 'id' | 'title'>,
  opts: { minSeverity?: 'HIGH' | 'CRITICAL'; maxItems?: number; now?: number } = {}
): { title: string; items: FeedItem[] } {
  let parsed: { vulnerabilities?: unknown };
  try {
    parsed = JSON.parse(jsonText) as { vulnerabilities?: unknown };
  } catch {
    throw new Error('NVD CVE API did not return valid JSON.');
  }
  if (!Array.isArray(parsed.vulnerabilities)) {
    throw new Error('NVD CVE API JSON is missing the vulnerabilities list.');
  }

  const now = opts.now ?? Date.now();
  const minSev = opts.minSeverity ?? 'HIGH';
  const maxItems = opts.maxItems ?? 100;
  const feedTitle = feed.title || 'NVD Recent Critical & High CVEs';
  const items: FeedItem[] = [];

  for (const entry of parsed.vulnerabilities as RawNvdWrapper[]) {
    const cve = entry?.cve;
    const cveId = typeof cve?.id === 'string' ? cve.id.trim().toUpperCase() : '';
    if (!cveId) continue;

    const { severity, score } = extractNvdCvss(cve?.metrics);
    if (minSev === 'CRITICAL' && severity !== 'CRITICAL') continue;
    if (minSev === 'HIGH' && severity !== 'CRITICAL' && severity !== 'HIGH') continue;

    const descs = Array.isArray(cve?.descriptions) ? cve.descriptions : [];
    const desc =
      descs.find((d) => d.lang?.toLowerCase() === 'en' && d.value?.trim())?.value?.trim() ??
      descs.find((d) => d.value?.trim())?.value?.trim() ??
      '';
    const cleanDesc = desc.replace(/\s+/g, ' ').trim();
    const shortLine = cleanDesc.length > 140 ? `${cleanDesc.slice(0, 137).replace(/\s+\S*$/, '')}…` : cleanDesc;
    const scoreTag = score !== undefined ? ` ${score.toFixed(1)}` : '';
    const title = shortLine ? `${cveId} (${severity}${scoreTag}) — ${shortLine}` : `${cveId} (${severity}${scoreTag})`;

    items.push({
      id: `${feed.id}|${cveId}`,
      feedId: feed.id,
      feedTitle,
      title,
      link: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cveId)}`,
      summary: cleanDesc.slice(0, 600),
      publishedAt: parseNvdTimestamp(cve?.published),
      firstSeenAt: now,
      severity,
      exploited: false,
      category: 'vulnerabilities',
      cveIds: [cveId],
      cvssScore: score,
    });
  }

  return {
    title: feedTitle,
    items: items.sort(compareRankedItems).slice(0, maxItems),
  };
}

/** Builds an NVD CVE API 2.0 URL for recent CRITICAL or HIGH CVEs over the last `days` days. */
export function buildNvdRecentUrl(severity: 'CRITICAL' | 'HIGH', days = 14, now = Date.now()): string {
  const end = new Date(now).toISOString();
  const start = new Date(now - days * 24 * HOUR_MS).toISOString();
  const params = new URLSearchParams({
    pubStartDate: start,
    pubEndDate: end,
    cvssV3Severity: severity,
    resultsPerPage: '50',
  });
  return `${NVD_CVE_API_URL}?${params.toString()}`;
}

export async function fetchFeed(feed: FeedSource): Promise<{ title: string; items: FeedItem[] }> {
  if (feed.kind === 'cisa-kev') {
    const json = await fetchFeedText(feed.url, 'application/json, */*');
    return parseCisaKev(json, feed);
  }
  if (feed.kind === 'nvd-cve') {
    const critJson = await fetchFeedText(buildNvdRecentUrl('CRITICAL'), 'application/json, */*');
    const crit = parseNvdCves(critJson, feed, { minSeverity: 'CRITICAL' });
    let highItems: FeedItem[] = [];
    try {
      const highJson = await fetchFeedText(buildNvdRecentUrl('HIGH'), 'application/json, */*');
      highItems = parseNvdCves(highJson, feed, { minSeverity: 'HIGH' }).items;
    } catch {
      // Keep CRITICAL CVEs even if NVD rate-limits the second query.
    }
    return { title: crit.title, items: dedupeAndRankItems([...crit.items, ...highItems], 100) };
  }
  return parseFeed(await fetchFeedText(feed.url), feed);
}

export interface FeedFetchResult {
  sourceId: string;
  fetchedAt: number;
  title?: string;
  items?: FeedItem[];
  error?: string;
}

const FETCH_CONCURRENCY = 6;

/** Fetches every enabled feed with bounded concurrency. Nothing is merged here: see mergeFeedResults. */
export async function fetchAllFeeds(sources: FeedSource[]): Promise<FeedFetchResult[]> {
  const active = sources.filter((s) => s.enabled !== false);
  const results: FeedFetchResult[] = new Array(active.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < active.length) {
      const idx = cursor++;
      const s = active[idx];
      try {
        const { title, items } = await fetchFeed(s);
        results[idx] = { sourceId: s.id, fetchedAt: Date.now(), title, items };
      } catch (err) {
        results[idx] = {
          sourceId: s.id,
          fetchedAt: Date.now(),
          error: err instanceof Error ? err.message : 'Could not load this feed.',
        };
      }
    }
  };

  const count = Math.min(FETCH_CONCURRENCY, active.length);
  await Promise.all(Array.from({ length: count }, () => worker()));
  return results;
}

/**
 * Merges fetched results into the LATEST feed state, not the state from when the refresh
 * began (review of 1.0.1: a refresh could undo a removal or a "mark read" made meanwhile).
 * Feeds removed or disabled during the refresh stay removed/disabled; read flags, TL;DRs
 * and first-seen times come from the latest items. Duplicates are merged and capped at 500.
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
    if (!r || s.enabled === false) return s;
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

  const liveIds = new Set(sources.filter((s) => s.enabled !== false).map((s) => s.id));
  const items = dedupeAndRankItems(
    [...known.values()].filter((i) => liveIds.has(i.feedId)),
    MAX_ITEMS
  );
  return { sources, items, newItems };
}

/** Refreshes every enabled feed; returns the merged list and the items not seen before. */
export async function refreshAllFeeds(
  sources: FeedSource[],
  existing: FeedItem[]
): Promise<{ sources: FeedSource[]; items: FeedItem[]; newItems: FeedItem[] }> {
  return mergeFeedResults(sources, existing, await fetchAllFeeds(sources));
}

// ---------- Android native background security alerts bridge (1.0.7) ----------

interface AppNotifyAlertsBridge {
  configureSecurityAlerts(options: { mode: SecurityAlertMode; seenIds?: string[] }): Promise<void>;
  consumePendingAlert(): Promise<SecurityAlertTap>;
  addListener(
    event: 'alertTap',
    fn: (tap: SecurityAlertTap) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const nativeAppNotify = () =>
  Capacitor.getPlatform() === 'android' ? registerPlugin<AppNotifyAlertsBridge>('AppNotify') : null;

/** Passes the chosen alert mode (and current seen IDs) to Android WorkManager; no-op off Android. */
export async function syncNativeSecurityAlerts(mode: SecurityAlertMode, seenIds?: string[]): Promise<void> {
  const plugin = nativeAppNotify();
  if (!plugin) return;
  try {
    await plugin.configureSecurityAlerts({ mode, seenIds });
  } catch {
    // Ignore on builds where the native plugin method is not present.
  }
}

/** Reads and clears any security alert notification tapped to cold-start the Android app. */
export async function consumePendingSecurityAlert(): Promise<SecurityAlertTap | null> {
  const plugin = nativeAppNotify();
  if (!plugin) return null;
  try {
    const tap = await plugin.consumePendingAlert();
    return tap && (tap.itemId || tap.cveId || tap.link) ? tap : null;
  } catch {
    return null;
  }
}

/** Subscribes to Android security alert notification taps while the app is open or in background. */
export function subscribeSecurityAlertTap(fn: (tap: SecurityAlertTap) => void): () => void {
  const plugin = nativeAppNotify();
  if (!plugin) return () => undefined;
  let active = true;
  let handle: { remove: () => Promise<void> } | null = null;
  void plugin
    .addListener('alertTap', (tap) => {
      if (active && tap && (tap.itemId || tap.cveId || tap.link)) fn(tap);
    })
    .then((h) => {
      if (!active) void h.remove().catch(() => undefined);
      else handle = h;
    })
    .catch(() => undefined);
  return () => {
    active = false;
    void handle?.remove().catch(() => undefined);
  };
}
