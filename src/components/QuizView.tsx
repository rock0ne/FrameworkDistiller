import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { Flashcard, MistakeRecord, QuizQuestion, StudyDocument } from '../types';
import { safeFetchJson, sampleSectionsForApi } from '../lib/api';
import { buildOfflineQuiz } from '../lib/offlineQuiz';

interface QuizViewProps {
  documents: StudyDocument[];
  quizzes: QuizQuestion[];
  mistakes: MistakeRecord[];
  initialDocumentId?: string | 'all';
  isOnline: boolean;
  onRecordMistake: (mistake: MistakeRecord) => void;
  onQuestionAnswered?: (documentId: string) => void;
  onConvertMistakeToCard: (mistakeId: string, card: Flashcard) => void;
  onAddQuizzes: (questions: QuizQuestion[]) => void;
  onJumpToSource: (documentId: string, sectionRef?: string) => void;
}

export const QuizView: React.FC<QuizViewProps> = ({
  documents,
  quizzes,
  mistakes,
  initialDocumentId = 'all',
  isOnline,
  onRecordMistake,
  onQuestionAnswered,
  onConvertMistakeToCard,
  onAddQuizzes,
  onJumpToSource,
}) => {
  const [scopeDocId, setScopeDocId] = useState<string>(initialDocumentId);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [finished, setFinished] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    setScopeDocId(initialDocumentId);
    setCurrentIndex(0);
    setSelectedOption(null);
    setScore(0);
    setAnsweredCount(0);
    setFinished(false);
  }, [initialDocumentId]);

  const docMap = useMemo(() => {
    const m = new Map<string, StudyDocument>();
    for (const d of documents) m.set(d.id, d);
    return m;
  }, [documents]);

  const activeQuestions = useMemo(() => {
    const list =
      scopeDocId === 'all'
        ? quizzes
        : quizzes.filter((q) => q.documentId === scopeDocId);
    return list;
  }, [quizzes, scopeDocId]);

  const currentQuestion = activeQuestions[currentIndex] ?? null;

  const resetSession = () => {
    setCurrentIndex(0);
    setSelectedOption(null);
    setScore(0);
    setAnsweredCount(0);
    setFinished(false);
  };

  const handleChooseOption = (idx: number) => {
    if (selectedOption !== null || !currentQuestion) return;
    setSelectedOption(idx);
    setAnsweredCount((n) => n + 1);
    onQuestionAnswered?.(currentQuestion.documentId);
    if (idx === currentQuestion.correctIndex) {
      setScore((s) => s + 1);
    } else {
      onRecordMistake({
        id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        documentId: currentQuestion.documentId,
        questionId: currentQuestion.id,
        question: currentQuestion.question,
        chosenAnswer: currentQuestion.options[idx] ?? '',
        correctAnswer: currentQuestion.options[currentQuestion.correctIndex] ?? '',
        schemaRepairNote: currentQuestion.schemaTakeaway || currentQuestion.explanation,
        convertedToCard: false,
        createdAt: Date.now(),
      });
    }
  };

  const handleNext = () => {
    if (currentIndex + 1 >= activeQuestions.length) {
      setFinished(true);
    } else {
      setCurrentIndex((i) => i + 1);
      setSelectedOption(null);
    }
  };

  // 1.0.7: questions picked from the book's own text, on this device, with no AI or network.
  // With "all" in scope, the book with the fewest questions gets them.
  const offlineTarget = (): StudyDocument | undefined => {
    if (scopeDocId !== 'all') return docMap.get(scopeDocId);
    const countFor = (id: string) => quizzes.filter((q) => q.documentId === id).length;
    return [...documents].sort((a, b) => countFor(a.id) - countFor(b.id))[0];
  };

  const handleGenerateOffline = (note?: string) => {
    const targetDoc = offlineTarget();
    if (!targetDoc) return;
    const created = buildOfflineQuiz(targetDoc, {
      count: 5,
      existing: quizzes.filter((q) => q.documentId === targetDoc.id),
    });
    if (created.length > 0) {
      onAddQuizzes(created);
      setFinished(false);
      setError(note ?? null);
      setInfo(`Added ${created.length} question${created.length === 1 ? '' : 's'} from ${targetDoc.shortCode}, picked from the book on this device.`);
    } else {
      setInfo(null);
      setError(
        `${note ? `${note} ` : ''}No new questions could be picked from ${targetDoc.shortCode}: the book has too little readable text, or every question it can make is already in your quiz.`
      );
    }
  };

  const handleGenerateMore = async () => {
    const targetDoc =
      scopeDocId !== 'all' ? docMap.get(scopeDocId) : documents[0];
    if (!targetDoc) return;
    setInfo(null);
    if (!isOnline) {
      handleGenerateOffline();
      return;
    }
    setError(null);
    setGenerating(true);
    try {
      const sampled = sampleSectionsForApi(
        targetDoc.sections.map((s) => ({
          refLabel: s.refLabel,
          title: s.title,
          content: s.content,
        })),
        18000,
        14
      );
      const json = await safeFetchJson<{
        quizQuestions?: Array<{
          level: QuizQuestion['level'];
          question: string;
          options: string[];
          correctIndex: number;
          explanation: string;
          schemaTakeaway: string;
          sourceRef: string;
        }>;
      }>('/api/generate-more', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'quizzes',
          title: targetDoc.title,
          lens: targetDoc.lens,
          sections: sampled,
          existingPrompts: quizzes
            .filter((q) => q.documentId === targetDoc.id)
            .map((q) => q.question),
        }),
      });

      const now = Date.now();
      const created: QuizQuestion[] = (json.quizQuestions || []).map(
        (
          q: {
            level: QuizQuestion['level'];
            question: string;
            options: string[];
            correctIndex: number;
            explanation: string;
            schemaTakeaway: string;
            sourceRef: string;
          },
          i: number
        ) => ({
          id: `qz-${targetDoc.id}-${now}-${i}`,
          documentId: targetDoc.id,
          sourceRef: q.sourceRef,
          level: q.level,
          question: q.question,
          options: q.options.slice(0, 4),
          correctIndex: Math.max(0, Math.min(q.correctIndex, q.options.length - 1)),
          explanation: q.explanation,
          schemaTakeaway: q.schemaTakeaway,
        })
      );
      if (created.length > 0) {
        onAddQuizzes(created);
        setFinished(false);
      }
    } catch (err) {
      // No key, no AI, or the AI failed: make the questions from the book instead.
      const why = err instanceof Error ? err.message : 'AI quiz generation failed.';
      handleGenerateOffline(`${why.replace(/^API_KEY_INVALID:\s*/, '')} Used the book's own text instead.`);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Automated Quizzes & Schema Repair
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Scenario-driven assessment directly from pinned docs · Missed questions automatically feed your Growth Mindset repair log.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={scopeDocId}
            onChange={(e) => {
              setScopeDocId(e.target.value);
              setCurrentIndex(0);
              setSelectedOption(null);
              setScore(0);
              setAnsweredCount(0);
              setFinished(false);
            }}
            aria-label="Quiz scope"
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            <option value="all">Interleaved Multi-Framework ({quizzes.length})</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.shortCode} ({quizzes.filter((q) => q.documentId === d.id).length})
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={generating || documents.length === 0}
            onClick={handleGenerateMore}
            title={isOnline ? 'AI writes 5 questions; without a key it uses the book itself' : 'Offline: picks 5 questions from the book itself'}
            className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
          >
            {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {isOnline ? 'Generate +5 Questions (AI)' : 'Generate +5 Questions (offline)'}
          </button>
          <button
            type="button"
            disabled={generating || documents.length === 0}
            onClick={() => {
              setInfo(null);
              handleGenerateOffline();
            }}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131922] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-blue-500 disabled:opacity-50 whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" />
            +5 from the book (offline)
          </button>
        </div>
      </div>

      {info && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-800 dark:text-emerald-200">
          {info}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Quiz Runner */}
      {activeQuestions.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            No quiz questions generated for this document yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Click “Generate +5 Questions” for AI questions, or “+5 from the book (offline)” to pick questions from the book itself with no key or connection.
          </p>
        </div>
      ) : finished ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-8 text-center space-y-4">
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Session Complete
          </div>
          <div className="text-4xl font-display font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {score} / {activeQuestions.length}
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
            {score === activeQuestions.length
              ? 'Clean sweep across all tested scenarios. Interleave with another framework to push transfer mastery.'
              : 'Every missed question is high-signal feedback (Dimension 3: Growth Mindset). Convert your misses below into SM-2 flashcards.'}
          </p>
          <button
            type="button"
            onClick={resetSession}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-semibold hover:opacity-90"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retake Quiz
          </button>
        </div>
      ) : currentQuestion ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 sm:p-8 space-y-6">
          {/* Progress header */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {docMap.get(currentQuestion.documentId)?.shortCode ?? 'Framework'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{currentQuestion.sourceRef}</span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{currentQuestion.level}</span>
              </div>
              <div className="font-mono tabular-nums">
                Question {currentIndex + 1} of {activeQuestions.length} · Score {score}/{answeredCount}
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-200"
                style={{ width: `${((currentIndex + 1) / activeQuestions.length) * 100}%` }}
              />
            </div>
          </div>

          <h2 className="text-lg font-semibold leading-snug text-slate-900 dark:text-slate-100">
            {currentQuestion.question}
          </h2>

          <div className="space-y-2.5">
            {currentQuestion.options.map((opt, idx) => {
              const isSelected = selectedOption === idx;
              const isCorrect = idx === currentQuestion.correctIndex;
              let rowStyle =
                'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-800 dark:text-slate-200';
              if (selectedOption !== null) {
                if (isCorrect) {
                  rowStyle =
                    'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-950 dark:text-emerald-100';
                } else if (isSelected && !isCorrect) {
                  rowStyle =
                    'border-red-500 bg-red-50/70 dark:bg-red-950/30 text-red-950 dark:text-red-100';
                } else {
                  rowStyle =
                    'border-slate-200/60 dark:border-slate-800/60 text-slate-400 dark:text-slate-500';
                }
              }

              return (
                <button
                  key={idx}
                  type="button"
                  disabled={selectedOption !== null}
                  onClick={() => handleChooseOption(idx)}
                  className={`w-full text-left rounded-lg border px-4 py-3.5 text-sm leading-relaxed transition-colors flex items-start gap-3 ${rowStyle}`}
                >
                  <span className="font-mono text-xs font-semibold mt-0.5 shrink-0">
                    {String.fromCharCode(65 + idx)}.
                  </span>
                  <span className="flex-1">{opt}</span>
                  {selectedOption !== null && isCorrect && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  )}
                  {selectedOption !== null && isSelected && !isCorrect && (
                    <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })}
          </div>

          {selectedOption !== null && (
            <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="space-y-2 text-sm">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {selectedOption === currentQuestion.correctIndex
                    ? 'Correct — Verified Against Source'
                    : 'First-Mistake Opportunity — Schema Repair'}
                </div>
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                  {currentQuestion.explanation}
                </p>
                {currentQuestion.schemaTakeaway && (
                  <p className="text-xs text-blue-700 dark:text-blue-400 pt-1">
                    <strong>Schema Takeaway:</strong> {currentQuestion.schemaTakeaway}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() =>
                    onJumpToSource(currentQuestion.documentId, currentQuestion.sourceRef)
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-mono text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Inspect Pinned Source ({currentQuestion.sourceRef})
                  <ExternalLink className="w-3 h-3" />
                </button>

                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-semibold hover:opacity-90"
                >
                  {currentIndex + 1 >= activeQuestions.length ? 'Finish Quiz' : 'Next Question'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Growth Mindset Mistake-to-Mastery Repair Log */}
      {mistakes.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Mistake-to-Mastery Log ({mistakes.length})
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Dimension 3 · Convert every miss into permanent spaced retrieval
            </span>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
            {mistakes.slice(0, 8).map((m) => (
              <div key={m.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {docMap.get(m.documentId)?.shortCode ?? 'Framework'} ·{' '}
                    {new Date(m.createdAt).toLocaleDateString()}
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {m.question}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    <strong>Correct Schema:</strong> {m.correctAnswer} — {m.schemaRepairNote}
                  </p>
                </div>

                {m.convertedToCard ? (
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                    Added to SM-2 Deck
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const now = Date.now();
                      onConvertMistakeToCard(m.id, {
                        id: `fc-repair-${now}`,
                        documentId: m.documentId,
                        sourceRef: 'Quiz Schema Repair',
                        lens: docMap.get(m.documentId)?.lens ?? 'general',
                        level: 'scenario',
                        front: m.question,
                        back: `${m.correctAnswer}\n\n${m.schemaRepairNote}`,
                        schemaLink: 'Promoted from Mistake-to-Mastery log.',
                        sourceExcerpt: m.schemaRepairNote,
                        easeFactor: 2.3,
                        intervalDays: 0,
                        repetitions: 0,
                        lapses: 1,
                        dueAt: now,
                        createdAt: now,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Convert to Flashcard
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
