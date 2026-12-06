import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Plus,
  RotateCcw,
  Shuffle,
} from 'lucide-react';
import type { Flashcard, RetrievalLevel, StudyDocument } from '../types';
import {
  buildInterleavedQueue,
  calculateSM2,
  estimateRetentionPercent,
  getSM2Previews,
} from '../lib/sm2';
import type { ReviewRating } from '../lib/sm2';

interface RecallViewProps {
  documents: StudyDocument[];
  flashcards: Flashcard[];
  initialDocumentId?: string | 'all';
  onUpdateCard: (card: Flashcard) => void;
  onAddCard: (card: Flashcard) => void;
  onJumpToSource: (documentId: string, sectionRef?: string) => void;
}

const LEVEL_LABELS: Record<RetrievalLevel, string> = {
  isolated: 'Isolated Recall',
  integrated: 'Integrated Link',
  scenario: 'Applied Scenario',
};

type RetrievalProtocol = 'day1' | 'day3' | 'day14' | 'day30';

const PROTOCOL_MODES: Array<{
  id: RetrievalProtocol;
  shortLabel: string;
  label: string;
  placeholder: string;
  hint: string;
}> = [
  {
    id: 'day1',
    shortLabel: 'Day 1 · Schema Dump',
    label: 'Day 1: Blank-Page Schema Dump',
    hint: 'Dump the core structure, dependencies, and control flow from memory without peeking.',
    placeholder:
      'Write the mechanism, control hierarchy, and dependencies from a blank page before revealing...',
  },
  {
    id: 'day3',
    shortLabel: 'Day 3–4 · Switch the Hat',
    label: 'Day 3–4: Switch-the-Hat Interleaving (CISA ↔ CISSP ↔ CySA+ ↔ BTL2)',
    hint: 'Translate this card across another layer of your stack (e.g., governance ↔ architecture ↔ telemetry/DFIR).',
    placeholder:
      'If this is governance/risk, name the BTL2/CySA+ telemetry proof. If technical/DFIR, state the CISSP design impact & CISA audit evidence...',
  },
  {
    id: 'day14',
    shortLabel: 'Day 14 · Feynman Draft',
    label: 'Day 14: Feynman 2-Minute Micro-Draft',
    hint: 'Turn recall into training-platform IP: explain it cleanly in 2 minutes using a vivid mental model.',
    placeholder:
      'Draft a crisp 2-minute explanation or analogy a student would grasp immediately—zero framework jargon...',
  },
  {
    id: 'day30',
    shortLabel: 'Day 30 · Cross-Book',
    label: 'Day 30: Cross-Book Scenario Synthesis',
    hint: 'Combine this concept with another NIST standard or protocol in a realistic breach or audit scenario.',
    placeholder:
      'Apply this control/protocol in an enterprise incident or audit scenario alongside another framework in your library...',
  },
];

