import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  TrendingUp,
} from 'lucide-react';
import type {
  DailyGoalConfig,
  DailyStudyLog,
  DiagnosticState,
  DistractionChain,
  Flashcard,
  GraphEdge,
  GraphNode,
  LearningDimension,
  MistakeRecord,
  ParkingLotItem,
  QuizQuestion,
  SelfRegLog,
  StudyDocument,
} from '../types';
import { estimateRetentionPercent } from '../lib/sm2';
import { DailyStudyMomentum } from './DailyStudyMomentum';
import { MomentumTrendChart } from './MomentumTrendChart';

interface LearningDashboardViewProps {
  documents: StudyDocument[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  flashcards: Flashcard[];
  quizzes: QuizQuestion[];
  mistakes: MistakeRecord[];
  selfRegLogs: SelfRegLog[];
  distractionChains: DistractionChain[];
  parkingLot: ParkingLotItem[];
  dailyGoal: DailyGoalConfig;
  dailyStudyLogs: DailyStudyLog[];
  diagnostic: DiagnosticState | null;
  onUpdateDailyGoal: (goal: DailyGoalConfig) => void;
  onLogStudyActivity: (delta: {
    retrievalDrills?: number;
    activeSessions?: number;
    readingMinutes?: number;
    documentId?: string;
  }) => void;
  onOpenDocument: (docId: string) => void;
  onOpenRecall: (docId: string | 'all') => void;
  onOpenQuiz: (docId: string | 'all') => void;
  onOpenGraph: (docId: string | 'all') => void;
  onOpenCoachTab: () => void;
}

const DIMENSION_LABELS: Record<LearningDimension, string> = {
  processing: 'Deep Processing',
  self_regulation: 'Self-Regulation',
  mindset: 'Growth Mindset',
  retrieval: 'Interleaved Retrieval',
  self_management: 'Self-Management',
};

interface FocusItem {
  id: string;
  severity: 'High Priority' | 'Next Up';
  title: string;
  detail: string;
  actionLabel: string;
  onAction: () => void;
}

interface ImprovementItem {
  id: string;
  label: string;
  metric: string;
  detail: string;
}

export const LearningDashboardView: React.FC<LearningDashboardViewProps> = ({
  documents,
  nodes,
  edges,
  flashcards,
  quizzes,
  mistakes,
  selfRegLogs,
  distractionChains,
  parkingLot,
  dailyGoal,
  dailyStudyLogs,
  diagnostic,
  onUpdateDailyGoal,
  onLogStudyActivity,
  onOpenDocument,
  onOpenRecall,
  onOpenQuiz,
  onOpenGraph,
  onOpenCoachTab,
}) => {
  const analytics = useMemo(() => {
    const now = Date.now();
    const nodeDocMap = new Map<string, string>();
    for (const n of nodes) nodeDocMap.set(n.id, n.documentId);

    const crossDocEdges = edges.filter((e) => {
      const s = nodeDocMap.get(e.source);
      const t = nodeDocMap.get(e.target);
      return s && t && s !== t;
    });

    const connectedCrossNodeIds = new Set<string>();
    for (const e of crossDocEdges) {
      connectedCrossNodeIds.add(e.source);
      connectedCrossNodeIds.add(e.target);
    }
    const isolatedNodes = nodes.filter((n) => !connectedCrossNodeIds.has(n.id));

    let totalOutcomes = 0;
    let attainedOutcomes = 0;
    let totalChallenges = 0;
    let answeredChallenges = 0;
    let integratedChallenges = 0;

    const docRows = documents.map((doc) => {
      const outcomes = doc.keyOutcomes ?? [];
      const docAttained = outcomes.filter((o) => o.attained).length;
      const docOutcomePct = outcomes.length
        ? Math.round((docAttained / outcomes.length) * 100)
        : 0;

      totalOutcomes += outcomes.length;
      attainedOutcomes += docAttained;

      const docCards = flashcards.filter((c) => c.documentId === doc.id);
      const dueCards = docCards.filter((c) => c.dueAt <= now).length;
      const lapsedCards = docCards.filter((c) => c.lapses > 0).length;
      const reviewedCards = docCards.filter((c) => c.repetitions > 0);
      const avgStability = reviewedCards.length
        ? Math.round(
            reviewedCards.reduce((sum, c) => sum + estimateRetentionPercent(c, now), 0) /
              reviewedCards.length
          )
        : null;

      const challenges = doc.deepProcessing.challenges;
      const doneCh = challenges.filter((c) => (c.userAnswer || '').trim().length > 0).length;
      const intCh = challenges.filter(
        (c) => c.selfRadar === 'integrated' || c.evaluation?.processingDepth === 'integrated'
      ).length;
      totalChallenges += challenges.length;
      answeredChallenges += doneCh;
      integratedChallenges += intCh;

      const docQuizzes = quizzes.filter((q) => q.documentId === doc.id).length;
      const unrepairedDocMistakes = mistakes.filter(
        (m) => m.documentId === doc.id && !m.convertedToCard
      ).length;

      // Grounded status calculation
      let status: 'Strong' | 'Building' | 'Needs Focus' = 'Building';
      if (
        unrepairedDocMistakes > 0 ||
        lapsedCards > 0 ||
        (outcomes.length > 0 && docOutcomePct < 40) ||
        dueCards >= 3
      ) {
        status = 'Needs Focus';
      } else if (
        (outcomes.length === 0 || docOutcomePct >= 67) &&
        dueCards === 0 &&
        (avgStability === null || avgStability >= 75)
      ) {
        status = 'Strong';
      }

      return {
        doc,
        outcomesTotal: outcomes.length,
        outcomesAttained: docAttained,
        outcomePct: docOutcomePct,
        totalCards: docCards.length,
        dueCards,
        lapsedCards,
        avgStability,
        challengesDone: doneCh,
        challengesTotal: challenges.length,
        docQuizzes,
        unrepairedDocMistakes,
        status,
      };
    });

    const totalDue = flashcards.filter((c) => c.dueAt <= now).length;
    const totalLapsed = flashcards.filter((c) => c.lapses > 0).length;
    const reviewedAll = flashcards.filter((c) => c.repetitions > 0);
    const stableCards = reviewedAll.filter((c) => estimateRetentionPercent(c, now) >= 75).length;
    const avgStabilityAll = reviewedAll.length
      ? Math.round(
          reviewedAll.reduce((sum, c) => sum + estimateRetentionPercent(c, now), 0) /
            reviewedAll.length
        )
      : null;

    const unrepairedMistakes = mistakes.filter((m) => !m.convertedToCard);
    const repairedMistakes = mistakes.filter((m) => m.convertedToCard);
    const openParkingItems = parkingLot.filter((p) => !p.resolved);

    // Build prioritized "Areas Needing More Work" queue
    const needsWork: FocusItem[] = [];

    if (unrepairedMistakes.length > 0) {
      needsWork.push({
        id: 'work-mistakes',
        severity: 'High Priority',
        title: `${unrepairedMistakes.length} Unrepaired Quiz ${
          unrepairedMistakes.length === 1 ? 'Mistake' : 'Mistakes'
        }`,
        detail:
          'Convert missed questions into source-pinned spaced recall cards so schema gaps close permanently.',
        actionLabel: 'Repair Misses',
        onAction: () => onOpenQuiz(unrepairedMistakes[0].documentId),
      });
    }

    if (totalLapsed > 0) {
      const lapsedDoc = docRows.find((r) => r.lapsedCards > 0);
      needsWork.push({
        id: 'work-lapsed',
        severity: 'High Priority',
        title: `${totalLapsed} Lapsed Recall ${totalLapsed === 1 ? 'Card' : 'Cards'}`,
        detail:
          'Cards rated "Again" signal fast memory decay. Run an interleaved retrieval pass using Switch-the-Hat.',
        actionLabel: 'Drill Now',
        onAction: () => onOpenRecall(lapsedDoc ? lapsedDoc.doc.id : 'all'),
      });
    }

    const lowestOutcomeDocs = [...docRows]
      .filter((r) => r.outcomesTotal > 0 && r.outcomesAttained < r.outcomesTotal)
      .sort((a, b) => a.outcomePct - b.outcomePct)
      .slice(0, 2);

    for (const row of lowestOutcomeDocs) {
      const remaining = row.outcomesTotal - row.outcomesAttained;
      needsWork.push({
        id: `work-outcomes-${row.doc.id}`,
        severity: row.outcomePct < 50 ? 'High Priority' : 'Next Up',
        title: `${row.doc.shortCode}: ${remaining} Unattained Reader ${
          remaining === 1 ? 'Outcome' : 'Outcomes'
        }`,
        detail: `${row.outcomesAttained} of ${row.outcomesTotal} key outcomes verified (${row.outcomePct}%). Review chapter takeaways and self-test each outcome.`,
        actionLabel: 'Open Document',
        onAction: () => onOpenDocument(row.doc.id),
      });
    }

    if (totalDue > 0) {
      needsWork.push({
        id: 'work-due-queue',
        severity: totalDue >= 8 ? 'High Priority' : 'Next Up',
        title: `${totalDue} Spaced Repetition ${totalDue === 1 ? 'Card' : 'Cards'} Due`,
        detail:
          'Clear due interleaved cards before reading new chapters to prevent cross-framework interference.',
        actionLabel: 'Start Recall',
        onAction: () => onOpenRecall('all'),
      });
    }

    const unansweredCount = totalChallenges - answeredChallenges;
    if (unansweredCount > 0) {
      const pendingDoc = docRows.find((r) => r.challengesDone < r.challengesTotal);
      needsWork.push({
        id: 'work-challenges',
        severity: 'Next Up',
        title: `${unansweredCount} Unanswered Deep Processing ${
          unansweredCount === 1 ? 'Challenge' : 'Challenges'
        }`,
        detail:
          'Writing active synthesis responses forces neuroplasticity and prevents the familiarity illusion.',
        actionLabel: 'Write Synthesis',
        onAction: () =>
          pendingDoc ? onOpenDocument(pendingDoc.doc.id) : onOpenDocument(documents[0]?.id ?? ''),
      });
    }

    if (isolatedNodes.length > 0) {
      needsWork.push({
        id: 'work-graph',
        severity: 'Next Up',
        title: `${isolatedNodes.length} Knowledge Nodes Without Cross-Framework Links`,
        detail:
          'Link isolated concepts across NIST standards and protocols in Knowledge Map to strengthen schema retrieval.',
        actionLabel: 'Connect Map',
        onAction: () => onOpenGraph('all'),
      });
    }

    if (diagnostic) {
      needsWork.push({
        id: 'work-limiter',
        severity: 'Next Up',
        title: `Primary Rate Limiter: ${DIMENSION_LABELS[diagnostic.primaryLimiter]} (${diagnostic.scores[diagnostic.primaryLimiter]}/5)`,
        detail:
          'Revisit your 5-Dimension Coach prescription and log a Cue → Monitor → Adjust tweak after your next sprint.',
        actionLabel: 'Open Coach',
        onAction: onOpenCoachTab,
      });
    }

    // Build grounded "Areas of Improvement & Momentum" list
    const improvements: ImprovementItem[] = [];

    const outcomePctAll = totalOutcomes
      ? Math.round((attainedOutcomes / totalOutcomes) * 100)
      : 0;
    const strongestDoc = [...docRows]
      .filter((r) => r.outcomesTotal > 0)
      .sort((a, b) => b.outcomePct - a.outcomePct)[0];

    improvements.push({
      id: 'imp-outcomes',
      label: 'Verified Reader Outcomes',
      metric: `${attainedOutcomes}/${totalOutcomes} (${outcomePctAll}%)`,
      detail: strongestDoc
        ? `Strongest attainment in ${strongestDoc.doc.shortCode} (${strongestDoc.outcomesAttained}/${strongestDoc.outcomesTotal} outcomes checked off).`
        : 'Mark key outcomes as attained inside each document once you pass the self-test.',
    });

    improvements.push({
      id: 'imp-links',
      label: 'Cross-Framework Schema Density',
      metric: `${crossDocEdges.length} cross-links`,
      detail: `${nodes.length - isolatedNodes.length} of ${nodes.length} mapped concepts already bridge multiple NIST frameworks or protocols.`,
    });

    improvements.push({
      id: 'imp-retention',
      label: 'Long-Term Memory Stability',
      metric:
        avgStabilityAll !== null
          ? `${avgStabilityAll}% avg (${stableCards} stable)`
          : `${flashcards.filter((c) => c.level !== 'isolated').length} integrated cards`,
      detail:
        reviewedAll.length > 0
          ? `${reviewedAll.length} flashcards actively scheduled on SM-2 decay curves.`
          : 'Complete your first Recall session to begin tracking SM-2 memory stability curves.',
    });

    improvements.push({
      id: 'imp-synthesis',
      label: 'Active Synthesis & Self-Regulation',
      metric: `${answeredChallenges} written · ${selfRegLogs.length} logs`,
      detail: `${integratedChallenges} challenges rated Integrated · ${repairedMistakes.length} quiz mistakes converted to cards · ${distractionChains.length} distraction chains isolated.`,
    });

    if (openParkingItems.length > 0) {
      improvements.push({
        id: 'imp-parking',
        label: 'Focus Discipline (Rabbit-Hole Parking Lot)',
        metric: `${openParkingItems.length} parked`,
        detail: `${openParkingItems.length} deep-dive topics parked safely outside active reading sprints (e.g., ${openParkingItems[0].term}).`,
      });
    }

    return {
      totalOutcomes,
      attainedOutcomes,
      outcomePctAll,
      totalDue,
      totalLapsed,
      avgStabilityAll,
      reviewedCount: reviewedAll.length,
      crossDocEdgesCount: crossDocEdges.length,
      docRows,
      needsWork: needsWork.slice(0, 6),
      improvements,
    };
  }, [
    documents,
    nodes,
    edges,
    flashcards,
    quizzes,
    mistakes,
    selfRegLogs,
    distractionChains,
    parkingLot,
    diagnostic,
    onOpenDocument,
    onOpenRecall,
    onOpenQuiz,
    onOpenGraph,
    onOpenCoachTab,
  ]);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Learning Mastery Dashboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live diagnosis of reader outcomes, memory stability, and cross-framework links across your library.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenCoachTab}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <Compass className="w-3.5 h-3.5" />
          Open 5-Dimension Coach & Sprints
        </button>
      </div>

