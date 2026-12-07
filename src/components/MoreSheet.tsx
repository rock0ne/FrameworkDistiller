// "More" sheet for the phone's bottom bar (1.0.4): every page and document, each with
// Pin / Unpin so the user decides what sits on the bar.
import React, { useEffect, useState } from 'react';
import { BookOpen, Pin, PinOff, X } from 'lucide-react';
import { MAX_PINS, pin, unpin } from '../lib/navPins';
import type { PageId, PinId } from '../lib/navPins';
import { PAGE_META } from './navMeta';
import type { PinnableDoc } from './SettingsView';

interface Props {
  open: boolean;
  onClose: () => void;
  pins: PinId[];
  onPinsChange: (pins: PinId[]) => void;
  documents: PinnableDoc[];
  onOpenPage: (id: PageId) => void;
  onOpenDocument: (docId: string) => void;
}

export function MoreSheet({ open, onClose, pins, onPinsChange, documents, onOpenPage, onOpenDocument }: Props) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) setError(null);
  }, [open]);
  if (!open) return null;

  const toggle = (id: PinId) => {
    const r = pins.includes(id) ? unpin(pins, id) : pin(pins, id);
    setError(r.error ?? null);
    if (!r.error) onPinsChange(r.pins);
  };

  const row = (key: PinId, icon: React.ReactNode, label: string, sub: string | undefined, onOpen: () => void) => {
    const pinned = pins.includes(key);
    return (
      <li key={key} className="flex items-center gap-2 py-1.5">
        <button
          type="button"
          onClick={onOpen}
          className="flex-1 min-w-0 flex items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800/60"
        >
          <span className="text-slate-500 dark:text-slate-400 shrink-0">{icon}</span>
          <span className="min-w-0">
            <span className="block text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{label}</span>
            {sub && <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">{sub}</span>}
          </span>
        </button>
        <button
          type="button"
          onClick={() => toggle(key)}
          aria-pressed={pinned}
          aria-label={`${pinned ? 'Unpin' : 'Pin'} ${label} ${pinned ? 'from' : 'to'} the bottom bar`}
          className={`shrink-0 inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium ${
            pinned
              ? 'border-blue-600 text-blue-700 dark:text-blue-300'
              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
          }`}
        >
          {pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
          {pinned ? 'Unpin' : 'Pin'}
        </button>
      </li>
    );
  };

  return (
    <div className="md:hidden fixed inset-0 z-50 flex items-end bg-black/50" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="More pages and documents"
        className="w-full max-h-[80vh] overflow-y-auto rounded-t-2xl bg-white dark:bg-[#0F141B] border-t border-slate-200 dark:border-slate-800 px-4 pt-3 pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-1">
          <span className="text-base font-semibold text-slate-900 dark:text-slate-100">More</span>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Pinned: {pins.length} of {MAX_PINS}. Pin what you use most to the bottom bar.
        </p>
        {error && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{error}</p>}
        <div className="mt-3 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Pages</div>
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {PAGE_META.map((p) => {
            const Icon = p.icon;
            return row(`page:${p.id}`, <Icon className="w-4 h-4" />, p.label, undefined, () => onOpenPage(p.id));
          })}
        </ul>
        {documents.length > 0 && (
          <>
            <div className="mt-3 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Documents</div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {documents.map((d) => row(`doc:${d.id}`, <BookOpen className="w-4 h-4" />, d.shortCode, d.title, () => onOpenDocument(d.id)))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
