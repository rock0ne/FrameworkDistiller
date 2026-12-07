// App-wide settings kept on this device (Settings page, 1.0.4). Reader voice settings
// live in the reader preferences (readerEngine.ts); feed refresh settings in feeds.ts.

export type FeedTldrMode = 'ai' | 'offline';

export interface AppSettings {
  /** Load the offline voice in the background shortly after the app opens. */
  voiceWarmup: boolean;
  /** How feed TL;DRs are written: with the AI provider when a key is set, or on this device only. */
  feedTldrMode: FeedTldrMode;
}

export const DEFAULT_APP_SETTINGS: AppSettings = { voiceWarmup: true, feedTldrMode: 'ai' };
const KEY = 'fd.appSettings.v1';

export function loadAppSettings(): AppSettings {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<AppSettings>) : {};
    return {
      voiceWarmup: typeof parsed.voiceWarmup === 'boolean' ? parsed.voiceWarmup : DEFAULT_APP_SETTINGS.voiceWarmup,
      feedTldrMode: parsed.feedTldrMode === 'offline' ? 'offline' : 'ai',
    };
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export function saveAppSettings(s: AppSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // ignore quota errors
  }
}

declare const __APP_VERSION__: string | undefined;
/** The version this build was made from (set at build time). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/**
 * Opens the AI provider & API key settings. Android: the key sheet from mobile/bootstrap.ts.
 * Windows: the key window, through the desktop app's preload. Returns false when this build
 * has no key settings (the browser preview).
 */
export function openKeySettings(): boolean {
  const w = globalThis as unknown as {
    fdOpenKeySettings?: () => void;
    distillerApp?: { openKeySettings?: () => void };
  };
  if (w.fdOpenKeySettings) {
    w.fdOpenKeySettings();
    return true;
  }
  if (w.distillerApp?.openKeySettings) {
    w.distillerApp.openKeySettings();
    return true;
  }
  return false;
}