      {/* 4-Column Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Outcomes Attained</div>
          <div className="mt-1 text-2xl font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {analytics.attainedOutcomes} / {analytics.totalOutcomes}
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {analytics.outcomePctAll}% verified across {documents.length} docs
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Due & Lapsed Cards</div>
          <div className="mt-1 text-2xl font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {analytics.totalDue}
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {analytics.totalLapsed} lapsed · {flashcards.length} total
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Memory Stability</div>
          <div className="mt-1 text-2xl font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {analytics.avgStabilityAll !== null ? `${analytics.avgStabilityAll}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {analytics.reviewedCount} reviewed on SM-2
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Cross-Framework Links</div>
          <div className="mt-1 text-2xl font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {analytics.crossDocEdgesCount}
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {nodes.length} nodes · {edges.length} edges
          </div>
        </div>
      </div>

      {/* Daily Study Momentum: Streaks, Retrieval Drills & Active Sessions vs. User Goal */}
      <DailyStudyMomentum
        documents={documents}
        dailyGoal={dailyGoal}
        dailyLogs={dailyStudyLogs}
        onUpdateGoal={onUpdateDailyGoal}
        onLogActivity={onLogStudyActivity}
        onStartRecall={() => onOpenRecall('all')}
        onOpenDocument={onOpenDocument}
      />

