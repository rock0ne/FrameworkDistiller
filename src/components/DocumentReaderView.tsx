import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  Eye,
  EyeOff,
  Flag as FlagIcon,
  Layers,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  PenLine,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  Flashcard,
  ReaderFlag,
  ReaderFlagStatus,
  ReaderFontChoice,
  ReaderLayoutChoice,
  ReaderNote,
  ReaderPreferences,
  ReaderRangeChoice,
  ReaderToneChoice,
  StudyDocument,
} from '../types';
import { LENS_META } from '../types';
import {
  applyPronunciationHints,
  buildCorrectionsMarkdown,
  buildNotesMarkdown,
  buildReaderDocument,
  fetchStudioTtsBlob,
  getPageSpread,
  listBrowserVoices,
  loadReaderPreferences,
  parsePronunciations,
  playAudioBlob,
  saveReaderPreferences,
  speakWithBrowserVoice,
  STUDIO_STYLES,
  STUDIO_VOICES,
} from '../lib/readerEngine';
import type { BrowserVoiceInfo, ReaderBlock, ReaderPage } from '../lib/readerEngine';
import { safeFetchJson } from '../lib/api';
import { chunkForSpeech, claimSpeech, registerSpeechPlayer } from '../lib/speechChunks';
import { phonePlayback } from '../lib/phonePlayback';
import { ReaderInkPad } from './ReaderInkPad';

type ReaderPanel = 'toc' | 'flags' | 'notes' | 'ai' | 'appearance' | null;
type PlaybackStatus = 'idle' | 'buffering' | 'playing' | 'paused' | 'ended' | 'error';

interface DocumentReaderViewProps {
  document: StudyDocument;
  isOnline: boolean;
  fullPage: boolean;
  initialSectionRef?: string;
  onToggleFullPage: (full: boolean) => void;
  onUpdateDocument: (updated: StudyDocument) => void;
  onAddFlashcard: (card: Flashcard) => void;
  onLogReadingMinutes?: (minutes: number) => void;
}

const FONT_STACKS: Record<ReaderFontChoice, { label: string; family: string; tracking?: string }> = {
  serif: {
    label: 'Book (Serif)',
    family: 'Georgia, "Iowan Old Style", "Palatino Linotype", Cambria, serif',
  },
  sans: {
    label: 'Clean (Sans)',
    family: '"Plus Jakarta Sans", "DM Sans", system-ui, -apple-system, sans-serif',
  },
  wide: {
    label: 'Wide & Clear',
    family: 'Verdana, "Segoe UI", "Noto Sans", sans-serif',
    tracking: '0.02em',
  },
  mono: {
    label: 'Typewriter (Proofread)',
    family: '"JetBrains Mono", "IBM Plex Mono", Consolas, monospace',
  },
};

const TONE_STYLES: Record<
  ReaderToneChoice,
  {
    label: string;
    canvasBg: string;
    sheetBg: string;
    text: string;
    muted: string;
    border: string;
    highlightBg: string;
    swatchBg: string;
    swatchText: string;
  }
> = {
  system: {
    label: 'System',
    canvasBg: 'bg-[#F6F7F9] dark:bg-[#0B0F14]',
    sheetBg: 'bg-white dark:bg-[#121821]',
    text: 'text-slate-800 dark:text-slate-200',
    muted: 'text-slate-500 dark:text-slate-400',
    border: 'border-slate-200 dark:border-slate-800',
    highlightBg: 'bg-blue-100/90 dark:bg-blue-500/25 text-slate-950 dark:text-white',
    swatchBg: 'bg-white dark:bg-slate-900',
    swatchText: 'text-slate-800 dark:text-slate-200',
  },
  paper: {
    label: 'Paper',
    canvasBg: 'bg-[#EFECE6]',
    sheetBg: 'bg-[#FCFBF8]',
    text: 'text-[#1F2328]',
    muted: 'text-[#5C636E]',
    border: 'border-[#E2DDD2]',
    highlightBg: 'bg-[#DDEAFE] text-[#0F172A]',
    swatchBg: 'bg-[#FCFBF8]',
    swatchText: 'text-[#1F2328]',
  },
  sepia: {
    label: 'Sepia',
    canvasBg: 'bg-[#EBE2CE]',
    sheetBg: 'bg-[#F6EFE0]',
    text: 'text-[#2D241B]',
    muted: 'text-[#6D5D4B]',
    border: 'border-[#DFD2B8]',
    highlightBg: 'bg-[#E9C988]/70 text-[#1F1710]',
    swatchBg: 'bg-[#F6EFE0]',
    swatchText: 'text-[#2D241B]',
  },
  night: {
    label: 'Night',
    canvasBg: 'bg-[#090C10]',
    sheetBg: 'bg-[#0F141B]',
    text: 'text-[#D6DCE5]',
    muted: 'text-[#7F8B99]',
    border: 'border-[#1F2937]',
    highlightBg: 'bg-[#1D4ED8]/35 text-[#F8FAFC]',
    swatchBg: 'bg-[#0F141B]',
    swatchText: 'text-[#D6DCE5]',
  },
};

function triggerTextDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = window.document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export const DocumentReaderView: React.FC<DocumentReaderViewProps> = ({
  document: doc,
  isOnline,
  fullPage,
  initialSectionRef,
  onToggleFullPage,
  onUpdateDocument,
  onAddFlashcard,
  onLogReadingMinutes,
}) => {
  const index = useMemo(() => buildReaderDocument(doc), [doc]);

  const [prefs, setPrefs] = useState<ReaderPreferences>(() => loadReaderPreferences());
  const [readRange, setReadRange] = useState<ReaderRangeChoice>('book');
  const [panel, setPanel] = useState<ReaderPanel>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findMatchIdx, setFindMatchIdx] = useState(0);
  const [pageJumpInput, setPageJumpInput] = useState('');
  const [tocFilter, setTocFilter] = useState('');
  const [narrowViewport, setNarrowViewport] = useState(false);

  // Current reading sentence ID
  const [currentSentenceId, setCurrentSentenceId] = useState<string>(() => {
    if (doc.readerPosition?.sentenceId && index.sentenceById.has(doc.readerPosition.sentenceId)) {
      return doc.readerPosition.sentenceId;
    }
    return index.sentences[0]?.id ?? '';
  });

  // Playback state
  const [status, setStatus] = useState<PlaybackStatus>('idle');
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [rangeEndedNotice, setRangeEndedNotice] = useState<'page' | 'chapter' | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [browserVoices, setBrowserVoices] = useState<BrowserVoiceInfo[]>([]);

  // Flag & Note modals / inline editors
  const [includeDismissedFlags, setIncludeDismissedFlags] = useState(false);
  const [flagNoteTarget, setFlagNoteTarget] = useState<ReaderFlag | null>(null);
  const [flagNoteDraft, setFlagNoteDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [noteEditorOpen, setNoteEditorOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<ReaderNote | null>(null);
  const [noteTextDraft, setNoteTextDraft] = useState('');
  const [noteSketchDraft, setNoteSketchDraft] = useState<string | undefined>(undefined);
  const [showSketchPad, setShowSketchPad] = useState(false);

  // Quick Flashcard composer pinned to active sentence
  const [quickCardOpen, setQuickCardOpen] = useState(false);
  const [quickFront, setQuickFront] = useState('');
  const [quickBack, setQuickBack] = useState('');
  const [quickLevel, setQuickLevel] = useState<Flashcard['level']>('integrated');

  // AI Passage Tutor state
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiReply, setAiReply] = useState<{
    promptLabel: string;
    answer: string;
    citations: string[];
    sentenceId: string;
  } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // Refs for stable playback loop
  const rootRef = useRef<HTMLDivElement | null>(null);
  const textPaneRef = useRef<HTMLDivElement | null>(null);
  const playAbortRef = useRef<AbortController | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const playSessionRef = useRef(0);
  const prefsRef = useRef(prefs);
  const isOnlineRef = useRef(isOnline);

  // Load the on-device Kokoro voice in the background as soon as it is the chosen voice,
  // so pressing Play starts speaking without the model-loading wait.
  const kokoroSelected = prefs.engine === 'studio' && prefs.studioVoice.startsWith('kokoro:');
  useEffect(() => {
    if (!kokoroSelected) return;
    void import('../lib/kokoro/kokoroClient').then((m) => m.kokoroWarm().catch(() => undefined));
  }, [kokoroSelected]);
  const docRef = useRef(doc);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const posSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  prefsRef.current = prefs;
  isOnlineRef.current = isOnline;
  docRef.current = doc;

  const flags = doc.readerFlags ?? [];
  const notes = doc.readerNotes ?? [];

  const flaggedSentenceIds = useMemo(
    () => new Set(flags.filter((f) => f.status !== 'dismissed').map((f) => f.sentenceId)),
    [flags]
  );
  const notedSentenceIds = useMemo(() => new Set(notes.map((n) => n.sentenceId)), [notes]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2600);
  }, []);

  const updatePrefs = useCallback((patch: Partial<ReaderPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveReaderPreferences(next);
      return next;
    });
  }, []);

  // Live speed update for currently playing neural audio element
  useEffect(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.playbackRate = Math.min(2.5, Math.max(0.7, prefs.rate));
    }
  }, [prefs.rate]);

  // Reset position when switching documents
  useEffect(() => {
    stopPlayback();
    setRangeEndedNotice(null);
    setPlaybackError(null);
    setAiReply(null);
    setAiError(null);
    setQuickCardOpen(false);
    setNoteEditorOpen(false);
    setFlagNoteTarget(null);
    if (doc.readerPosition?.sentenceId && index.sentenceById.has(doc.readerPosition.sentenceId)) {
      setCurrentSentenceId(doc.readerPosition.sentenceId);
    } else {
      setCurrentSentenceId(index.sentences[0]?.id ?? '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  // Jump to initialSectionRef when provided (e.g., "Page 101", "p.101", or "GV Core Function")
  useEffect(() => {
    if (!initialSectionRef) return;
    const raw = initialSectionRef.trim();
    const needle = raw.toLowerCase();
    let matchIdx = -1;

    const pageMatch = raw.match(/^(?:page|p\.?)\s*(\d+)$/i);
    if (pageMatch) {
      const targetPage = Number(pageMatch[1]);
      if (Number.isFinite(targetPage) && targetPage > 0) {
        // 1. Exact pageNumber property match (PDFs with true 1-based PDF page index)
        matchIdx = doc.sections.findIndex((s) => s.pageNumber === targetPage);
        // 2. Exact refLabel page match (e.g., "Page 12 Section 3" or "Page 101")
        if (matchIdx < 0) {
          const exactPageRe = new RegExp(`\\b(?:page|p\\.?)\\s*${targetPage}\\b`, 'i');
          matchIdx = doc.sections.findIndex((s) => exactPageRe.test(s.refLabel));
        }
        // 3. 1-based section index fallback for non-PDF structured documents
        if (matchIdx < 0 && targetPage <= doc.sections.length) {
          matchIdx = targetPage - 1;
        }
      }
    }

    if (matchIdx < 0) {
      matchIdx = doc.sections.findIndex(
        (s) =>
          s.refLabel.toLowerCase().includes(needle) ||
          needle.includes(s.refLabel.toLowerCase()) ||
          s.title.toLowerCase().includes(needle)
      );
    }

    if (matchIdx >= 0) {
      const firstId = index.sectionFirstSentenceId.get(matchIdx);
      if (firstId) {
        setCurrentSentenceId(firstId);
      }
    }
  }, [initialSectionRef, doc.sections, index]);

  // Load browser speech synthesis voices
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const refresh = () => setBrowserVoices(listBrowserVoices(isOnline));
    refresh();
    window.speechSynthesis.addEventListener?.('voiceschanged', refresh);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', refresh);
    };
  }, [isOnline]);

  // Track viewport width for automatic single-page fallback on narrow screens
  useEffect(() => {
    const el = textPaneRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setNarrowViewport(entry.contentRect.width < 920);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fullPage]);

  // Track browser fullscreen changes
  useEffect(() => {
    const onFsChange = () => setIsBrowserFullscreen(Boolean(window.document.fullscreenElement));
    window.document.addEventListener('fullscreenchange', onFsChange);
    return () => window.document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Stop audio on unmount
  useEffect(() => {
    return () => {
      playAbortRef.current?.abort();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (posSaveTimerRef.current) clearTimeout(posSaveTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      phonePlayback().report('reader', 'stopped', '');
    };
  }, []);

  // Automatic real reading-time tracking (logs +1 minute every 60s of active reading or playback)
  useEffect(() => {
    if (!onLogReadingMinutes) return;
    let activeSeconds = 0;
    let lastInteraction = Date.now();
    const bump = () => {
      lastInteraction = Date.now();
    };
    window.addEventListener('pointerdown', bump, { passive: true });
    window.addEventListener('keydown', bump, { passive: true });
    window.addEventListener('wheel', bump, { passive: true });

    const interval = setInterval(() => {
      const visible = window.document.visibilityState === 'visible';
      const activelyReading = status === 'playing' || Date.now() - lastInteraction < 75_000;
      if (visible && activelyReading) {
        activeSeconds += 10;
        if (activeSeconds >= 60) {
          activeSeconds -= 60;
          onLogReadingMinutes(1);
        }
      }
    }, 10_000);

    return () => {
      clearInterval(interval);
      window.removeEventListener('pointerdown', bump);
      window.removeEventListener('keydown', bump);
      window.removeEventListener('wheel', bump);
    };
  }, [status, onLogReadingMinutes]);

  const currentSentence =
    index.sentenceById.get(currentSentenceId) ?? index.sentences[0] ?? null;

  const currentPage: ReaderPage | null = currentSentence
    ? (index.pageBySentenceId.get(currentSentence.id) ?? index.pages[0] ?? null)
    : (index.pages[0] ?? null);

  const progressPercent = useMemo(() => {
    if (!currentSentence || index.sentences.length === 0) return 0;
    return ((currentSentence.ordinal + 1) / index.sentences.length) * 100;
  }, [currentSentence, index.sentences.length]);

  const estMinutesLeft = useMemo(() => {
    if (!currentSentence || index.sentences.length === 0) return 0;
    const remainingRatio = Math.max(
      0,
      1 - (currentSentence.ordinal + 1) / index.sentences.length
    );
    const wordsLeft = Math.round(index.totalWords * remainingRatio);
    const wpm = Math.round(185 * prefs.rate);
    return Math.max(1, Math.ceil(wordsLeft / Math.max(90, wpm)));
  }, [currentSentence, index.sentences.length, index.totalWords, prefs.rate]);

  // Persist reading bookmark (debounced)
  const schedulePositionSave = useCallback(
    (sentenceId: string) => {
      const sent = index.sentenceById.get(sentenceId);
      if (!sent) return;
      if (posSaveTimerRef.current) clearTimeout(posSaveTimerRef.current);
      posSaveTimerRef.current = setTimeout(() => {
        const latest = docRef.current;
        if (latest.readerPosition?.sentenceId === sentenceId) return;
        onUpdateDocument({
          ...latest,
          readerPosition: {
            sentenceId,
            ordinal: sent.ordinal,
            totalSentences: index.sentences.length,
            updatedAt: Date.now(),
          },
        });
      }, 900);
    },
    [index, onUpdateDocument]
  );

  // Scroll active sentence into view cleanly
  useEffect(() => {
    if (!currentSentenceId || !textPaneRef.current) return;
    const pane = textPaneRef.current;
    const el = pane.querySelector<HTMLElement>(`[data-sid="${CSS.escape(currentSentenceId)}"]`);
    if (!el) return;
    const elRect = el.getBoundingClientRect();
    const paneRect = pane.getBoundingClientRect();
    if (elRect.top < paneRect.top + 56 || elRect.bottom > paneRect.bottom - 56) {
      el.scrollIntoView({
        block: 'center',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
      });
    }
  }, [currentSentenceId, prefs.layout, fullPage]);

  // ============================================================================
  // Read-Aloud Playback Engine (Dual Engine + Lookahead Prefetch + Read Scope)
  // ============================================================================

  const stopPlayback = useCallback((nextStatus: PlaybackStatus = 'paused') => {
    playSessionRef.current += 1;
    playAbortRef.current?.abort();
    playAbortRef.current = null;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setStatus((prev) => (prev === 'idle' ? 'idle' : nextStatus));
  }, []);

  // Starting a Listen button elsewhere stops the reader, and the reader stops a Listen button.
  useEffect(
    () =>
      registerSpeechPlayer('reader', () => {
        if (playAbortRef.current) stopPlayback('paused');
      }),
    [stopPlayback]
  );

  const getSpeakableText = useCallback((raw: string): string => {
    const p = prefsRef.current;
    return applyPronunciationHints(raw, {
      enabled: p.pronunciationEnabled,
      techAcronyms: p.techAcronymsEnabled,
      list: p.pronunciationList,
    });
  }, []);

  const computeRangeBounds = useCallback(
    (anchorId: string, range: ReaderRangeChoice): { startOrd: number; endOrd: number } => {
      const total = index.sentences.length;
      if (total === 0) return { startOrd: 0, endOrd: -1 };
      const anchor = index.sentenceById.get(anchorId) ?? index.sentences[0]!;
      if (range === 'book') {
        return { startOrd: anchor.ordinal, endOrd: total - 1 };
      }
      if (range === 'chapter') {
        const firstId = index.sectionFirstSentenceId.get(anchor.sectionIndex);
        const lastId = index.sectionLastSentenceId.get(anchor.sectionIndex);
        const firstOrd = (firstId ? index.sentenceById.get(firstId)?.ordinal : anchor.ordinal) ?? 0;
        const lastOrd = (lastId ? index.sentenceById.get(lastId)?.ordinal : total - 1) ?? total - 1;
        // Start from anchor if already inside chapter, otherwise chapter start
        return { startOrd: Math.max(firstOrd, anchor.ordinal), endOrd: lastOrd };
      }
      // range === 'page'
      const page = index.pageBySentenceId.get(anchor.id) ?? index.pages[0];
      if (!page) return { startOrd: anchor.ordinal, endOrd: total - 1 };
      const firstOrd = index.sentenceById.get(page.firstSentenceId)?.ordinal ?? anchor.ordinal;
      const lastOrd = index.sentenceById.get(page.lastSentenceId)?.ordinal ?? total - 1;
      return { startOrd: Math.max(firstOrd, anchor.ordinal), endOrd: lastOrd };
    },
    [index]
  );

  const startPlaybackFrom = useCallback(
    async (startSentenceId: string, overrideRange?: ReaderRangeChoice) => {
      if (index.sentences.length === 0) return;
      const effectiveRange = overrideRange ?? readRange;
      const { startOrd, endOrd } = computeRangeBounds(startSentenceId, effectiveRange);
      if (startOrd > endOrd) return;

      playSessionRef.current += 1;
      const sessionId = playSessionRef.current;
      playAbortRef.current?.abort();
      const abortController = new AbortController();
      playAbortRef.current = abortController;

      setPlaybackError(null);
      setRangeEndedNotice(null);

      let ord = startOrd;
      while (ord <= endOrd) {
        if (abortController.signal.aborted || playSessionRef.current !== sessionId) return;
        const sent = index.sentences[ord];
        if (!sent) break;

        const currentPrefs = prefsRef.current;
        if (sent.isCode && currentPrefs.skipCodeBlocks) {
          ord += 1;
          continue;
        }
        if (sent.isHeading && !currentPrefs.announceHeadings) {
          ord += 1;
          continue;
        }

        setCurrentSentenceId(sent.id);
        schedulePositionSave(sent.id);

        const spokenText = getSpeakableText(sent.text).trim();
        if (!spokenText) {
          ord += 1;
          continue;
        }

        // Kokoro voices run on this device, so they work offline too.
        const useStudio =
          currentPrefs.engine === 'studio' &&
          (isOnlineRef.current || currentPrefs.studioVoice.startsWith('kokoro:'));

        // A long sentence is spoken in several chunks; every chunk is played before the
        // reader moves to the next sentence (review of 1.0.1, finding 6).
        const parts = chunkForSpeech(spokenText, 600);
        let spokenParts = 0;
        claimSpeech('reader');

        try {
          if (useStudio) {
            setStatus('buffering');

            // Ask for the sentence being read FIRST; the on-device voice handles one request
            // at a time, so prefetches queued ahead of it used to delay it (1.0.4).
            const firstPart = fetchStudioTtsBlob(
              parts[0],
              currentPrefs.studioVoice,
              currentPrefs.studioStyle,
              abortController.signal
            );
            firstPart.catch(() => undefined);

            // Then prefetch the next 2 speakable sentences in the background.
            let prefetched = 0;
            for (let look = ord + 1; look <= endOrd && prefetched < 2; look++) {
              const nextSent = index.sentences[look];
              if (!nextSent) break;
              if (nextSent.isCode && currentPrefs.skipCodeBlocks) continue;
              if (nextSent.isHeading && !currentPrefs.announceHeadings) continue;
              const nextSpoken = getSpeakableText(nextSent.text).trim();
              if (nextSpoken) {
                void fetchStudioTtsBlob(
                  chunkForSpeech(nextSpoken, 600)[0] ?? nextSpoken.slice(0, 600),
                  currentPrefs.studioVoice,
                  currentPrefs.studioStyle,
                  abortController.signal
                ).catch(() => undefined);
                prefetched += 1;
              }
            }

            for (let p = 0; p < parts.length; p++) {
              const request =
                p === 0
                  ? firstPart
                  : fetchStudioTtsBlob(parts[p], currentPrefs.studioVoice, currentPrefs.studioStyle, abortController.signal);
              if (p + 1 < parts.length) {
                void fetchStudioTtsBlob(
                  parts[p + 1],
                  currentPrefs.studioVoice,
                  currentPrefs.studioStyle,
                  abortController.signal
                ).catch(() => undefined);
              }
              const blob = await request;
              if (abortController.signal.aborted || playSessionRef.current !== sessionId) return;

              setStatus('playing');
              await playAudioBlob(blob, prefsRef.current.rate, abortController.signal, (el) => {
                activeAudioRef.current = el;
              });
              if (abortController.signal.aborted || playSessionRef.current !== sessionId) return;
              spokenParts = p + 1;
            }
          } else {
            setStatus('playing');
            for (const part of parts) {
              await speakWithBrowserVoice(
                part,
                { voiceId: currentPrefs.browserVoiceId, rate: prefsRef.current.rate },
                abortController.signal
              );
              if (abortController.signal.aborted || playSessionRef.current !== sessionId) return;
            }
          }
        } catch (err) {
          if (abortController.signal.aborted || playSessionRef.current !== sessionId) return;

          // Graceful automatic fallback from Studio Neural to Browser Natural voice on transient error
          if (useStudio) {
            try {
              const reason = err instanceof Error ? err.message : String(err);
              setPlaybackError(
                /api key|api_key|GEMINI_API_KEY|unauthori[sz]ed|permission/i.test(reason)
                  ? `${reason.replace(/^API_KEY_INVALID:\s*/, '')} Reading with your device voice for now.`
                  : 'Studio neural voice hit a hiccup — switched cleanly to browser voice.'
              );
              setStatus('playing');
              // Continue from the chunk that failed; chunks already heard are not repeated.
              for (const part of parts.slice(spokenParts)) {
                await speakWithBrowserVoice(
                  part,
                  { voiceId: currentPrefs.browserVoiceId, rate: prefsRef.current.rate },
                  abortController.signal
                );
                if (abortController.signal.aborted || playSessionRef.current !== sessionId) return;
              }
            } catch (fallbackErr) {
              setStatus('error');
              setPlaybackError(
                fallbackErr instanceof Error
                  ? fallbackErr.message
                  : err instanceof Error
                    ? err.message
                    : 'Speech playback failed.'
              );
              return;
            }
          } else {
            setStatus('error');
            setPlaybackError(err instanceof Error ? err.message : 'Speech playback failed.');
            return;
          }
        }

        if (abortController.signal.aborted || playSessionRef.current !== sessionId) return;

        // Natural cadence pause after headings or paragraph endings (scaled by playback speed)
        const block = index.blockById.get(sent.blockId);
        const isLastInBlock = block ? sent.indexInBlock === block.sentences.length - 1 : false;
        const basePause = sent.isHeading
          ? 450
          : isLastInBlock
            ? prefsRef.current.pauseBetweenParagraphsMs
            : 110;
        const scaledPause = Math.round(basePause / Math.max(0.7, prefsRef.current.rate));
        if (ord < endOrd && scaledPause > 0) {
          await sleepAbortable(scaledPause, abortController.signal);
        }

        ord += 1;
      }

      if (playSessionRef.current === sessionId && !abortController.signal.aborted) {
        setStatus('ended');
        if (effectiveRange === 'page' || effectiveRange === 'chapter') {
          setRangeEndedNotice(effectiveRange);
        }
      }
    },
    [computeRangeBounds, getSpeakableText, index, readRange, schedulePositionSave]
  );

  const togglePlay = useCallback(() => {
    if (status === 'playing' || status === 'buffering') {
      stopPlayback('paused');
      return;
    }
    const anchor = currentSentence?.id ?? index.sentences[0]?.id;
    if (!anchor) return;

    // If user chose page/chapter scope and playback already ended, restart from scope start
    if (status === 'ended' && (readRange === 'page' || readRange === 'chapter')) {
      if (readRange === 'page' && currentPage?.firstSentenceId) {
        void startPlaybackFrom(currentPage.firstSentenceId, 'page');
        return;
      }
      if (readRange === 'chapter' && currentSentence) {
        const chFirst = index.sectionFirstSentenceId.get(currentSentence.sectionIndex);
        if (chFirst) {
          void startPlaybackFrom(chFirst, 'chapter');
          return;
        }
      }
    }
    void startPlaybackFrom(anchor);
  }, [
    currentPage,
    currentSentence,
    index,
    readRange,
    startPlaybackFrom,
    status,
    stopPlayback,
  ]);

  const jumpToSentence = useCallback(
    (sentenceId: string, keepPlaying?: boolean) => {
      if (!index.sentenceById.has(sentenceId)) return;
      const shouldPlay =
        keepPlaying !== undefined ? keepPlaying : status === 'playing' || status === 'buffering';
      setCurrentSentenceId(sentenceId);
      setRangeEndedNotice(null);
      schedulePositionSave(sentenceId);
      if (shouldPlay) {
        void startPlaybackFrom(sentenceId);
      } else {
        stopPlayback('paused');
      }
    },
    [index, schedulePositionSave, startPlaybackFrom, status, stopPlayback]
  );

  const stepSentence = useCallback(
    (delta: number) => {
      if (!currentSentence) return;
      const targetIdx = Math.min(
        index.sentences.length - 1,
        Math.max(0, currentSentence.ordinal + delta)
      );
      const target = index.sentences[targetIdx];
      if (target) jumpToSentence(target.id);
    },
    [currentSentence, index.sentences, jumpToSentence]
  );

  // 1.0.6: screen-off listening and lock-screen, notification, car and headset controls.
  const mediaHandlersRef = useRef({ play: () => {}, pause: () => {}, next: () => {}, previous: () => {} });
  mediaHandlersRef.current = {
    play: () => {
      if (status !== 'playing' && status !== 'buffering') togglePlay();
    },
    pause: () => stopPlayback('paused'),
    next: () => stepSentence(1),
    previous: () => stepSentence(-1),
  };

  useEffect(
    () =>
      phonePlayback().register('reader', {
        play: () => mediaHandlersRef.current.play(),
        pause: () => mediaHandlersRef.current.pause(),
        next: () => mediaHandlersRef.current.next(),
        previous: () => mediaHandlersRef.current.previous(),
      }),
    []
  );

  const currentSectionTitle = currentSentence?.sectionTitle ?? '';
  useEffect(() => {
    if (status === 'playing' || status === 'buffering') {
      phonePlayback().report('reader', 'playing', doc.title, currentSectionTitle);
    } else if (status === 'paused' || status === 'ended' || status === 'error') {
      phonePlayback().report('reader', 'paused', doc.title, currentSectionTitle);
    }
  }, [status, doc.title, currentSectionTitle]);

  const replaySentence = useCallback(() => {
    if (!currentSentence) return;
    void startPlaybackFrom(currentSentence.id);
  }, [currentSentence, startPlaybackFrom]);

  // Page turn helpers for single / two-page spread layouts
  const effectiveTwoUp = prefs.layout === 'spread' && !narrowViewport;
  const visibleSheets = useMemo(() => {
    if (prefs.layout === 'scroll' || !currentPage) return null;
    return getPageSpread(index.pages, currentPage, effectiveTwoUp);
  }, [prefs.layout, currentPage, index.pages, effectiveTwoUp]);

  const turnPage = useCallback(
    (direction: -1 | 1) => {
      if (!currentPage) return;
      const curIdx = index.pages.indexOf(currentPage);
      if (curIdx < 0) return;
      const step = effectiveTwoUp ? 2 : 1;
      const base = effectiveTwoUp ? curIdx - (curIdx % 2) : curIdx;
      const nextIdx = Math.min(index.pages.length - 1, Math.max(0, base + direction * step));
      const nextPage = index.pages[nextIdx];
      if (nextPage?.firstSentenceId) {
        jumpToSentence(nextPage.firstSentenceId, false);
      }
    },
    [currentPage, effectiveTwoUp, index.pages, jumpToSentence]
  );

  // ============================================================================
  // Flags (Proofreading) & Notes + InkPad Sketches
  // ============================================================================

  const handleFlagCurrent = useCallback(
    (withNote: boolean) => {
      if (!currentSentence) return;
      if (prefs.pauseOnFlag && (status === 'playing' || status === 'buffering')) {
        stopPlayback('paused');
      }
      const existing = flags.find(
        (f) => f.sentenceId === currentSentence.id && f.status !== 'dismissed'
      );
      if (existing) {
        if (withNote) {
          setFlagNoteTarget(existing);
          setFlagNoteDraft(existing.note);
        } else {
          setPanel('flags');
          showToast('Sentence already flagged — opened Flags panel.');
        }
        return;
      }
      const before = index.sentences[currentSentence.ordinal - 1]?.text ?? '';
      const after = index.sentences[currentSentence.ordinal + 1]?.text ?? '';
      const now = Date.now();
      const newFlag: ReaderFlag = {
        id: `flag-${now}-${Math.random().toString(36).slice(2, 7)}`,
        sentenceId: currentSentence.id,
        blockId: currentSentence.blockId,
        sectionIndex: currentSentence.sectionIndex,
        sectionTitle: currentSentence.sectionTitle,
        refLabel: currentSentence.refLabel,
        paragraphInSection: currentSentence.paragraphInSection,
        quote: currentSentence.text,
        contextBefore: before,
        contextAfter: after,
        note: '',
        fixedText: '',
        status: 'open',
        createdAt: now,
        updatedAt: now,
      };
      onUpdateDocument({
        ...doc,
        readerFlags: [...flags, newFlag],
        updatedAt: now,
      });
      if (withNote) {
        setFlagNoteTarget(newFlag);
        setFlagNoteDraft('');
      } else {
        showToast('Sentence flagged for review.');
      }
    },
    [currentSentence, doc, flags, index.sentences, onUpdateDocument, prefs.pauseOnFlag, showToast, status, stopPlayback]
  );

  const handleUpdateFlag = useCallback(
    (updated: ReaderFlag) => {
      const next = flags.map((f) => (f.id === updated.id ? { ...updated, updatedAt: Date.now() } : f));
      onUpdateDocument({ ...doc, readerFlags: next, updatedAt: Date.now() });
    },
    [doc, flags, onUpdateDocument]
  );

  const handleDeleteFlag = useCallback(
    (flagId: string) => {
      const next = flags.filter((f) => f.id !== flagId);
      onUpdateDocument({ ...doc, readerFlags: next, updatedAt: Date.now() });
      setConfirmDeleteId(null);
      showToast('Flag deleted.');
    },
    [doc, flags, onUpdateDocument, showToast]
  );

  const openNewNoteEditor = useCallback(() => {
    if (!currentSentence) return;
    setEditingNote(null);
    setNoteTextDraft('');
    setNoteSketchDraft(undefined);
    setShowSketchPad(false);
    setNoteEditorOpen(true);
  }, [currentSentence]);

  const openEditNote = useCallback((note: ReaderNote) => {
    setEditingNote(note);
    setNoteTextDraft(note.text);
    setNoteSketchDraft(note.sketch);
    setShowSketchPad(Boolean(note.sketch));
    setNoteEditorOpen(true);
  }, []);

  const handleSaveNote = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!noteTextDraft.trim() && !noteSketchDraft) return;
      const now = Date.now();
      if (editingNote) {
        const next = notes.map((n) =>
          n.id === editingNote.id
            ? {
                ...n,
                text: noteTextDraft.trim(),
                sketch: noteSketchDraft,
                updatedAt: now,
              }
            : n
        );
        onUpdateDocument({ ...doc, readerNotes: next, updatedAt: now });
        showToast('Note updated.');
      } else if (currentSentence) {
        const newNote: ReaderNote = {
          id: `rnote-${now}-${Math.random().toString(36).slice(2, 7)}`,
          sentenceId: currentSentence.id,
          blockId: currentSentence.blockId,
          sectionIndex: currentSentence.sectionIndex,
          sectionTitle: currentSentence.sectionTitle,
          refLabel: currentSentence.refLabel,
          paragraphInSection: currentSentence.paragraphInSection,
          quote: currentSentence.text,
          text: noteTextDraft.trim(),
          ...(noteSketchDraft ? { sketch: noteSketchDraft } : {}),
          source: 'me',
          createdAt: now,
          updatedAt: now,
        };
        onUpdateDocument({ ...doc, readerNotes: [...notes, newNote], updatedAt: now });
        showToast('Note saved to document.');
      }
      setNoteEditorOpen(false);
      setEditingNote(null);
    },
    [currentSentence, doc, editingNote, noteSketchDraft, noteTextDraft, notes, onUpdateDocument, showToast]
  );

  const handleDeleteNote = useCallback(
    (noteId: string) => {
      const next = notes.filter((n) => n.id !== noteId);
      onUpdateDocument({ ...doc, readerNotes: next, updatedAt: Date.now() });
      setConfirmDeleteId(null);
      showToast('Note deleted.');
    },
    [doc, notes, onUpdateDocument, showToast]
  );

  // ============================================================================
  // Framework Distiller Study Bridges: Quick Flashcard + AI Passage Tutor
  // ============================================================================

  const openQuickFlashcard = useCallback(() => {
    if (!currentSentence) return;
    setQuickFront(
      `Explain the meaning and operational significance of this passage (${currentSentence.refLabel}):`
    );
    setQuickBack(currentSentence.text);
    setQuickCardOpen(true);
  }, [currentSentence]);

  const handleCreateQuickCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSentence || !quickFront.trim() || !quickBack.trim()) return;
    const now = Date.now();
    const card: Flashcard = {
      id: `fc-reader-${now}-${Math.random().toString(36).slice(2, 6)}`,
      documentId: doc.id,
      sourceRef: `${currentSentence.refLabel} · ${currentSentence.sectionTitle}`,
      lens: doc.lens,
      level: quickLevel,
      front: quickFront.trim(),
      back: quickBack.trim(),
      schemaLink: `${doc.shortCode} · ${currentSentence.sectionTitle}`,
      sourceExcerpt: currentSentence.text.slice(0, 320),
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      lapses: 0,
      dueAt: now,
      createdAt: now,
    };
    onAddFlashcard(card);
    setQuickCardOpen(false);
    showToast('Pinned sentence to Recall flashcards.');
  };

  const runAiPassageQuery = useCallback(
    async (promptLabel: string, question: string, scopeMode: 'sentence' | 'page' | 'chapter') => {
      if (!isOnline) {
        setAiError('AI Passage Tutor requires an internet connection.');
        return;
      }
      if (!currentSentence) return;
      setPanel('ai');
      setAiError(null);
      setAiLoading(true);
      try {
        let contextBlocks: ReaderBlock[] = [];
        if (scopeMode === 'sentence') {
          const curBlockIdx = index.blocks.findIndex((b) => b.id === currentSentence.blockId);
          contextBlocks = index.blocks.slice(Math.max(0, curBlockIdx - 1), curBlockIdx + 2);
        } else if (scopeMode === 'page' && currentPage) {
          const ids = new Set(currentPage.blockIds);
          contextBlocks = index.blocks.filter((b) => ids.has(b.id));
        } else {
          contextBlocks = index.blocks.filter(
            (b) => b.sectionIndex === currentSentence.sectionIndex
          );
        }

        const contextText = contextBlocks
          .map((b) => b.text)
          .join('\n\n')
          .slice(0, 14000);

        const json = await safeFetchJson<{ answer: string; citations?: string[] }>(
          '/api/ask',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: doc.title,
              lens: doc.lens,
              question,
              sections: [
                {
                  refLabel: `${currentSentence.refLabel} (${currentSentence.sectionTitle})`,
                  title: currentSentence.sectionTitle,
                  content: contextText,
                },
              ],
            }),
          },
          { timeoutMs: 75_000, retries: 1 }
        );

        setAiReply({
          promptLabel,
          answer: json.answer,
          citations: json.citations ?? [currentSentence.refLabel],
          sentenceId: currentSentence.id,
        });
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'Failed to reach AI Study Tutor.');
      } finally {
        setAiLoading(false);
      }
    },
    [currentPage, currentSentence, doc.lens, doc.title, index.blocks, isOnline]
  );

  const saveAiReplyAsNote = () => {
    if (!aiReply) return;
    const sent = index.sentenceById.get(aiReply.sentenceId) ?? currentSentence;
    if (!sent) return;
    const now = Date.now();
    const newNote: ReaderNote = {
      id: `rnote-ai-${now}-${Math.random().toString(36).slice(2, 6)}`,
      sentenceId: sent.id,
      blockId: sent.blockId,
      sectionIndex: sent.sectionIndex,
      sectionTitle: sent.sectionTitle,
      refLabel: sent.refLabel,
      paragraphInSection: sent.paragraphInSection,
      quote: sent.text,
      text: `${aiReply.promptLabel}\n\n${aiReply.answer}`,
      source: 'ai',
      createdAt: now,
      updatedAt: now,
    };
    onUpdateDocument({ ...doc, readerNotes: [...notes, newNote], updatedAt: now });
    showToast('AI explanation saved to Reading Notes.');
  };

  // ============================================================================
  // In-Document Find & Page Jump
  // ============================================================================

  const findMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    return index.sentences.filter((s) => s.text.toLowerCase().includes(q));
  }, [findQuery, index.sentences]);

  const jumpToFindMatch = (idx: number) => {
    if (findMatches.length === 0) return;
    const wrapped = ((idx % findMatches.length) + findMatches.length) % findMatches.length;
    setFindMatchIdx(wrapped);
    jumpToSentence(findMatches[wrapped]!.id, false);
  };

  const handlePageJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number.parseInt(pageJumpInput.trim(), 10);
    if (!Number.isFinite(num) || num < 1 || num > index.pages.length) return;
    const page = index.pages[num - 1];
    if (page?.firstSentenceId) {
      jumpToSentence(page.firstSentenceId, false);
      setPageJumpInput('');
    }
  };

  // ============================================================================
  // Keyboard Shortcuts (matching rock0ne/readaloud muscle memory!)
  // ============================================================================

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (noteEditorOpen) {
          setNoteEditorOpen(false);
        } else if (flagNoteTarget) {
          setFlagNoteTarget(null);
        } else if (quickCardOpen) {
          setQuickCardOpen(false);
        } else if (findOpen) {
          setFindOpen(false);
        } else if (focusMode) {
          setFocusMode(false);
        } else if (panel) {
          setPanel(null);
        }
        return;
      }

      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepSentence(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepSentence(-1);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        replaySentence();
      } else if (e.key === '[') {
        e.preventDefault();
        updatePrefs({ rate: Math.max(0.7, Number((prefs.rate - 0.1).toFixed(1))) });
      } else if (e.key === ']') {
        e.preventDefault();
        updatePrefs({ rate: Math.min(2.5, Number((prefs.rate + 0.1).toFixed(1))) });
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        handleFlagCurrent(false);
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        handleFlagCurrent(true);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        openNewNoteEditor();
      } else if (e.key === '/') {
        e.preventDefault();
        setFindOpen(true);
      } else if (e.key === 'PageDown' && prefs.layout !== 'scroll') {
        e.preventDefault();
        turnPage(1);
      } else if (e.key === 'PageUp' && prefs.layout !== 'scroll') {
        e.preventDefault();
        turnPage(-1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    findOpen,
    flagNoteTarget,
    focusMode,
    handleFlagCurrent,
    noteEditorOpen,
    openNewNoteEditor,
    panel,
    prefs.layout,
    prefs.rate,
    quickCardOpen,
    replaySentence,
    stepSentence,
    togglePlay,
    turnPage,
    updatePrefs,
  ]);

  const toggleBrowserFullscreen = async () => {
    try {
      if (window.document.fullscreenElement) {
        await window.document.exitFullscreen();
      } else if (rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
      }
    } catch {
      // ignore iframe fullscreen restriction
    }
  };

  // ============================================================================
  // Render Helpers for Blocks & Sentences
  // ============================================================================

  const tone = TONE_STYLES[prefs.tone];
  const fontSpec = FONT_STACKS[prefs.font];
  const pronunciationCheck = useMemo(
    () => parsePronunciations(prefs.pronunciationList),
    [prefs.pronunciationList]
  );

  const renderBlock = (block: ReaderBlock) => {
    const renderSentences = () => {
      const nodes: React.ReactNode[] = [];
      let cursor = 0;
      for (const s of block.sentences) {
        if (s.start > cursor) {
          nodes.push(block.text.slice(cursor, s.start));
        }
        const isCurrent = s.id === currentSentenceId;
        const isFlagged = flaggedSentenceIds.has(s.id);
        const isNoted = notedSentenceIds.has(s.id);
        nodes.push(
          <span
            key={s.id}
            data-sid={s.id}
            onClick={() => jumpToSentence(s.id)}
            className={`cursor-pointer rounded-[3px] px-0.5 -mx-0.5 transition-colors duration-150 ${
              isCurrent
                ? tone.highlightBg
                : 'hover:bg-slate-200/60 dark:hover:bg-slate-700/40'
            } ${
              isFlagged
                ? 'underline decoration-amber-500 decoration-2 underline-offset-4'
                : isNoted
                  ? 'underline decoration-blue-400/70 decoration-dotted underline-offset-4'
                  : ''
            }`}
          >
            {s.text}
          </span>
        );
        cursor = s.end;
      }
      if (cursor < block.text.length) {
        nodes.push(block.text.slice(cursor));
      }
      return nodes;
    };

    if (block.type === 'heading') {
      const isSectionHeading = block.level === 1;
      return (
        <div
          key={block.id}
          className={isSectionHeading ? 'pt-7 first:pt-0 pb-2' : 'pt-4 pb-1'}
        >
          {isSectionHeading && (
            <div className={`text-[11px] font-mono mb-1.5 ${tone.muted}`}>
              {block.refLabel} · Section {block.sectionIndex + 1} of {doc.sections.length}
            </div>
          )}
          <h2
            className={`font-semibold tracking-tight ${tone.text} ${
              isSectionHeading ? 'text-[1.32em] leading-snug' : 'text-[1.12em] leading-snug'
            }`}
          >
            {renderSentences()}
          </h2>
        </div>
      );
    }

    if (block.type === 'code') {
      return (
        <pre
          key={block.id}
          title={prefs.skipCodeBlocks ? 'Code block is skipped while reading aloud' : undefined}
          className={`my-4 rounded-lg border ${tone.border} px-4 py-3 text-[0.82em] leading-relaxed font-mono overflow-x-auto whitespace-pre-wrap ${
            prefs.tone === 'night'
              ? 'bg-[#0A0E14] text-slate-300'
              : prefs.tone === 'sepia'
                ? 'bg-[#ECE3CE] text-[#2D241B]'
                : 'bg-slate-100/90 dark:bg-slate-900/90 text-slate-800 dark:text-slate-200'
          } ${prefs.skipCodeBlocks ? 'opacity-75' : ''}`}
        >
          {prefs.skipCodeBlocks && (
            <div className={`text-[10px] font-sans mb-1.5 select-none ${tone.muted}`}>
              Code / command block · skipped during audio narration
            </div>
          )}
          <code>{renderSentences()}</code>
        </pre>
      );
    }

    if (block.type === 'quote') {
      return (
        <blockquote
          key={block.id}
          className={`my-4 rounded-lg border ${tone.border} px-4 py-3 italic ${tone.text} opacity-90`}
        >
          {renderSentences()}
        </blockquote>
      );
    }

    if (block.type === 'list-item') {
      return (
        <p key={block.id} className={`my-2 pl-5 relative ${tone.text}`}>
          <span
            aria-hidden="true"
            className={`absolute left-1.5 top-0 select-none ${tone.muted}`}
          >
            •
          </span>
          {renderSentences()}
        </p>
      );
    }

    return (
      <p key={block.id} className={`my-3.5 ${tone.text}`}>
        {renderSentences()}
      </p>
    );
  };

  const openFlagsCount = flags.filter((f) => f.status === 'open').length;
  const shownFlags = useMemo(
    () =>
      [...flags]
        .filter((f) => includeDismissedFlags || f.status !== 'dismissed')
        .sort((a, b) => {
          const oa = index.sentenceById.get(a.sentenceId)?.ordinal ?? 0;
          const ob = index.sentenceById.get(b.sentenceId)?.ordinal ?? 0;
          return oa - ob;
        }),
    [flags, includeDismissedFlags, index.sentenceById]
  );

  const sortedNotes = useMemo(
    () =>
      [...notes].sort((a, b) => {
        const oa = index.sentenceById.get(a.sentenceId)?.ordinal ?? 0;
        const ob = index.sentenceById.get(b.sentenceId)?.ordinal ?? 0;
        return oa - ob;
      }),
    [notes, index.sentenceById]
  );

  const filteredTocSections = useMemo(() => {
    const q = tocFilter.trim().toLowerCase();
    return doc.sections
      .map((sec, idx) => ({ sec, idx }))
      .filter(({ sec }) =>
        !q
          ? true
          : sec.title.toLowerCase().includes(q) ||
            sec.refLabel.toLowerCase().includes(q) ||
            sec.content.toLowerCase().includes(q)
      );
  }, [doc.sections, tocFilter]);

  const isPlaying = status === 'playing' || status === 'buffering';

  const containerClass = fullPage
    ? `fixed inset-0 z-50 flex flex-col ${tone.canvasBg}`
    : `rounded-xl border ${tone.border} overflow-hidden flex flex-col h-[78vh] min-h-[600px] ${tone.canvasBg}`;

  return (
    <div ref={rootRef} className={containerClass}>
      {/* ==================================================================== */}
      {/* 1. QUIET READER TOP BAR                                              */}
      {/* ==================================================================== */}
      {!focusMode && (
        <header
          className={`shrink-0 border-b ${tone.border} ${tone.sheetBg} px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3`}
        >
          {/* Left: Back / Document Identity */}
          <div className="flex items-center gap-2.5 min-w-0 max-w-xs sm:max-w-sm">
            {fullPage ? (
              <button
                type="button"
                onClick={() => {
                  stopPlayback('paused');
                  onToggleFullPage(false);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border ${tone.border} px-2.5 py-1.5 text-xs font-medium ${tone.text} hover:bg-slate-100/70 dark:hover:bg-slate-800/70 whitespace-nowrap shrink-0`}
                title="Return to Document Summary"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onToggleFullPage(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
                title="Open dedicated full-page reading view"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Full Reading Page
              </button>
            )}
            <div className="min-w-0">
              <div className={`text-xs font-semibold truncate ${tone.text}`} title={doc.title}>
                {doc.title}
              </div>
              <div className={`text-[11px] truncate ${tone.muted}`}>
                {currentSentence?.sectionTitle || doc.shortCode}
              </div>
            </div>
          </div>

          {/* Center: Read-Aloud Transport & Listening Scope */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepSentence(-1)}
              className={`p-2 rounded-lg ${tone.text} hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors`}
              title="Previous sentence (←)"
              aria-label="Previous sentence"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              title={isPlaying ? 'Pause reading (Space)' : 'Read aloud from current sentence (Space)'}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {status === 'buffering' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{status === 'buffering' ? 'Loading' : isPlaying ? 'Pause' : 'Read Aloud'}</span>
            </button>
            <button
              type="button"
              onClick={() => stepSentence(1)}
              className={`p-2 rounded-lg ${tone.text} hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors`}
              title="Next sentence (→)"
              aria-label="Next sentence"
            >
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={replaySentence}
              className={`p-2 rounded-lg ${tone.text} hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors`}
              title="Replay sentence (R)"
              aria-label="Replay sentence"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <label className="hidden sm:inline-flex items-center gap-1.5 ml-1">
              <span className="sr-only">Read scope</span>
              <select
                value={readRange}
                onChange={(e) => setReadRange(e.target.value as ReaderRangeChoice)}
                title="Listening scope: Whole document, This chapter only, or This page only"
                className={`rounded-lg border ${tone.border} ${tone.sheetBg} ${tone.text} px-2 py-1.5 text-xs focus:outline-none focus:border-blue-600`}
              >
                <option value="book">Whole doc</option>
                <option value="chapter">This chapter</option>
                <option value="page">This page</option>
              </select>
            </label>
          </div>

          {/* Right: Reader Inspector Panels & View Modes */}
          <div className="flex items-center gap-1 flex-wrap">
            {(
              [
                { id: 'toc', label: 'Contents', icon: List, count: 0 },
                { id: 'flags', label: 'Flags', icon: FlagIcon, count: openFlagsCount },
                { id: 'notes', label: 'Notes', icon: PenLine, count: notes.length },
                { id: 'ai', label: 'Tutor', icon: Sparkles, count: 0 },
                { id: 'appearance', label: 'Aa', icon: SlidersHorizontal, count: 0 },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = panel === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPanel((p) => (p === item.id ? null : item.id))}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : `${tone.text} hover:bg-slate-200/60 dark:hover:bg-slate-800/70`
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">{item.label}</span>
                  {item.count > 0 && (
                    <span className="font-mono text-[11px] tabular-nums opacity-80">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}

            <div className={`w-px h-4 mx-1 ${tone.border} border-l`} aria-hidden="true" />

            <button
              type="button"
              onClick={() => setFindOpen((v) => !v)}
              className={`p-1.5 rounded-lg ${tone.text} hover:bg-slate-200/60 dark:hover:bg-slate-800/70`}
              title="Find text or jump to page (/)"
              aria-label="Find in document"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                updatePrefs({
                  layout:
                    prefs.layout === 'scroll'
                      ? 'single'
                      : prefs.layout === 'single'
                        ? 'spread'
                        : 'scroll',
                })
              }
              className={`p-1.5 rounded-lg ${tone.text} hover:bg-slate-200/60 dark:hover:bg-slate-800/70`}
              title={`Layout: ${prefs.layout === 'scroll' ? 'Continuous scroll' : prefs.layout === 'single' ? 'Single page' : 'Two-page book spread'} (click to cycle)`}
              aria-label="Cycle reading layout"
            >
              {prefs.layout === 'spread' ? (
                <Columns2 className="w-4 h-4" />
              ) : (
                <BookOpen className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setFocusMode(true)}
              className={`p-1.5 rounded-lg ${tone.text} hover:bg-slate-200/60 dark:hover:bg-slate-800/70`}
              title="Focus mode — hide chrome (Esc to exit)"
              aria-label="Enter focus mode"
            >
              <EyeOff className="w-4 h-4" />
            </button>
            {fullPage && (
              <button
                type="button"
                onClick={toggleBrowserFullscreen}
                className={`hidden sm:inline-flex p-1.5 rounded-lg ${tone.text} hover:bg-slate-200/60 dark:hover:bg-slate-800/70`}
                title={isBrowserFullscreen ? 'Exit fullscreen' : 'Browser fullscreen'}
                aria-label="Toggle fullscreen"
              >
                {isBrowserFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            )}
          </div>
        </header>
      )}

      {/* ==================================================================== */}
      {/* 2. READING PROGRESS BAR + COMPACT ACTIVE-SENTENCE ACTION STRIP       */}
      {/* ==================================================================== */}
      {!focusMode ? (
        <div
          className={`shrink-0 border-b ${tone.border} ${tone.sheetBg} px-4 py-1.5 flex flex-wrap items-center justify-between gap-3 text-[11px]`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-24 sm:w-32 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden shrink-0">
              <div
                className="h-full bg-blue-600 transition-transform duration-200 origin-left"
                style={{ transform: `scaleX(${Math.min(1, progressPercent / 100)})` }}
              />
            </div>
            <span className={`font-mono tabular-nums whitespace-nowrap ${tone.muted}`}>
              Page {currentPage?.pageNumber ?? 1} / {Math.max(1, index.pages.length)}
            </span>
            <span aria-hidden="true" className={tone.muted}>
              ·
            </span>
            <span className={`font-mono tabular-nums whitespace-nowrap ${tone.muted}`}>
              {progressPercent.toFixed(1)}%
            </span>
            <span aria-hidden="true" className={`hidden sm:inline ${tone.muted}`}>
              ·
            </span>
            <span className={`hidden sm:inline tabular-nums whitespace-nowrap ${tone.muted}`}>
              ~{estMinutesLeft} min left
            </span>
          </div>

          {/* Quick Study Actions bound to the currently selected/spoken sentence */}
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              disabled={!currentSentence || aiLoading}
              onClick={() =>
                currentSentence &&
                void runAiPassageQuery(
                  `Explain passage (${currentSentence.refLabel})`,
                  `Explain this passage clearly in plain language and connect it to practical ${LENS_META[doc.lens].label} application:\n\n"${currentSentence.text}"`,
                  'sentence'
                )
              }
              className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="w-3 h-3" />
              Explain Passage
            </button>
            <button
              type="button"
              disabled={!currentSentence}
              onClick={openQuickFlashcard}
              className={`inline-flex items-center gap-1 font-medium ${tone.text} hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap`}
            >
              <Plus className="w-3 h-3" />
              Pin to Flashcard
            </button>
            <button
              type="button"
              disabled={!currentSentence}
              onClick={openNewNoteEditor}
              className={`inline-flex items-center gap-1 font-medium ${tone.text} hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap`}
              title="Add typed or handwritten sketch note (M)"
            >
              <PenLine className="w-3 h-3" />
              Note / Sketch
            </button>
          </div>
        </div>
      ) : (
        <div className="fixed top-4 right-4 z-50 flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={() => setFocusMode(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 shadow-sm"
          >
            <Eye className="w-3.5 h-3.5" />
            Exit Focus (Esc)
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 3. IN-DOCUMENT FIND & PAGE JUMP BAR                                  */}
      {/* ==================================================================== */}
      {findOpen && !focusMode && (
        <div
          className={`shrink-0 border-b ${tone.border} ${tone.sheetBg} px-4 py-2 flex flex-wrap items-center gap-3`}
        >
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                setFindMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  jumpToFindMatch(e.shiftKey ? findMatchIdx - 1 : findMatchIdx + 1);
                }
              }}
              placeholder="Find text in this document..."
              className={`w-full rounded-lg border ${tone.border} ${tone.canvasBg} ${tone.text} pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-blue-600`}
            />
          </div>
          {findQuery.trim().length >= 2 && (
            <div className="flex items-center gap-1.5 text-xs">
              <span className={`font-mono tabular-nums ${tone.muted}`}>
                {findMatches.length === 0
                  ? '0 matches'
                  : `${findMatchIdx + 1} / ${findMatches.length}`}
              </span>
              <button
                type="button"
                disabled={findMatches.length === 0}
                onClick={() => jumpToFindMatch(findMatchIdx - 1)}
                className={`p-1 rounded border ${tone.border} ${tone.text} disabled:opacity-40`}
                aria-label="Previous match"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={findMatches.length === 0}
                onClick={() => jumpToFindMatch(findMatchIdx + 1)}
                className={`p-1 rounded border ${tone.border} ${tone.text} disabled:opacity-40`}
                aria-label="Next match"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <form onSubmit={handlePageJumpSubmit} className="flex items-center gap-1.5 ml-auto">
            <label className={`text-xs ${tone.muted}`}>Go to page</label>
            <input
              type="number"
              min={1}
              max={Math.max(1, index.pages.length)}
              value={pageJumpInput}
              onChange={(e) => setPageJumpInput(e.target.value)}
              placeholder={`1-${index.pages.length}`}
              className={`w-20 rounded-lg border ${tone.border} ${tone.canvasBg} ${tone.text} px-2 py-1 text-xs font-mono tabular-nums`}
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-900 dark:bg-slate-100 px-2.5 py-1 text-xs font-medium text-white dark:text-slate-900"
            >
              Go
            </button>
            <button
              type="button"
              onClick={() => setFindOpen(false)}
              className={`p-1 rounded ${tone.muted} hover:${tone.text}`}
              aria-label="Close find bar"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* Notices (Playback Error / End-of-Scope Continuation / Toast) */}
      {(playbackError || rangeEndedNotice) && (
        <div
          className={`shrink-0 border-b ${tone.border} px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
            playbackError
              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
              : 'bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {playbackError
              ? playbackError
              : `Finished this ${rangeEndedNotice}. Press Play to repeat it, or switch to Whole doc to continue.`}
          </span>
          <div className="flex items-center gap-2">
            {rangeEndedNotice && currentSentence && (
              <button
                type="button"
                onClick={() => {
                  setReadRange('book');
                  setRangeEndedNotice(null);
                  const nextSent = index.sentences[currentSentence.ordinal + 1];
                  if (nextSent) {
                    void startPlaybackFrom(nextSent.id, 'book');
                  }
                }}
                className="rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
              >
                Continue Whole Document
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPlaybackError(null);
                setRangeEndedNotice(null);
              }}
              className="p-1 opacity-70 hover:opacity-100"
              aria-label="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 4. MAIN READING BODY + OPTIONAL SLIDE-OVER INSPECTOR PANEL           */}
      {/* ==================================================================== */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Reading Canvas */}
        <div
          ref={textPaneRef}
          className="flex-1 min-w-0 overflow-y-auto px-4 sm:px-8 py-6 sm:py-10"
        >
          {index.blocks.length === 0 ? (
            <div className={`max-w-lg mx-auto text-center py-16 space-y-2 ${tone.muted}`}>
              <BookOpen className="w-8 h-8 mx-auto opacity-50" />
              <p className="text-sm font-medium">No readable sections found in this document.</p>
            </div>
          ) : visibleSheets ? (
            /* PAGED / TWO-PAGE BOOK SPREAD LAYOUT */
            <div className="max-w-6xl mx-auto space-y-6">
              <div
                className={`grid gap-6 ${
                  visibleSheets.length > 1 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 max-w-3xl mx-auto'
                }`}
              >
                {visibleSheets.map((sheet) => {
                  const idSet = new Set(sheet.blockIds);
                  const sheetBlocks = index.blocks.filter((b) => idSet.has(b.id));
                  return (
                    <article
                      key={sheet.key}
                      aria-label={`Page ${sheet.label}`}
                      className={`rounded-xl border ${tone.border} ${tone.sheetBg} px-6 sm:px-10 py-8 min-h-[60vh] flex flex-col justify-between shadow-xs`}
                      style={{
                        fontFamily: fontSpec.family,
                        fontSize: `${prefs.fontSizePx}px`,
                        lineHeight: prefs.lineSpacing,
                        letterSpacing: fontSpec.tracking,
                      }}
                    >
                      <div className="max-w-[68ch]">{sheetBlocks.map(renderBlock)}</div>
                      <footer
                        className={`pt-6 mt-6 border-t ${tone.border} flex items-center justify-between text-xs font-mono tabular-nums ${tone.muted}`}
                      >
                        <span className="truncate">{sheet.sectionTitle}</span>
                        <span className="shrink-0 ml-3">Page {sheet.label}</span>
                      </footer>
                    </article>
                  );
                })}
              </div>

              {/* Page Turn Controls */}
              <div className="flex items-center justify-center gap-4 pt-2 pb-6">
                <button
                  type="button"
                  disabled={!currentPage || currentPage.pageNumber <= 1}
                  onClick={() => turnPage(-1)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border ${tone.border} ${tone.sheetBg} px-4 py-2 text-xs font-medium ${tone.text} hover:bg-slate-100/70 dark:hover:bg-slate-800/70 disabled:opacity-40`}
                >
                  <ChevronLeft className="w-4 h-4" />
                  Previous Page
                </button>
                <span className={`text-xs font-mono tabular-nums ${tone.muted}`}>
                  Page {visibleSheets.map((s) => s.label).join('–')} of {index.pages.length}
                </span>
                <button
                  type="button"
                  disabled={
                    !currentPage ||
                    visibleSheets[visibleSheets.length - 1]!.pageNumber >= index.pages.length
                  }
                  onClick={() => turnPage(1)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border ${tone.border} ${tone.sheetBg} px-4 py-2 text-xs font-medium ${tone.text} hover:bg-slate-100/70 dark:hover:bg-slate-800/70 disabled:opacity-40`}
                >
                  Next Page
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            /* CONTINUOUS BOOK-SCROLL LAYOUT */
            <article
              className={`max-w-[74ch] mx-auto rounded-xl border ${tone.border} ${tone.sheetBg} px-6 sm:px-12 py-8 sm:py-12 shadow-xs`}
              style={{
                fontFamily: fontSpec.family,
                fontSize: `${prefs.fontSizePx}px`,
                lineHeight: prefs.lineSpacing,
                letterSpacing: fontSpec.tracking,
              }}
            >
              <div className={`pb-6 mb-6 border-b ${tone.border}`}>
                <div className={`text-xs font-mono ${tone.muted}`}>
                  {doc.category} · {doc.version} · {index.totalWords.toLocaleString()} words ·{' '}
                  {index.pages.length} pages
                </div>
                <h1
                  className={`mt-2 text-2xl sm:text-3xl font-semibold tracking-tight ${tone.text}`}
                  style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif' }}
                >
                  {doc.title}
                </h1>
                <p
                  className={`mt-2 text-xs ${tone.muted}`}
                  style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif' }}
                >
                  Click any sentence to jump there. Press Space to read aloud, F to flag, M to jot a note or sketch.
                </p>
              </div>

              {index.blocks.map(renderBlock)}
            </article>
          )}
        </div>

        {/* ================================================================== */}
        {/* SIDE INSPECTOR DRAWER (Contents / Flags / Notes / AI Tutor / Aa)   */}
        {/* ================================================================== */}
        {panel && !focusMode && (
          <aside
            id="reader-tools-panel"
            className={`w-full sm:w-96 shrink-0 border-l ${tone.border} ${tone.sheetBg} flex flex-col overflow-hidden`}
          >
            <div className={`px-4 py-3 border-b ${tone.border} flex items-center justify-between`}>
              <span className={`text-xs font-semibold ${tone.text}`}>
                {panel === 'toc'
                  ? `Table of Contents (${doc.sections.length})`
                  : panel === 'flags'
                    ? `Proofreading Flags (${flags.length})`
                    : panel === 'notes'
                      ? `Reading Notes & Sketches (${notes.length})`
                      : panel === 'ai'
                        ? 'AI Passage Tutor'
                        : 'Reading Appearance & Voice'}
              </span>
              <button
                type="button"
                onClick={() => setPanel(null)}
                className={`p-1 rounded ${tone.muted} hover:${tone.text}`}
                aria-label="Close side panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* PANEL 1: TABLE OF CONTENTS */}
              {panel === 'toc' && (
                <>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={tocFilter}
                      onChange={(e) => setTocFilter(e.target.value)}
                      placeholder="Filter sections or pages..."
                      className={`w-full rounded-lg border ${tone.border} ${tone.canvasBg} ${tone.text} pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-blue-600`}
                    />
                  </div>
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
                    {filteredTocSections.map(({ sec, idx }) => {
                      const active = currentSentence?.sectionIndex === idx;
                      const secFlags = flags.filter(
                        (f) => f.sectionIndex === idx && f.status !== 'dismissed'
                      ).length;
                      const secNotes = notes.filter((n) => n.sectionIndex === idx).length;
                      const firstId = index.sectionFirstSentenceId.get(idx);
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => {
                            if (firstId) jumpToSentence(firstId, false);
                          }}
                          className={`w-full text-left py-2.5 px-2.5 rounded-lg transition-colors ${
                            active
                              ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                              : `${tone.text} hover:bg-slate-100/70 dark:hover:bg-slate-800/50`
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono opacity-70">
                            <span>{sec.refLabel}</span>
                            {(secFlags > 0 || secNotes > 0) && (
                              <span className="tabular-nums">
                                {secFlags > 0 ? `${secFlags} flag` : ''}
                                {secFlags > 0 && secNotes > 0 ? ' · ' : ''}
                                {secNotes > 0 ? `${secNotes} note` : ''}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-medium mt-0.5 line-clamp-2">{sec.title}</div>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {/* PANEL 2: PROOFREADING FLAGS */}
              {panel === 'flags' && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleFlagCurrent(true)}
                      disabled={!currentSentence}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-40"
                    >
                      <FlagIcon className="w-3.5 h-3.5" />
                      Flag Here
                    </button>
                    <button
                      type="button"
                      disabled={flags.length === 0}
                      onClick={() => {
                        const exp = buildCorrectionsMarkdown(
                          doc,
                          flags,
                          index,
                          includeDismissedFlags
                        );
                        triggerTextDownload(exp.filename, exp.markdown);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border ${tone.border} px-2.5 py-1.5 text-xs font-medium ${tone.text} hover:bg-slate-100/70 dark:hover:bg-slate-800/70 disabled:opacity-40`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export corrections.md
                    </button>
                  </div>

                  <label className={`flex items-center gap-2 text-xs ${tone.muted}`}>
                    <input
                      type="checkbox"
                      checked={includeDismissedFlags}
                      onChange={(e) => setIncludeDismissedFlags(e.target.checked)}
                    />
                    Show dismissed flags
                  </label>

                  {shownFlags.length === 0 ? (
                    <p className={`text-xs leading-relaxed ${tone.muted}`}>
                      Press <kbd className="font-mono font-semibold">F</kbd> while listening to flag
                      a typo, OCR error, or unclear sentence, or{' '}
                      <kbd className="font-mono font-semibold">N</kbd> to flag with a note.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {shownFlags.map((flag) => {
                        const page = index.pageBySentenceId.get(flag.sentenceId)?.label;
                        const isHere = flag.sentenceId === currentSentenceId;
                        return (
                          <div
                            key={flag.id}
                            className={`rounded-lg border ${
                              isHere ? 'border-blue-500' : tone.border
                            } p-3 space-y-2.5`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className={`font-mono truncate ${tone.muted}`}>
                                {flag.refLabel}
                                {page ? ` · p.${page}` : ''} · ¶{flag.paragraphInSection}
                              </span>
                              <button
                                type="button"
                                onClick={() => jumpToSentence(flag.sentenceId, false)}
                                className="text-blue-600 dark:text-blue-400 hover:underline font-medium shrink-0"
                              >
                                Go to
                              </button>
                            </div>
                            <p
                              className={`text-xs italic leading-relaxed rounded p-2 ${tone.canvasBg} ${tone.text}`}
                            >
                              “{flag.quote}”
                            </p>
                            <div className="space-y-2">
                              <input
                                type="text"
                                value={flag.note}
                                onChange={(e) =>
                                  handleUpdateFlag({ ...flag, note: e.target.value })
                                }
                                placeholder="What looks wrong or unclear..."
                                className={`w-full rounded border ${tone.border} ${tone.canvasBg} ${tone.text} px-2.5 py-1.5 text-xs`}
                              />
                              <input
                                type="text"
                                value={flag.fixedText}
                                onChange={(e) =>
                                  handleUpdateFlag({ ...flag, fixedText: e.target.value })
                                }
                                placeholder="Suggested corrected wording (optional)..."
                                className={`w-full rounded border ${tone.border} ${tone.canvasBg} ${tone.text} px-2.5 py-1.5 text-xs`}
                              />
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <select
                                value={flag.status}
                                onChange={(e) =>
                                  handleUpdateFlag({
                                    ...flag,
                                    status: e.target.value as ReaderFlagStatus,
                                  })
                                }
                                className={`rounded border ${tone.border} ${tone.sheetBg} ${tone.text} px-2 py-1 text-[11px]`}
                              >
                                <option value="open">Open</option>
                                <option value="fixed">Fixed</option>
                                <option value="dismissed">Dismissed</option>
                              </select>
                              {confirmDeleteId === flag.id ? (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteFlag(flag.id)}
                                  className="text-[11px] font-semibold text-red-600 dark:text-red-400"
                                >
                                  Confirm Delete
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(flag.id)}
                                  className={`p-1 ${tone.muted} hover:text-red-600`}
                                  aria-label="Delete flag"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* PANEL 3: READING NOTES & SKETCHES */}
              {panel === 'notes' && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={openNewNoteEditor}
                      disabled={!currentSentence}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                    >
                      <PenLine className="w-3.5 h-3.5" />
                      Note / Sketch Here
                    </button>
                    <button
                      type="button"
                      disabled={notes.length === 0}
                      onClick={() => {
                        const exp = buildNotesMarkdown(doc, notes, index);
                        triggerTextDownload(exp.filename, exp.markdown);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border ${tone.border} px-2.5 py-1.5 text-xs font-medium ${tone.text} hover:bg-slate-100/70 dark:hover:bg-slate-800/70 disabled:opacity-40`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export notes.md
                    </button>
                  </div>

                  {sortedNotes.length === 0 ? (
                    <p className={`text-xs leading-relaxed ${tone.muted}`}>
                      Press <kbd className="font-mono font-semibold">M</kbd> to attach a study note
                      or handwritten diagram sketch to the sentence you are reading. All notes stay
                      local in your browser library.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {sortedNotes.map((note) => {
                        const page = index.pageBySentenceId.get(note.sentenceId)?.label;
                        const isHere = note.sentenceId === currentSentenceId;
                        return (
                          <div
                            key={note.id}
                            className={`rounded-lg border ${
                              isHere ? 'border-blue-500' : tone.border
                            } p-3 space-y-2`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className={`font-mono truncate ${tone.muted}`}>
                                {note.refLabel}
                                {page ? ` · p.${page}` : ''}
                                {note.source === 'ai' ? ' · AI Tutor' : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => jumpToSentence(note.sentenceId, false)}
                                className="text-blue-600 dark:text-blue-400 hover:underline font-medium shrink-0"
                              >
                                Go to
                              </button>
                            </div>
                            <p
                              className={`text-[11px] italic leading-relaxed rounded p-2 ${tone.canvasBg} ${tone.muted}`}
                            >
                              “{note.quote}”
                            </p>
                            {note.text && (
                              <p className={`text-xs leading-relaxed whitespace-pre-wrap ${tone.text}`}>
                                {note.text}
                              </p>
                            )}
                            {note.sketch && (
                              <img
                                src={note.sketch}
                                alt="Handwritten reading note sketch"
                                className="w-full rounded border border-slate-300 bg-[#FAF8F2]"
                              />
                            )}
                            <div className="flex items-center justify-end gap-3 pt-1 text-[11px]">
                              <button
                                type="button"
                                onClick={() => openEditNote(note)}
                                className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                              >
                                Edit
                              </button>
                              {confirmDeleteId === note.id ? (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteNote(note.id)}
                                  className="font-semibold text-red-600 dark:text-red-400"
                                >
                                  Confirm Delete
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(note.id)}
                                  className="text-slate-500 hover:text-red-600"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* PANEL 4: AI PASSAGE TUTOR */}
              {panel === 'ai' && (
                <div className="space-y-4">
                  <p className={`text-xs leading-relaxed ${tone.muted}`}>
                    Get clear explanations grounded directly in the exact page or passage you are
                    reading, framed through the{' '}
                    <span className={`font-medium ${tone.text}`}>
                      {LENS_META[doc.lens].label}
                    </span>{' '}
                    lens.
                  </p>

                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      disabled={aiLoading || !currentSentence || !isOnline}
                      onClick={() =>
                        currentSentence &&
                        void runAiPassageQuery(
                          `Explain sentence (${currentSentence.refLabel})`,
                          `Explain this sentence and its surrounding paragraph in clear, concrete terms with a practical example:\n\n"${currentSentence.text}"`,
                          'sentence'
                        )
                      }
                      className={`w-full text-left rounded-lg border ${tone.border} px-3 py-2 text-xs font-medium ${tone.text} hover:border-blue-500 disabled:opacity-50`}
                    >
                      Explain current sentence &amp; context
                    </button>
                    <button
                      type="button"
                      disabled={aiLoading || !currentPage || !isOnline}
                      onClick={() =>
                        currentPage &&
                        void runAiPassageQuery(
                          `Page ${currentPage.label} synthesis`,
                          `Summarize the core mechanics, prerequisites, and key takeaways from Page ${currentPage.label} in concise bullet points.`,
                          'page'
                        )
                      }
                      className={`w-full text-left rounded-lg border ${tone.border} px-3 py-2 text-xs font-medium ${tone.text} hover:border-blue-500 disabled:opacity-50`}
                    >
                      Summarize this page (Page {currentPage?.label ?? 1})
                    </button>
                    <button
                      type="button"
                      disabled={aiLoading || !currentSentence || !isOnline}
                      onClick={() =>
                        currentSentence &&
                        void runAiPassageQuery(
                          `Chapter brief (${currentSentence.sectionTitle})`,
                          `Give a structured synthesis of "${currentSentence.sectionTitle}", highlighting subtle traps, definitions, and how it connects to the rest of ${doc.title}.`,
                          'chapter'
                        )
                      }
                      className={`w-full text-left rounded-lg border ${tone.border} px-3 py-2 text-xs font-medium ${tone.text} hover:border-blue-500 disabled:opacity-50`}
                    >
                      Summarize current chapter
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!aiQuestion.trim()) return;
                      void runAiPassageQuery(aiQuestion.trim(), aiQuestion.trim(), 'page');
                      setAiQuestion('');
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={aiQuestion}
                      onChange={(e) => setAiQuestion(e.target.value)}
                      placeholder="Ask about this passage..."
                      disabled={!isOnline || aiLoading}
                      className={`flex-1 rounded-lg border ${tone.border} ${tone.canvasBg} ${tone.text} px-3 py-2 text-xs focus:outline-none focus:border-blue-600`}
                    />
                    <button
                      type="submit"
                      disabled={!isOnline || aiLoading || !aiQuestion.trim()}
                      className="rounded-lg bg-blue-600 px-3 py-2 text-white hover:bg-blue-700 disabled:opacity-50"
                      aria-label="Ask AI Tutor"
                    >
                      {aiLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </form>

                  {aiError && (
                    <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
                      {aiError}
                    </div>
                  )}

                  {aiReply && (
                    <div className={`rounded-lg border ${tone.border} p-3.5 space-y-3`}>
                      <div className={`text-xs font-semibold ${tone.text}`}>
                        {aiReply.promptLabel}
                      </div>
                      <div
                        className={`text-xs leading-relaxed whitespace-pre-wrap ${tone.text}`}
                      >
                        {aiReply.answer}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={saveAiReplyAsNote}
                          className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
                        >
                          <Bookmark className="w-3 h-3" />
                          Save as Note
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setQuickFront(aiReply.promptLabel);
                            setQuickBack(aiReply.answer.slice(0, 420));
                            setQuickCardOpen(true);
                          }}
                          className={`inline-flex items-center gap-1 rounded-md border ${tone.border} px-2.5 py-1 text-[11px] font-medium ${tone.text}`}
                        >
                          <Plus className="w-3 h-3" />
                          Turn into Flashcard
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* PANEL 5: APPEARANCE, SPEECH & PRONUNCIATION */}
              {panel === 'appearance' && (
                <div className="space-y-5 text-xs">
                  {/* Reading Surface Tone */}
                  <div className="space-y-2">
                    <div className={`font-semibold ${tone.text}`}>Reading Surface</div>
                    <div className="grid grid-cols-4 gap-2">
                      {(['system', 'paper', 'sepia', 'night'] as const).map((tKey) => {
                        const t = TONE_STYLES[tKey];
                        const active = prefs.tone === tKey;
                        return (
                          <button
                            key={tKey}
                            type="button"
                            onClick={() => updatePrefs({ tone: tKey })}
                            className={`rounded-lg border p-2 text-center transition-colors ${
                              t.swatchBg
                            } ${t.swatchText} ${
                              active ? 'border-blue-600 ring-1 ring-blue-600' : tone.border
                            }`}
                          >
                            <div className="text-sm font-serif font-semibold">Aa</div>
                            <div className="text-[10px] mt-0.5">{t.label}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Reading Layout */}
                  <div className="space-y-1.5">
                    <label className={`block font-semibold ${tone.text}`}>Reading Layout</label>
                    <select
                      value={prefs.layout}
                      onChange={(e) =>
                        updatePrefs({ layout: e.target.value as ReaderLayoutChoice })
                      }
                      className={`w-full rounded-lg border ${tone.border} ${tone.canvasBg} ${tone.text} px-3 py-2 text-xs`}
                    >
                      <option value="scroll">Continuous Scroll</option>
                      <option value="single">One Page at a Time</option>
                      <option value="spread">Two-Page Book Spread</option>
                    </select>
                  </div>

                  {/* Font Family */}
                  <div className="space-y-1.5">
                    <label className={`block font-semibold ${tone.text}`}>Typeface</label>
                    <select
                      value={prefs.font}
                      onChange={(e) => updatePrefs({ font: e.target.value as ReaderFontChoice })}
                      className={`w-full rounded-lg border ${tone.border} ${tone.canvasBg} ${tone.text} px-3 py-2 text-xs`}
                    >
                      {(Object.keys(FONT_STACKS) as ReaderFontChoice[]).map((f) => (
                        <option key={f} value={f}>
                          {FONT_STACKS[f].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Font Size & Line Spacing */}
                  <div className="space-y-3">
                    <label className="block space-y-1">
                      <div className="flex justify-between">
                        <span className={`font-semibold ${tone.text}`}>Text Size</span>
                        <span className={`font-mono tabular-nums ${tone.muted}`}>
                          {prefs.fontSizePx}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={14}
                        max={28}
                        step={1}
                        value={prefs.fontSizePx}
                        onChange={(e) => updatePrefs({ fontSizePx: Number(e.target.value) })}
                        className="w-full accent-blue-600"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between">
                        <span className={`font-semibold ${tone.text}`}>Line Spacing</span>
                        <span className={`font-mono tabular-nums ${tone.muted}`}>
                          {prefs.lineSpacing.toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1.3}
                        max={2.2}
                        step={0.05}
                        value={prefs.lineSpacing}
                        onChange={(e) => updatePrefs({ lineSpacing: Number(e.target.value) })}
                        className="w-full accent-blue-600"
                      />
                    </label>
                    <p
                      className={`rounded-lg border ${tone.border} ${tone.canvasBg} p-2.5 ${tone.text}`}
                      style={{
                        fontFamily: fontSpec.family,
                        fontSize: `${Math.min(20, prefs.fontSizePx)}px`,
                        lineHeight: prefs.lineSpacing,
                      }}
                    >
                      Sphinx of black quartz, judge my vow. Is that 1, l or I? 0 or O?
                    </p>
                  </div>

                  {/* Speech Cadence & Proofreading Toggles */}
                  <div className={`pt-4 border-t ${tone.border} space-y-2.5`}>
                    <div className={`font-semibold ${tone.text}`}>Narration &amp; Cadence</div>
                    {prefs.engine === 'studio' && (
                      <label className="block space-y-1">
                        <span className={tone.muted}>Studio Narration Style</span>
                        <select
                          value={prefs.studioStyle}
                          onChange={(e) =>
                            updatePrefs({
                              studioStyle: e.target.value as ReaderPreferences['studioStyle'],
                            })
                          }
                          className={`w-full rounded-lg border ${tone.border} ${tone.canvasBg} ${tone.text} px-2.5 py-1.5 text-xs`}
                        >
                          {STUDIO_STYLES.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className={`flex items-center justify-between gap-2 ${tone.text}`}>
                      <span>Skip code &amp; command blocks</span>
                      <input
                        type="checkbox"
                        checked={prefs.skipCodeBlocks}
                        onChange={(e) => updatePrefs({ skipCodeBlocks: e.target.checked })}
                      />
                    </label>
                    <label className={`flex items-center justify-between gap-2 ${tone.text}`}>
                      <span>Announce section headings</span>
                      <input
                        type="checkbox"
                        checked={prefs.announceHeadings}
                        onChange={(e) => updatePrefs({ announceHeadings: e.target.checked })}
                      />
                    </label>
                    <label className={`flex items-center justify-between gap-2 ${tone.text}`}>
                      <span>Pause playback when flagging</span>
                      <input
                        type="checkbox"
                        checked={prefs.pauseOnFlag}
                        onChange={(e) => updatePrefs({ pauseOnFlag: e.target.checked })}
                      />
                    </label>
                    <label className={`flex items-center justify-between gap-2 ${tone.text}`}>
                      <span>English context pronunciation hints</span>
                      <input
                        type="checkbox"
                        checked={prefs.pronunciationEnabled}
                        onChange={(e) => updatePrefs({ pronunciationEnabled: e.target.checked })}
                      />
                    </label>
                    <label className={`flex items-center justify-between gap-2 ${tone.text}`}>
                      <span>Cybersecurity &amp; tech acronym hints</span>
                      <input
                        type="checkbox"
                        checked={prefs.techAcronymsEnabled}
                        onChange={(e) => updatePrefs({ techAcronymsEnabled: e.target.checked })}
                      />
                    </label>
                  </div>

                  {/* Custom Pronunciation Dictionary */}
                  <div className={`pt-4 border-t ${tone.border} space-y-2`}>
                    <div className={`font-semibold ${tone.text}`}>
                      Custom Pronunciation Dictionary
                    </div>
                    <p className={`text-[11px] ${tone.muted}`}>
                      One per line: <code className="font-mono">word = spoken spelling</code>{' '}
                      (e.g., <code className="font-mono">OSCAL = oss-cal</code>).
                    </p>
                    <textarea
                      rows={4}
                      value={prefs.pronunciationList}
                      onChange={(e) => updatePrefs({ pronunciationList: e.target.value })}
                      placeholder={'# Example entries\nNIST = nist\nMITRE = miter\nkubectl = kube-control'}
                      className={`w-full rounded-lg border ${tone.border} ${tone.canvasBg} ${tone.text} p-2.5 font-mono text-[11px] focus:outline-none focus:border-blue-600`}
                    />
                    {pronunciationCheck.error && (
                      <p className="text-[11px] text-red-600 dark:text-red-400">
                        {pronunciationCheck.error}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* ==================================================================== */}
      {/* 5. BOTTOM PLAYBACK, VOICE & PROOFREADING DOCK                        */}
      {/* ==================================================================== */}
      {!focusMode && (
        <footer
          aria-label="Read aloud controls"
          className={`shrink-0 border-t ${tone.border} ${tone.sheetBg} px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3`}
        >
          {/* Left: Speed Stepper + Voice Engine Selector */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Speed Control */}
            <div
              className={`inline-flex items-center rounded-lg border ${tone.border} ${tone.canvasBg}`}
              aria-label="Reading speed"
            >
              <button
                type="button"
                disabled={prefs.rate <= 0.7}
                onClick={() =>
                  updatePrefs({ rate: Math.max(0.7, Number((prefs.rate - 0.1).toFixed(1))) })
                }
                className={`px-2.5 py-1 text-xs font-semibold ${tone.text} disabled:opacity-40`}
                title="Slower ([)"
                aria-label="Slower"
              >
                −
              </button>
              <span className={`px-1.5 text-xs font-mono tabular-nums font-medium ${tone.text}`}>
                {prefs.rate.toFixed(1)}×
              </span>
              <button
                type="button"
                disabled={prefs.rate >= 2.5}
                onClick={() =>
                  updatePrefs({ rate: Math.min(2.5, Number((prefs.rate + 0.1).toFixed(1))) })
                }
                className={`px-2.5 py-1 text-xs font-semibold ${tone.text} disabled:opacity-40`}
                title="Faster (])"
                aria-label="Faster"
              >
                +
              </button>
            </div>

            {/* Unified Voice Picker (Studio Neural + Browser Voices) */}
            <div className="inline-flex items-center gap-1.5">
              <Volume2 className={`w-3.5 h-3.5 shrink-0 ${tone.muted}`} />
              <select
                aria-label="Select narrator voice"
                value={
                  prefs.engine === 'studio'
                    ? `studio:${prefs.studioVoice}`
                    : `browser:${prefs.browserVoiceId}`
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.startsWith('studio:')) {
                    updatePrefs({
                      engine: 'studio',
                      studioVoice: val.slice(7) as ReaderPreferences['studioVoice'],
                    });
                  } else if (val.startsWith('browser:')) {
                    updatePrefs({
                      engine: 'browser',
                      browserVoiceId: val.slice(8),
                    });
                  }
                }}
                className={`max-w-[230px] sm:max-w-[280px] rounded-lg border ${tone.border} ${tone.canvasBg} ${tone.text} px-2.5 py-1.5 text-xs focus:outline-none focus:border-blue-600`}
              >
                <optgroup label="Kokoro Natural Voices (On-device · Offline · No key)">
                  {STUDIO_VOICES.filter((v) => v.provider === 'kokoro').map((v) => (
                    <option key={v.id} value={`studio:${v.id}`}>
                      {v.name} — {v.tone}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={isOnline ? 'Gemini Studio Voices (Gemini key)' : 'Gemini Studio Voices (Requires Online)'}>
                  {STUDIO_VOICES.filter((v) => v.provider === 'gemini').map((v) => (
                    <option key={v.id} value={`studio:${v.id}`} disabled={!isOnline}>
                      {v.name} — {v.tone}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={isOnline ? 'ChatGPT Voices (ChatGPT key)' : 'ChatGPT Voices (Requires Online)'}>
                  {STUDIO_VOICES.filter((v) => v.provider === 'openai').map((v) => (
                    <option key={v.id} value={`studio:${v.id}`} disabled={!isOnline}>
                      {v.name} — {v.tone}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Browser Voices (Instant & Offline)">
                  {browserVoices.length === 0 ? (
                    <option value="browser:">Default Browser Voice</option>
                  ) : (
                    browserVoices.slice(0, 35).map((v) => (
                      <option key={v.id} value={`browser:${v.id}`}>
                        {v.natural ? '★ ' : ''}
                        {v.name} ({v.lang})
                      </option>
                    ))
                  )}
                </optgroup>
              </select>
            </div>

            {/* Subtle Voice Status */}
            <span className={`hidden lg:inline text-[11px] ${tone.muted}`}>
              {status === 'buffering'
                ? 'Preparing natural speech…'
                : status === 'playing'
                  ? prefs.engine === 'studio' && (isOnline || prefs.studioVoice.startsWith('kokoro:'))
                    ? `Speaking · ${STUDIO_VOICES.find((v) => v.id === prefs.studioVoice)?.name ?? prefs.studioVoice}`
                    : 'Speaking · Browser Voice'
                  : 'Space to listen'}
            </span>
          </div>

          {/* Right: Quick Note & Proofreading Flag Buttons (ReadAloud signature UX) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openNewNoteEditor}
              disabled={!currentSentence}
              className={`inline-flex items-center gap-1.5 rounded-lg border ${tone.border} px-2.5 py-1.5 text-xs font-medium ${tone.text} hover:bg-slate-100/70 dark:hover:bg-slate-800/70 disabled:opacity-40 whitespace-nowrap`}
              title="Add a typed or sketched note on this sentence (M)"
            >
              <PenLine className="w-3.5 h-3.5" />
              Note
            </button>
            <button
              type="button"
              onClick={() => handleFlagCurrent(true)}
              disabled={!currentSentence}
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-lg border ${tone.border} px-2.5 py-1.5 text-xs font-medium ${tone.text} hover:bg-slate-100/70 dark:hover:bg-slate-800/70 disabled:opacity-40 whitespace-nowrap`}
              title="Flag this sentence with a note about the mistake (N)"
            >
              Flag + note
            </button>
            <button
              type="button"
              onClick={() => handleFlagCurrent(false)}
              disabled={!currentSentence}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-40 whitespace-nowrap"
              title="Quick-flag this sentence while listening (F)"
            >
              <FlagIcon className="w-3.5 h-3.5" />
              Flag
            </button>
          </div>
        </footer>
      )}

      {/* ==================================================================== */}
      {/* MODALS: NOTE + INKPAD, FLAG + NOTE SHEET, QUICK FLASHCARD            */}
      {/* ==================================================================== */}
      {noteEditorOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveNote}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] shadow-xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {editingNote ? 'Edit Reading Note' : 'New Reading Note & Sketch'}
              </h3>
              <button
                type="button"
                onClick={() => setNoteEditorOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <blockquote className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3 text-xs italic text-slate-600 dark:text-slate-300">
              “{editingNote?.quote ?? currentSentence?.text ?? ''}”
            </blockquote>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Study Note
              </label>
              <textarea
                rows={4}
                autoFocus
                value={noteTextDraft}
                onChange={(e) => setNoteTextDraft(e.target.value)}
                placeholder="Write a reflection, connection, or clarification..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowSketchPad((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <PenLine className="w-3.5 h-3.5" />
                {showSketchPad ? 'Hide Handwritten InkPad' : 'Attach Handwritten Sketch / Diagram'}
              </button>
              {showSketchPad && (
                <ReaderInkPad value={noteSketchDraft} onChange={setNoteSketchDraft} />
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setNoteEditorOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!noteTextDraft.trim() && !noteSketchDraft}
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Save Note
              </button>
            </div>
          </form>
        </div>
      )}

      {flagNoteTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleUpdateFlag({ ...flagNoteTarget, note: flagNoteDraft.trim() });
              setFlagNoteTarget(null);
              showToast('Flag note saved.');
            }}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Flag Sentence with Note
              </h3>
              <button
                type="button"
                onClick={() => setFlagNoteTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <blockquote className="rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 p-3 text-xs italic text-slate-700 dark:text-slate-200">
              “{flagNoteTarget.quote}”
            </blockquote>
            <textarea
              rows={3}
              autoFocus
              value={flagNoteDraft}
              onChange={(e) => setFlagNoteDraft(e.target.value)}
              placeholder="Note what is wrong, garbled, or needs follow-up..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFlagNoteTarget(null)}
                className="rounded-lg px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300"
              >
                Close
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Save Flag Note
              </button>
            </div>
          </form>
        </div>
      )}

      {quickCardOpen && currentSentence && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateQuickCard}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Pin Sentence to Recall Flashcard
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQuickCardOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono">{currentSentence.refLabel}</span>
              <select
                value={quickLevel}
                onChange={(e) => setQuickLevel(e.target.value as Flashcard['level'])}
                className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-slate-800 dark:text-slate-200"
              >
                <option value="isolated">Isolated Recall</option>
                <option value="integrated">Integrated Comparison</option>
                <option value="scenario">Applied Scenario</option>
              </select>
            </div>

            <input
              type="text"
              required
              value={quickFront}
              onChange={(e) => setQuickFront(e.target.value)}
              placeholder="Recall prompt..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
            <textarea
              rows={4}
              required
              value={quickBack}
              onChange={(e) => setQuickBack(e.target.value)}
              placeholder="Answer / source explanation..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickCardOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Save Flashcard
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quiet Toast Feedback */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 left-1/2 -translate-x-1/2 z-[65] rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-medium shadow-lg"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
};
