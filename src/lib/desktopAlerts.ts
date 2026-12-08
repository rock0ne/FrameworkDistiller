// Background security alerts on Windows (1.0.8). Android uses WorkManager for this; the Windows
// app keeps running in the tray instead, so the same check runs here about every 30 minutes:
// CISA KEV (and recent NVD critical CVEs for "KEV + critical"), the same alert rules as Android
// (evaluateSecurityAlerts), shown as Windows notifications. Clicking one opens the item in Feeds.
import {
  CISA_KEV_URL,
  NVD_CVE_API_URL,
  evaluateSecurityAlerts,
  type SecurityAlertMode,
  type SecurityAlertTap,
} from './feeds';
import type { FeedItem, FeedSource } from './feeds';

export const DESKTOP_ALERT_INTERVAL_MS = 30 * 60 * 1000;
const SEEN_KEY = 'fd.desktopAlerts.seen';
const BASELINE_KEY = 'fd.desktopAlerts.baselineNeeded';
const MAX_SEEN = 2000;

export interface DesktopAlertDeps {
  mode: () => SecurityAlertMode;
  online: () => boolean;
  fetchFeed: (feed: FeedSource) => Promise<{ items: FeedItem[] }>;
  notify: (item: FeedItem) => void;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
}

/** True inside the Windows app (its preload exposes `distillerApp`). */
export function isDesktopApp(): boolean {
  return typeof window !== 'undefined' && !!(window as unknown as { distillerApp?: unknown }).distillerApp;
}

const readSeen = (s: DesktopAlertDeps['storage']): string[] => {
  try {
    const v = JSON.parse(s.getItem(SEEN_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/**
 * Called when the alert mode changes (from the Settings choice). Keeps the items the app
 * already has as seen, and asks the next check to mark everything current as seen silently,
 * so turning alerts on never fires old items.
 */
export function configureDesktopAlerts(mode: SecurityAlertMode, seenIds: string[] = [], storage: DesktopAlertDeps['storage'] = localStorage): void {
  if (mode === 'off') return;
  const merged = [...new Set([...readSeen(storage), ...seenIds])].slice(-MAX_SEEN);
  storage.setItem(SEEN_KEY, JSON.stringify(merged));
  storage.setItem(BASELINE_KEY, '1');
}

/** One check. Returns the items it alerted on. */
export async function runDesktopAlertCheck(deps: DesktopAlertDeps): Promise<FeedItem[]> {
  const mode = deps.mode();
  if (mode === 'off' || !deps.online()) return [];
  const candidates: FeedItem[] = [];
  const kev: FeedSource = { id: 'sec:cisa-kev', title: 'CISA KEV (Known Exploited)', url: CISA_KEV_URL, kind: 'cisa-kev' } as FeedSource;
  try {
    candidates.push(...(await deps.fetchFeed(kev)).items);
  } catch {
    // Try again next time.
  }
  if (mode === 'kev_critical') {
    const nvd: FeedSource = { id: 'sec:nvd-cve', title: 'NVD Recent Critical & High CVEs', url: NVD_CVE_API_URL, kind: 'nvd-cve' } as FeedSource;
    try {
      candidates.push(...(await deps.fetchFeed(nvd)).items);
    } catch {
      // NVD rate limits; KEV alerts still go out.
    }
  }
  if (!candidates.length) return [];
  const baseline = deps.storage.getItem(BASELINE_KEY) !== '0';
  const result = evaluateSecurityAlerts(mode, candidates, readSeen(deps.storage), { initializeOnly: baseline });
  deps.storage.setItem(SEEN_KEY, JSON.stringify(result.nextSeenIds.slice(-MAX_SEEN)));
  deps.storage.setItem(BASELINE_KEY, '0');
  for (const item of result.alerts) deps.notify(item);
  return result.alerts;
}

// ---------- clicks on an alert ----------

let pendingTap: SecurityAlertTap | null = null;
const tapListeners = new Set<(tap: SecurityAlertTap) => void>();

export function tapOf(item: FeedItem): SecurityAlertTap {
  return { itemId: item.id, cveId: item.cveIds?.[0], link: item.link, title: item.title };
}

/** An alert was clicked: Feeds opens it now if it is showing, or when it next opens. */
export function deliverDesktopAlertTap(tap: SecurityAlertTap): void {
  if (tapListeners.size) for (const fn of tapListeners) fn(tap);
  else pendingTap = tap;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('fd:open-feed-item', { detail: tap }));
}

export function consumeDesktopAlertTap(): SecurityAlertTap | null {
  const t = pendingTap;
  pendingTap = null;
  return t;
}

export function subscribeDesktopAlertTap(fn: (tap: SecurityAlertTap) => void): () => void {
  tapListeners.add(fn);
  return () => tapListeners.delete(fn);
}