      {/* 30-Day Recharts Study Momentum Visualization */}
      <MomentumTrendChart dailyLogs={dailyStudyLogs} dailyGoal={dailyGoal} />

      {/* 2-Column Split: Areas Needing More Work vs. Areas of Improvement */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Areas Needing More Work */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Areas Needing More Work
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {analytics.needsWork.length} prioritized
            </span>
          </div>

          {analytics.needsWork.length > 0 ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {analytics.needsWork.map((item) => (
                <div
                  key={item.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-[11px] font-medium">
                      <span
                        className={
                          item.severity === 'High Priority'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {item.severity}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {item.detail}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={item.onAction}
                    className="self-start inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
                  >
                    {item.actionLabel}
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-8 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 mx-auto text-emerald-600 dark:text-emerald-400" />
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No urgent gaps detected
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All outcomes verified, zero due cards, and no unrepaired quiz mistakes.
              </p>
            </div>
          )}
        </section>

        {/* Areas of Improvement & Momentum */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Areas of Improvement & Momentum
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Grounded Evidence
            </span>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {analytics.improvements.map((imp) => (
              <div key={imp.id} className="p-5 space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {imp.label}
                  </h3>
                  <span className="text-xs font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    {imp.metric}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {imp.detail}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Per-Document Mastery Matrix Table */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Per-Document Mastery Matrix
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Click any framework or specification to jump directly into its chapters, outcomes, and deep processing studio.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Document</th>
                <th className="py-3 px-4 font-medium">Outcomes Attained</th>
                <th className="py-3 px-4 font-medium">Recall Stability</th>
                <th className="py-3 px-4 font-medium">Due Cards</th>
                <th className="py-3 px-4 font-medium">Deep Challenges</th>
                <th className="py-3 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {analytics.docRows.map((row) => (
                <tr
                  key={row.doc.id}
                  onClick={() => onOpenDocument(row.doc.id)}
                  className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {row.doc.shortCode}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-xs">
                      {row.doc.title}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {row.outcomesTotal > 0
                      ? `${row.outcomesAttained}/${row.outcomesTotal} (${row.outcomePct}%)`
                      : '—'}
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {row.avgStability !== null ? `${row.avgStability}%` : 'Unreviewed'}
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {row.dueCards} / {row.totalCards}
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {row.challengesDone} / {row.challengesTotal}
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    {row.status === 'Strong' ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Strong
                      </span>
                    ) : row.status === 'Needs Focus' ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Needs Focus
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400">
                        <TrendingUp className="w-3.5 h-3.5" />
                        Building
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
