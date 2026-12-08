// Settings page (1.0.4): one place for the things that were spread around the app, plus
// the bottom bar pins. Everything here is saved on this device only.
import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, CircleHelp, KeyRound, Moon, Pin, PinOff, Settings, Sun } from 'lucide-react';
import { APP_VERSION, loadAppSettings, openKeySettings, saveAppSettings } from '../lib/appSettings';
import type { AppSettings } from '../lib/appSettings';
import { loadReaderPreferences, saveReaderPreferences, STUDIO_VOICES } from '../lib/readerEngine';
import type { ReaderPreferences } from '../types';
import { MAX_PINS, movePin, pin, unpin } from '../lib/navPins';
import type { PinId } from '../lib/navPins';
import { PAGE_META, pageMeta } from './navMeta';
import type { SecurityFeeds } from './FeedsView';
import { SECURITY_PACK_SOURCES } from '../lib/feeds';
import type { SecurityAlertMode } from '../lib/feeds';
import { SyncSettings } from './SyncSettings';

export interface PinnableDoc {
  id: string;
  shortCode: string;
  title: string;
}

interface Props {
  pins: PinId[];
  onPinsChange: (pins: PinId[]) => void;
  documents: PinnableDoc[];
  darkMode: boolean;
  onDarkModeChange: (dark: boolean) => void;
  feeds: SecurityFeeds;
  onOpenFaq: () => void;
}

const card = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4 sm:p-5 space-y-3';
const h2 = 'text-sm font-semibold text-slate-900 dark:text-slate-100';
const hint = 'text-xs text-slate-500 dark:text-slate-400';
const select = 'rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1016] px-2 py-1.5 text-sm text-slate-800 dark:text-slate-100';
const smallBtn =
  'inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 disabled:opacity-40';

export function pinLabel(id: PinId, documents: PinnableDoc[]): string {
  if (id.startsWith('doc:')) {
    const doc = documents.find((d) => d.id === id.slice(4));
    return doc ? `${doc.shortCode} · ${doc.title}` : 'Removed document';
  }
  return pageMeta(id.slice(5) as Parameters<typeof pageMeta>[0]).label;
}

