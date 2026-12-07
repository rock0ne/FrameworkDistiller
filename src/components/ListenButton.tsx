import React, { useEffect, useId, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { readAloud, speakableTextOf, stopReadAloud, subscribeReadAloud } from '../lib/readAloud';

interface ListenButtonProps {
  /** Text to read. Without it, the button reads its nearest section ([data-speak-root] or <section>). */
  text?: string | (() => string);
  label?: string;
  className?: string;
}

/** "Listen" button: reads a section aloud with the voice chosen in the reader; tap again to stop. */
export function ListenButton({ text, label = 'Listen', className = '' }: ListenButtonProps) {
  const id = useId();
  const ref = useRef<HTMLButtonElement>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      subscribeReadAloud((active, err) => {
        const mine = active === id;
        setPlaying(mine);
        setError(mine ? err : null);
      }),
    [id]
  );

  const onClick = () => {
    if (playing) {
      stopReadAloud();
      return;
    }
    let value = typeof text === 'function' ? text() : text;
    if (value === undefined) {
      const root = ref.current?.closest('[data-speak-root], section');
      value = root ? speakableTextOf(root) : '';
    }
    void readAloud(id, value);
  };

  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-pressed={playing}
      title={error ?? (playing ? 'Stop reading' : 'Read this aloud')}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
        playing
          ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500'
      } ${className}`}
    >
      {playing ? (
        <Square className="w-3 h-3 fill-current" />
      ) : (
        <Volume2 className="w-3.5 h-3.5" />
      )}
      {playing ? 'Stop' : label}
    </button>
  );
}

/** Floating "Listen to selection" button: highlight any text in the app to hear it. */
export function SelectionListen() {
  const [sel, setSel] = useState('');
  const [playing, setPlaying] = useState(false);
  const id = 'selection-listen';

  useEffect(() => subscribeReadAloud((active) => setPlaying(active === id)), []);

  useEffect(() => {
    let t: number | undefined;
    const onChange = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const s = window.getSelection();
        const value = s && !s.isCollapsed ? s.toString().trim() : '';
        const inField = document.activeElement?.matches('input, textarea, [contenteditable="true"]');
        setSel(value.length >= 12 && !inField ? value : '');
      }, 250);
    };
    document.addEventListener('selectionchange', onChange);
    return () => {
      document.removeEventListener('selectionchange', onChange);
      window.clearTimeout(t);
    };
  }, []);

  if (!sel && !playing) return null;
  return (
    <button
      type="button"
      data-no-speak
      // Keep the selection when tapping the button.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => (playing ? stopReadAloud() : void readAloud(id, sel))}
      className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] inline-flex items-center gap-2 rounded-full bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-blue-700"
    >
      {playing ? <Square className="w-3.5 h-3.5 fill-current" /> : <Volume2 className="w-4 h-4" />}
      {playing ? 'Stop reading' : 'Listen to selection'}
    </button>
  );
}