export const RecallView: React.FC<RecallViewProps> = ({
  documents,
  flashcards,
  initialDocumentId = 'all',
  onUpdateCard,
  onAddCard,
  onJumpToSource,
}) => {
  const [docFilter, setDocFilter] = useState<string>(initialDocumentId);
  const [levelFilter, setLevelFilter] = useState<RetrievalLevel | 'all'>('all');
  const [interleave, setInterleave] = useState(true);
  const [dueOnly, setDueOnly] = useState(true);
  const [flipped, setFlipped] = useState(false);
  const [scratchpad, setScratchpad] = useState('');
  const [protocol, setProtocol] = useState<RetrievalProtocol>('day1');
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [showAddForm, setShowAddForm] = useState(false);

  const activeProtocol =
    PROTOCOL_MODES.find((m) => m.id === protocol) ?? PROTOCOL_MODES[0];

  // New card form state
  const [newDocId, setNewDocId] = useState(documents[0]?.id ?? '');
  const [newLevel, setNewLevel] = useState<RetrievalLevel>('integrated');
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [newSchemaLink, setNewSchemaLink] = useState('');
  const [newSourceRef, setNewSourceRef] = useState('');

  useEffect(() => {
    setDocFilter(initialDocumentId);
  }, [initialDocumentId]);

  const docMap = useMemo(() => {
    const m = new Map<string, StudyDocument>();
    for (const d of documents) m.set(d.id, d);
    return m;
  }, [documents]);

  const queue = useMemo(
    () =>
      buildInterleavedQueue(flashcards, {
        documentId: docFilter,
        level: levelFilter,
        dueOnly,
        interleave,
      }),
    [flashcards, docFilter, levelFilter, dueOnly, interleave]
  );

  const currentCard = queue[0] ?? null;
  const previews = useMemo(
    () => (currentCard ? getSM2Previews(currentCard) : []),
    [currentCard]
  );

  const totalDue = useMemo(
    () => flashcards.filter((c) => c.dueAt <= Date.now()).length,
    [flashcards]
  );
  const integratedRatio = useMemo(() => {
    if (!flashcards.length) return 0;
    const integrated = flashcards.filter((c) => c.level !== 'isolated').length;
    return Math.round((integrated / flashcards.length) * 100);
  }, [flashcards]);

  const handleRate = (rating: ReviewRating) => {
    if (!currentCard) return;
    const now = Date.now();
    const sm2 = calculateSM2(currentCard, rating, now);
    onUpdateCard({
      ...currentCard,
      easeFactor: sm2.easeFactor,
      intervalDays: sm2.intervalDays,
      repetitions: sm2.repetitions,
      lapses: sm2.lapses,
      dueAt: sm2.dueAt,
      lastReviewedAt: now,
    });
    setFlipped(false);
    setScratchpad('');
    setSessionReviewed((n) => n + 1);
  };

  // Keyboard shortcuts: Space to flip, 1-4 to rate when flipped
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!currentCard) return;

      if (e.code === 'Space' && !flipped) {
        e.preventDefault();
        setFlipped(true);
      } else if (flipped && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        handleRate(Number(e.key) as ReviewRating);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentCard, flipped]);

  const handleCreateCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFront.trim() || !newBack.trim()) return;
    const now = Date.now();
    onAddCard({
      id: `fc-custom-${now}`,
      documentId: newDocId || documents[0]?.id || '',
      sourceRef: newSourceRef.trim() || 'Custom Note',
      lens: docMap.get(newDocId)?.lens ?? 'general',
      level: newLevel,
      front: newFront.trim(),
      back: newBack.trim(),
      schemaLink: newSchemaLink.trim() || 'Connect to adjacent framework controls during review.',
      sourceExcerpt: newBack.trim(),
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      lapses: 0,
      dueAt: now,
      createdAt: now,
    });
    setNewFront('');
    setNewBack('');
    setNewSchemaLink('');
    setNewSourceRef('');
    setShowAddForm(false);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Active Recall & Spaced Repetition
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span>{totalDue} due now</span>
            <span aria-hidden="true">·</span>
            <span>{flashcards.length} total cards</span>
            <span aria-hidden="true">·</span>
            <span>{integratedRatio}% integrated / scenario</span>
            <span aria-hidden="true">·</span>
            <span>{sessionReviewed} reviewed this session</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          New Card
        </button>
      </div>

      {/* Filter & Interleaving Toolbar */}
      <div className="flex flex-wrap items-center gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <select
          value={docFilter}
          onChange={(e) => {
            setDocFilter(e.target.value);
            setFlipped(false);
          }}
          aria-label="Filter deck by document"
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200"
        >
          <option value="all">All Documents (Cross-Framework)</option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.shortCode} ({flashcards.filter((c) => c.documentId === d.id).length})
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
          {(['all', 'isolated', 'integrated', 'scenario'] as const).map((lv) => (
            <button
              key={lv}
              type="button"
              onClick={() => {
                setLevelFilter(lv);
                setFlipped(false);
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                levelFilter === lv
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {lv === 'all' ? 'All Levels' : lv}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setInterleave((v) => !v)}
          className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            interleave
              ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] text-slate-600 dark:text-slate-400'
          }`}
        >
          <Shuffle className="w-3.5 h-3.5" />
          Interleaved: {interleave ? 'On' : 'Off'}
        </button>

        <button
          type="button"
          onClick={() => setDueOnly((v) => !v)}
          className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            dueOnly
              ? 'border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] text-slate-600 dark:text-slate-300'
          }`}
        >
          {dueOnly ? 'Due Queue' : 'Practice All'}
        </button>
      </div>

      {/* Add Custom Card Form */}
      {showAddForm && (
        <form
          onSubmit={handleCreateCard}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-3"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Create Spaced Repetition Card
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={newDocId}
              onChange={(e) => setNewDocId(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.shortCode}
                </option>
              ))}
            </select>
            <select
              value={newLevel}
              onChange={(e) => setNewLevel(e.target.value as RetrievalLevel)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="isolated">Isolated Recall</option>
              <option value="integrated">Integrated Link</option>
              <option value="scenario">Applied Scenario</option>
            </select>
            <input
              type="text"
              value={newSourceRef}
              onChange={(e) => setNewSourceRef(e.target.value)}
              placeholder="Source ref (e.g., AC-6 / Page 14)"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          <input
            type="text"
            required
            value={newFront}
            onChange={(e) => setNewFront(e.target.value)}
            placeholder="Front: Ask a comparison, mechanism, or real-world audit/incident question..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
          />
          <textarea
            rows={3}
            required
            value={newBack}
            onChange={(e) => setNewBack(e.target.value)}
            placeholder="Back: Concise, accurate explanation..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            value={newSchemaLink}
            onChange={(e) => setNewSchemaLink(e.target.value)}
            placeholder="Schema connection (optional: how this links to another protocol/control)"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Add to Queue
            </button>
          </div>
        </form>
      )}

      {/* Main Flashcard Stage */}
      {currentCard ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 sm:p-8 space-y-6">
          {/* Card Metadata Strip (Zero Pills!) */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {docMap.get(currentCard.documentId)?.shortCode ?? 'Document'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{currentCard.sourceRef}</span>
              <span aria-hidden="true">·</span>
              <span className="text-blue-700 dark:text-blue-400 font-medium">
                {LEVEL_LABELS[currentCard.level]}
              </span>
            </div>
            <div className="font-mono tabular-nums">
              {queue.length} in queue · Stability {estimateRetentionPercent(currentCard)}%
            </div>
          </div>

          {/* Prompt */}
          <div className="py-2">
            <h2 className="text-lg sm:text-xl font-semibold leading-snug text-slate-900 dark:text-slate-100">
              {currentCard.front}
            </h2>
          </div>

          {/* Active Recall Scratchpad + 4-Stage Spaced Retrieval Protocol */}
          {!flipped && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                  {PROTOCOL_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setProtocol(m.id)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        protocol === m.id
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {m.shortLabel}
                    </button>
                  ))}
                </div>
                <label className="block text-xs text-slate-500 dark:text-slate-400">
                  <strong className="font-medium text-slate-700 dark:text-slate-300">
                    {activeProtocol.label}:
                  </strong>{' '}
                  {activeProtocol.hint}
                </label>
                <textarea
                  rows={3}
                  value={scratchpad}
                  onChange={(e) => setScratchpad(e.target.value)}
                  placeholder={activeProtocol.placeholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/60 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                />
              </div>
              <button
                type="button"
                onClick={() => setFlipped(true)}
                className="w-full rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 py-3 text-sm font-semibold hover:opacity-90 transition-opacity"
              >
                Reveal Answer (Space)
              </button>
            </div>
          )}

          {/* Revealed Back + SM-2 Ratings */}
          {flipped && (
            <div className="space-y-6 pt-5 border-t border-slate-200 dark:border-slate-800">
              {scratchpad.trim() && (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 p-3.5 text-xs text-slate-600 dark:text-slate-300">
                  <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Your Recall Attempt · {activeProtocol.shortLabel}
                  </div>
                  {scratchpad}
                </div>
              )}

              <div className="space-y-3">
                <p className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
                  {currentCard.back}
                </p>
                {currentCard.schemaLink && (
                  <p className="text-xs text-blue-700 dark:text-blue-400">
                    <strong>Schema Connection:</strong> {currentCard.schemaLink}
                  </p>
                )}
                {currentCard.sourceExcerpt && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-start justify-between gap-3">
                    <p className="text-xs italic text-slate-500 dark:text-slate-400 max-w-2xl">
                      “{currentCard.sourceExcerpt}”
                    </p>
                    <button
                      type="button"
                      onClick={() => onJumpToSource(currentCard.documentId, currentCard.sourceRef)}
                      className="inline-flex items-center gap-1 text-xs font-mono text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      Verify Source
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>

              {/* SM-2 Rating Buttons */}
              <div className="space-y-2">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Rate recall effort (keys 1–4) to schedule next spaced retrieval:
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {previews.map((p) => {
                    const tone =
                      p.rating === 1
                        ? 'border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-700 dark:text-red-300'
                        : p.rating === 2
                          ? 'border-amber-200 dark:border-amber-900/60 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                          : p.rating === 3
                            ? 'border-blue-200 dark:border-blue-900/60 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-800 dark:text-blue-300'
                            : 'border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300';
                    return (
                      <button
                        key={p.rating}
                        type="button"
                        onClick={() => handleRate(p.rating)}
                        className={`rounded-lg border bg-white dark:bg-slate-900/40 px-3 py-3 text-center transition-colors ${tone}`}
                      >
                        <div className="text-sm font-semibold">{p.label}</div>
                        <div className="text-xs font-mono tabular-nums opacity-80 mt-0.5">
                          {p.intervalLabel}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-10 text-center space-y-3">
          <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            All due reviews complete
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Your long-term memory decay curves are topped up. Switch to Practice All to drill ahead, or ingest a new document.
          </p>
          {dueOnly && flashcards.length > 0 && (
            <button
              type="button"
              onClick={() => setDueOnly(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 mt-2"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Practice All Cards
            </button>
          )}
        </div>
      )}
    </div>
  );
};