export function SettingsView({ pins, onPinsChange, documents, darkMode, onDarkModeChange, feeds, onOpenFaq }: Props) {
  const [app, setApp] = useState<AppSettings>(loadAppSettings);
  const [reader, setReader] = useState<ReaderPreferences>(loadReaderPreferences);
  const [pinError, setPinError] = useState<string | null>(null);
  const [keyMessage, setKeyMessage] = useState<string | null>(null);

  const updateApp = (next: AppSettings) => {
    setApp(next);
    saveAppSettings(next);
  };
  const updateReader = (patch: Partial<ReaderPreferences>) => {
    const next = { ...reader, ...patch };
    setReader(next);
    saveReaderPreferences(next);
  };
  const toggle = (id: PinId) => {
    const r = pins.includes(id) ? unpin(pins, id) : pin(pins, id);
    setPinError(r.error ?? null);
    if (!r.error) onPinsChange(r.pins);
  };

  const voiceValue = reader.engine === 'browser' ? 'browser' : `studio:${reader.studioVoice}`;
  const groups: Array<{ label: string; provider: 'kokoro' | 'gemini' | 'openai' }> = [
    { label: 'On this device, offline (no key)', provider: 'kokoro' },
    { label: 'Gemini (needs a Gemini key)', provider: 'gemini' },
    { label: 'ChatGPT (needs an OpenAI key)', provider: 'openai' },
  ];

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
        <Settings className="w-5 h-5 text-slate-500" />
        Settings
      </h1>

      <section className={card}>
        <h2 className={h2}>AI provider &amp; API keys</h2>
        <p className={hint}>
          Choose Gemini, Claude or ChatGPT and paste your key. Keys stay on this device. Without a key the app still works
          offline: digests, the reader and the offline voice run on this device.
        </p>
        <button
          type="button"
          onClick={() => {
            if (!openKeySettings()) setKeyMessage('Key settings are only in the Android and Windows apps.');
            else setKeyMessage(null);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3.5 py-2 text-sm font-semibold text-white dark:text-slate-900"
        >
          <KeyRound className="w-4 h-4" />
          Open key settings
        </button>
        {keyMessage && <p className="text-xs text-amber-700 dark:text-amber-400">{keyMessage}</p>}
      </section>

      <SyncSettings />

      <section className={card}>
        <h2 className={h2}>Bottom bar (phone)</h2>
        <p className={hint}>
          Pin up to {MAX_PINS} pages or documents to the bar at the bottom of the screen. Everything else is under
          "More" on the bar, where you can also pin and unpin.
        </p>
        {pins.length > 0 && (
          <ol className="space-y-1.5">
            {pins.map((id, i) => (
              <li key={id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 dark:bg-slate-900/60 px-3 py-2">
                <span className="text-sm text-slate-800 dark:text-slate-100 truncate">
                  {i + 1}. {pinLabel(id, documents)}
                </span>
                <span className="flex shrink-0 gap-1">
                  <button type="button" className={smallBtn} disabled={i === 0} onClick={() => onPinsChange(movePin(pins, id, -1))} aria-label={`Move ${pinLabel(id, documents)} left`}>
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" className={smallBtn} disabled={i === pins.length - 1} onClick={() => onPinsChange(movePin(pins, id, 1))} aria-label={`Move ${pinLabel(id, documents)} right`}>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" className={smallBtn} onClick={() => toggle(id)}>
                    <PinOff className="w-3.5 h-3.5" />
                    Unpin
                  </button>
                </span>
              </li>
            ))}
          </ol>
        )}
        {pinError && <p className="text-xs text-amber-700 dark:text-amber-400">{pinError}</p>}
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300">Pages</div>
          <div className="flex flex-wrap gap-2">
            {PAGE_META.filter((p) => !pins.includes(`page:${p.id}`)).map((p) => (
              <button key={p.id} type="button" className={smallBtn} onClick={() => toggle(`page:${p.id}`)}>
                <Pin className="w-3.5 h-3.5" />
                {p.label}
              </button>
            ))}
          </div>
          {documents.length > 0 && (
            <>
              <div className="text-xs font-medium text-slate-600 dark:text-slate-300 pt-1">Documents</div>
              <div className="flex flex-wrap gap-2">
                {documents
                  .filter((d) => !pins.includes(`doc:${d.id}`))
                  .map((d) => (
                    <button key={d.id} type="button" className={smallBtn} onClick={() => toggle(`doc:${d.id}`)} title={d.title}>
                      <BookOpen className="w-3.5 h-3.5" />
                      {d.shortCode}
                    </button>
                  ))}
              </div>
            </>
          )}
        </div>
      </section>

      <section className={card}>
        <h2 className={h2}>Read aloud</h2>
        <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
          Voice
          <select
            className={select}
            value={voiceValue}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'browser') updateReader({ engine: 'browser' });
              else updateReader({ engine: 'studio', studioVoice: v.slice(7) });
            }}
          >
            {groups.map((g) => (
              <optgroup key={g.provider} label={g.label}>
                {STUDIO_VOICES.filter((v) => v.provider === g.provider).map((v) => (
                  <option key={v.id} value={`studio:${v.id}`}>
                    {v.name} — {v.tone}
                  </option>
                ))}
              </optgroup>
            ))}
            <optgroup label="Phone or PC voice">
              <option value="browser">Device voice (the system's own)</option>
            </optgroup>
          </select>
        </label>
        <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
          Speed
          <input
            type="range"
            min={0.7}
            max={2.5}
            step={0.1}
            value={reader.rate}
            onChange={(e) => updateReader({ rate: Number(e.target.value) })}
            aria-label="Reading speed"
          />
          <span className="font-mono text-xs tabular-nums">{reader.rate.toFixed(1)}×</span>
        </label>
        <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
          <input
            type="checkbox"
            className="mt-1"
            checked={app.voiceWarmup}
            onChange={(e) => updateApp({ ...app, voiceWarmup: e.target.checked })}
          />
          <span>
            Prepare the offline voice when the app opens
            <span className={`block ${hint}`}>
              Loads the voice in the background a few seconds after start, so the first Listen starts sooner. Uses some
              memory and battery while it loads.
            </span>
          </span>
        </label>
      </section>

      <section className={card}>
        <h2 className={h2}>Security feeds</h2>
        <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
          <input
            type="checkbox"
            className="mt-1"
            checked={feeds.settings.securityPackEnabled}
            onChange={(e) => feeds.setSecurityPackEnabled(e.target.checked)}
          />
          <span>
            Security pack ({SECURITY_PACK_SOURCES.length} built-in InfoSec sources)
            <span className={`block ${hint}`}>
              Includes CISA KEV (exploited), NVD critical &amp; high CVEs, vendor advisories, threat research and security
              news. Individual sources can be switched on or off on the Feeds page.
            </span>
          </span>
        </label>
        <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
          Background security alerts
          <select
            className={select}
            value={feeds.settings.securityAlertMode}
            onChange={(e) => {
              const v = e.target.value;
              const mode: SecurityAlertMode = v === 'kev' || v === 'kev_critical' ? v : 'off';
              feeds.setSecurityAlertMode(mode);
            }}
          >
            <option value="off">Off</option>
            <option value="kev">KEV only (actively exploited)</option>
            <option value="kev_critical">KEV + critical CVEs</option>
          </select>
        </label>
        <p className={hint}>
          Checks CISA KEV and NVD every 30 minutes (up to 5 alerts per check, exploited first). On Android this runs
          even when the app is closed; on Windows it runs while the app is open or in the system tray. Turning alerts
          on marks current items as seen so old ones never fire.
        </p>
        <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
          TL;DR written by
          <select
            className={select}
            value={app.feedTldrMode}
            onChange={(e) => updateApp({ ...app, feedTldrMode: e.target.value === 'offline' ? 'offline' : 'ai' })}
          >
            <option value="ai">AI provider (falls back to this device)</option>
            <option value="offline">This device only</option>
          </select>
        </label>
        <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
          Auto-refresh
          <select
            className={select}
            value={feeds.settings.autoRefreshMinutes}
            onChange={(e) => feeds.updateSettings({ ...feeds.settings, autoRefreshMinutes: Number(e.target.value) })}
          >
            <option value={0}>Off</option>
            <option value={15}>15 min</option>
            <option value={30}>30 min</option>
            <option value={60}>1 hour</option>
            <option value={180}>3 hours</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
          <input
            type="checkbox"
            checked={feeds.settings.notifyNew}
            onChange={(e) => feeds.updateSettings({ ...feeds.settings, notifyNew: e.target.checked })}
          />
          Notify me about new items
        </label>
      </section>

      <section className={card}>
        <h2 className={h2}>Appearance</h2>
        <button type="button" className={smallBtn} onClick={() => onDarkModeChange(!darkMode)}>
          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          {darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
        </button>
      </section>

      <section className={card}>
        <h2 className={h2}>About</h2>
        <p className={hint}>Framework Distiller {APP_VERSION}. Your documents, notes and settings are stored on this device.</p>
        <button type="button" className={smallBtn} onClick={onOpenFaq}>
          <CircleHelp className="w-3.5 h-3.5" />
          Questions and answers (FAQ)
        </button>
      </section>
    </div>
  );
}
