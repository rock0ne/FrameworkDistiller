// Settings > Cloud sync (1.1.0): connect this device to your own private GitHub repo.
import React, { useEffect, useState } from 'react';
import { Cloud, CloudOff, RefreshCw } from 'lucide-react';
import {
  clearClash,
  connectSync,
  disconnectSync,
  loadClashes,
  loadSyncConfig,
  type SyncConfig,
} from '../lib/sync/cloudSync';
import { secretStore } from '../lib/sync/secrets';
import type { SyncClash } from '../lib/sync/engine';

const card = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4 sm:p-5 space-y-3';
const h2 = 'text-sm font-semibold text-slate-900 dark:text-slate-100';
const hint = 'text-xs text-slate-500 dark:text-slate-400';
const input =
  'w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1016] px-2.5 py-2 text-sm text-slate-800 dark:text-slate-100';
const primary =
  'inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3.5 py-2 text-sm font-semibold text-white dark:text-slate-900 disabled:opacity-50';
const smallBtn =
  'inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 disabled:opacity-40';

const COL_LABEL: Record<string, string> = {
  documents: 'Book',
  docstate: 'Reading place and notes',
  flashcards: 'Flashcard',
  quizzes: 'Quiz question',
  single: 'Setting',
};

function clashLabel(c: SyncClash): string {
  const v = c.other as { title?: string; front?: string; question?: string } | null;
  const name = v?.title || v?.front || v?.question || c.id;
  return `${COL_LABEL[c.col] ?? c.col}: ${String(name).slice(0, 80)}`;
}

function defaultDeviceName(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Android/i.test(ua)) return 'Android phone';
  if (/Windows/i.test(ua)) return 'Windows PC';
  return 'This device';
}

export function SyncSettings() {
  const [cfg, setCfg] = useState<SyncConfig | null>(loadSyncConfig);
  const [repo, setRepo] = useState('');
  const [token, setToken] = useState('');
  const [pass, setPass] = useState('');
  const [device, setDevice] = useState(defaultDeviceName);
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [clashes, setClashes] = useState<SyncClash[]>(loadClashes);

  useEffect(() => {
    const onStatus = (e: Event) => {
      const r = (e as CustomEvent<{ running: boolean }>).detail?.running ?? false;
      setRunning(r);
      if (!r) {
        setCfg(loadSyncConfig());
        setClashes(loadClashes());
      }
    };
    window.addEventListener('fd:sync-status', onStatus);
    return () => window.removeEventListener('fd:sync-status', onStatus);
  }, []);

  const connect = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await connectSync({ repo, token, passphrase: pass, device });
      setToken('');
      setPass('');
      setCfg(loadSyncConfig());
      setMsg({
        ok: true,
        text: r.created
          ? `Set up ${r.repo} and connected. The first sync starts now.`
          : `Connected to ${r.repo}. The first sync starts now; for items on both sides the repo's copy is kept.`,
      });
      window.dispatchEvent(new Event('fd:sync-now'));
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Stop syncing on this device? Your library here and the repo stay as they are.')) return;
    await disconnectSync();
    setCfg(null);
    setMsg({ ok: true, text: 'Sync is off on this device. Nothing was deleted.' });
  };

  if (!cfg) {
    return (
      <section className={card}>
        <h2 className={`${h2} flex items-center gap-1.5`}>
          <CloudOff className="w-4 h-4 text-slate-500" /> Cloud sync (GitHub)
        </h2>
        <p className={hint}>
          Keep Windows and Android in step through your own private GitHub repo: books (their full text), reading place,
          notes, flashcards, quiz progress and feed settings. Everything is encrypted with your passphrase before it
          leaves this device. Use the same repo, token and passphrase on each device.
        </p>
        <label className="block space-y-1 text-xs text-slate-600 dark:text-slate-300">
          Private repo (owner/name)
          <input className={input} value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="yourname/fd-sync" spellCheck={false} autoCapitalize="none" />
        </label>
        <label className="block space-y-1 text-xs text-slate-600 dark:text-slate-300">
          GitHub token (fine-grained, this repo only, Contents: Read and write)
          <input className={input} type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
        <label className="block space-y-1 text-xs text-slate-600 dark:text-slate-300">
          Sync passphrase (at least 12 characters; keep it in your password manager)
          <input className={input} type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" />
        </label>
        <label className="block space-y-1 text-xs text-slate-600 dark:text-slate-300">
          Name for this device (shown in the repo's history)
          <input className={input} value={device} onChange={(e) => setDevice(e.target.value)} />
        </label>
        <button type="button" className={primary} disabled={busy || !repo || !token || !pass} onClick={() => void connect()}>
          <Cloud className="w-4 h-4" /> {busy ? 'Connecting…' : 'Connect'}
        </button>
        <p className={hint}>
          If you lose the passphrase, the synced copy cannot be opened; each device's own library is unaffected. The
          token and passphrase are stored on this device {secretStore().where}.
        </p>
        {msg && <p className={`text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>{msg.text}</p>}
      </section>
    );
  }

  return (
    <section className={card}>
      <h2 className={`${h2} flex items-center gap-1.5`}>
        <Cloud className="w-4 h-4 text-emerald-600" /> Cloud sync (GitHub)
      </h2>
      <p className="text-sm text-slate-700 dark:text-slate-200">
        Syncing with <span className="font-mono">{cfg.repo}</span> as “{cfg.device}”.
      </p>
      <p className={hint}>
        {running
          ? 'Syncing now…'
          : cfg.lastSyncAt
            ? `Last sync ${new Date(cfg.lastSyncAt).toLocaleString()}${cfg.lastSummary ? ` (${cfg.lastSummary})` : ''}.`
            : 'Not synced yet.'}{' '}
        Syncs at start, about 20 seconds after a change, and every 15 minutes.
      </p>
      {cfg.lastError && <p className="text-xs text-red-600 dark:text-red-400">Last sync failed: {cfg.lastError}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={running} onClick={() => window.dispatchEvent(new Event('fd:sync-now'))}>
          <RefreshCw className={`w-4 h-4 ${running ? 'animate-spin' : ''}`} /> Sync now
        </button>
        <button type="button" className={smallBtn} onClick={() => void disconnect()}>
          Stop syncing on this device
        </button>
      </div>
      {clashes.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Changed on both devices ({clashes.length}). The newer copy was kept; the other is listed here.
          </p>
          {clashes.map((c, i) => (
            <div key={`${c.col}-${c.id}-${c.at}`} className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="truncate">
                {clashLabel(c)} · kept {c.kept} · {new Date(c.at).toLocaleString()}
                {c.other === null ? ' (other copy too large to keep)' : ''}
              </span>
              <span className="flex shrink-0 gap-1">
                {c.other !== null && (
                  <button
                    type="button"
                    className={smallBtn}
                    onClick={() => {
                      const blob = new Blob([JSON.stringify(c.other, null, 2)], { type: 'application/json' });
                      const a = document.createElement('a');
                      a.href = URL.createObjectURL(blob);
                      a.download = `clash-${c.col}-${c.at}.json`;
                      a.click();
                      URL.revokeObjectURL(a.href);
                    }}
                  >
                    Save other copy
                  </button>
                )}
                <button
                  type="button"
                  className={smallBtn}
                  onClick={() => {
                    clearClash(i);
                    setClashes(loadClashes());
                  }}
                >
                  Dismiss
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
      {msg && <p className={`text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>{msg.text}</p>}
    </section>
  );
}
