import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  Pause,
  Play,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import type { DailyGoalConfig, DailyStudyLog, StudyDocument } from '../types';

interface DailyStudyMomentumProps {
  documents: StudyDocument[];
  dailyGoal: DailyGoalConfig;
  dailyLogs: DailyStudyLog[];
  onUpdateGoal: (goal: DailyGoalConfig) => void;
  onLogActivity: (delta: {
    retrievalDrills?: number;
    activeSessions?: number;
    readingMinutes?: number;
    documentId?: string;
  }) => void;
  onStartRecall: () => void;
  onOpenDocument: (docId: string) => void;
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getOffsetDateKey(daysAgo: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return getLocalDateKey(d);
}

function formatShortDay(dateKey: string): { weekday: string; label: string } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return {
    weekday: dt.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2),
    label: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
  };
}

function computeDailyProgressPercent(log: DailyStudyLog | undefined, goal: DailyGoalConfig): number {
  if (!log) return 0;
  const drillRatio =
    goal.retrievalDrillsTarget > 0 ? Math.min(1, log.retrievalDrills / goal.retrievalDrillsTarget) : 1;
  const sessionRatio =
    goal.activeSessionsTarget > 0 ? Math.min(1, log.activeSessions / goal.activeSessionsTarget) : 1;
  const readingRatio =
    goal.readingMinutesTarget > 0 ? Math.min(1, log.readingMinutes / goal.readingMinutesTarget) : 1;
  return Math.round(((drillRatio + sessionRatio + readingRatio) / 3) * 100);
}

function isDayActive(log: DailyStudyLog | undefined): boolean {
  if (!log) return false;
  return log.readingMinutes > 0 || log.retrievalDrills > 0 || log.activeSessions > 0;
}

export const DailyStudyMomentum: React.FC<DailyStudyMomentumProps> = ({
  documents,
  dailyGoal,
  dailyLogs,
  onUpdateGoal,
  onLogActivity,
  onStartRecall,
  onOpenDocument,
}) => {
  const todayKey = getLocalDateKey();

  // Goal editor state
  const [editingGoal, setEditingGoal] = useState(false);
  const [draftDrills, setDraftDrills] = useState(dailyGoal.retrievalDrillsTarget);
  const [draftSessions, setDraftSessions] = useState(dailyGoal.activeSessionsTarget);
  const [draftMinutes, setDraftMinutes] = useState(dailyGoal.readingMinutesTarget);

  // Live active reading/study session timer
  const [sessionRunning, setSessionRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sessionDocId, setSessionDocId] = useState<string>(documents[0]?.id ?? '');
  const [lastLoggedBanner, setLastLoggedBanner] = useState<string | null>(null);

  // Selected day on 14-day cadence strip
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  useEffect(() => {
    if (!sessionDocId && documents[0]?.id) {
      setSessionDocId(documents[0].id);
    }
  }, [documents, sessionDocId]);

  useEffect(() => {
    setDraftDrills(dailyGoal.retrievalDrillsTarget);
    setDraftSessions(dailyGoal.activeSessionsTarget);
    setDraftMinutes(dailyGoal.readingMinutesTarget);
  }, [dailyGoal]);

  useEffect(() => {
    if (!sessionRunning) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [sessionRunning]);

  const metrics = useMemo(() => {
    const byDate = new Map<string, DailyStudyLog>();
    for (const entry of dailyLogs) {
      byDate.set(entry.dateKey, entry);
    }

    const todayLog: DailyStudyLog = byDate.get(todayKey) ?? {
      dateKey: todayKey,
      retrievalDrills: 0,
      activeSessions: 0,
      readingMinutes: 0,
      documentsTouched: [],
      updatedAt: 0,
    };

    // Current consecutive reading/study streak ending today (or yesterday if today hasn't started yet)
    const activeToday = isDayActive(byDate.get(todayKey));
    let currentStreak = 0;
    let cursorOffset = activeToday ? 0 : 1;
    while (cursorOffset < 365) {
      const key = getOffsetDateKey(cursorOffset);
      if (isDayActive(byDate.get(key))) {
        currentStreak += 1;
        cursorOffset += 1;
      } else {
        break;
      }
    }

    // Best streak across recorded logs
    const sortedActiveDates = dailyLogs
      .filter((l) => isDayActive(l))
      .map((l) => l.dateKey)
      .sort();
    let bestStreak = currentStreak;
    let run = 0;
    let prevTime: number | null = null;
    for (const dk of sortedActiveDates) {
      const [y, m, d] = dk.split('-').map(Number);
      const t = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0).getTime();
      if (prevTime !== null && Math.round((t - prevTime) / 86400000) === 1) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > bestStreak) bestStreak = run;
      prevTime = t;
    }

    // 14-day window (oldest -> today)
    const last14Days = Array.from({ length: 14 }, (_, idx) => {
      const offset = 13 - idx;
      const dateKey = getOffsetDateKey(offset);
      const log = byDate.get(dateKey);
      const pct = computeDailyProgressPercent(log, dailyGoal);
      const { weekday, label } = formatShortDay(dateKey);
      return {
        dateKey,
        weekday,
        label,
        isToday: offset === 0,
        log,
        pct,
        goalMet: pct >= 100,
        active: isDayActive(log),
      };
    });

    const daysGoalMet14 = last14Days.filter((d) => d.goalMet).length;
    const totalDrills7d = last14Days
      .slice(7)
      .reduce((sum, d) => sum + (d.log?.retrievalDrills ?? 0), 0);
    const totalSessions7d = last14Days
      .slice(7)
      .reduce((sum, d) => sum + (d.log?.activeSessions ?? 0), 0);
    const todayPct = computeDailyProgressPercent(todayLog, dailyGoal);

    return {
      todayLog,
      activeToday,
      currentStreak,
      bestStreak,
      todayPct,
      goalMetToday: todayPct >= 100,
      last14Days,
      daysGoalMet14,
      totalDrills7d,
      totalSessions7d,
      selectedDay:
        last14Days.find((d) => d.dateKey === selectedDateKey) ??
        last14Days[last14Days.length - 1],
    };
  }, [dailyLogs, dailyGoal, todayKey, selectedDateKey]);

  const handleSaveGoal = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateGoal({
      retrievalDrillsTarget: Math.max(1, Math.min(200, Math.round(Number(draftDrills) || 10))),
      activeSessionsTarget: Math.max(1, Math.min(20, Math.round(Number(draftSessions) || 2))),
      readingMinutesTarget: Math.max(5, Math.min(360, Math.round(Number(draftMinutes) || 30))),
    });
    setEditingGoal(false);
  };

  const handleCompleteTimerSession = () => {
    const minutesLogged = Math.max(1, Math.round(elapsedSeconds / 60));
    onLogActivity({
      activeSessions: 1,
      readingMinutes: minutesLogged,
      documentId: sessionDocId || undefined,
    });
    setSessionRunning(false);
    setElapsedSeconds(0);
    setSelectedDateKey(todayKey);
    setLastLoggedBanner(`Logged 1 active session (+${minutesLogged} min)`);
    window.setTimeout(() => setLastLoggedBanner(null), 4000);
  };

  const handleQuickLogReading = () => {
    onLogActivity({
      activeSessions: 1,
      readingMinutes: 15,
      documentId: sessionDocId || undefined,
    });
    setSelectedDateKey(todayKey);
    setLastLoggedBanner('Logged 15 min reading session');
    window.setTimeout(() => setLastLoggedBanner(null), 4000);
  };

  const formattedTimer = `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(
    elapsedSeconds % 60
  ).padStart(2, '0')}`;

  const tracks = [
    {
      id: 'drills',
      label: 'Retrieval Drills',
      current: metrics.todayLog.retrievalDrills,
      target: dailyGoal.retrievalDrillsTarget,
      unit: 'drills',
      pct: Math.min(
        100,
        Math.round((metrics.todayLog.retrievalDrills / Math.max(1, dailyGoal.retrievalDrillsTarget)) * 100)
      ),
      helper: 'Flashcard reviews & quiz checks auto-counted',
    },
    {
      id: 'sessions',
      label: 'Active Learning Sessions',
      current: metrics.todayLog.activeSessions,
      target: dailyGoal.activeSessionsTarget,
      unit: 'sessions',
      pct: Math.min(
        100,
        Math.round((metrics.todayLog.activeSessions / Math.max(1, dailyGoal.activeSessionsTarget)) * 100)
      ),
      helper: 'Focused sprints, synthesis & outcome checks',
    },
    {
      id: 'reading',
      label: 'Deep Reading Volume',
      current: metrics.todayLog.readingMinutes,
      target: dailyGoal.readingMinutesTarget,
      unit: 'min',
      pct: Math.min(
        100,
        Math.round((metrics.todayLog.readingMinutes / Math.max(1, dailyGoal.readingMinutesTarget)) * 100)
      ),
      helper: 'Timed reading blocks & document study',
    },
  ];

  return (
    <section
      aria-label="Daily Study Momentum"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden"
    >
      {/* Header Row */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Daily Study Momentum
            </h2>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            {metrics.goalMetToday ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Daily Goal Met
              </span>
            ) : metrics.activeToday ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                In Progress ({metrics.todayPct}%)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                Not Started Today
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tracks reading streaks, completed retrieval drills, and active sessions against your daily target.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setEditingGoal((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 transition-colors whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {editingGoal ? 'Close Goal' : 'Edit Daily Goal'}
          </button>
          <button
            type="button"
            onClick={onStartRecall}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Brain className="w-3.5 h-3.5" />
            Run Drill
          </button>
        </div>
      </div>

      {/* Inline Goal Configuration Drawer */}
      {editingGoal && (
        <form
          onSubmit={handleSaveGoal}
          className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Configure User-Defined Daily Goal
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Saved locally offline for your daily momentum calculation
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="block text-xs text-slate-600 dark:text-slate-400">
                Retrieval Drills / Day
              </span>
              <input
                type="number"
                min={1}
                max={200}
                value={draftDrills}
                onChange={(e) => setDraftDrills(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F141B] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-slate-600 dark:text-slate-400">
                Active Learning Sessions / Day
              </span>
              <input
                type="number"
                min={1}
                max={20}
                value={draftSessions}
                onChange={(e) => setDraftSessions(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F141B] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-slate-600 dark:text-slate-400">
                Deep Reading Minutes / Day
              </span>
              <input
                type="number"
                min={5}
                max={360}
                step={5}
                value={draftMinutes}
                onChange={(e) => setDraftMinutes(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F141B] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
              />
            </label>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingGoal(false)}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90"
            >
              <Check className="w-3.5 h-3.5" />
              Save Goal
            </button>
          </div>
        </form>
      )}

      {/* Primary Split: Streak & Goal Progress (Left) | 14-Day Cadence & Live Session Timer (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        {/* Left: Streak Summary + 3 Daily Goal Progress Bars */}
        <div className="lg:col-span-7 p-5 space-y-5">
          {/* Streak + Overall Goal Row */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-baseline gap-3">
              <div className="flex items-center gap-2">
                <Flame
                  className={`w-5 h-5 shrink-0 ${
                    metrics.currentStreak > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-400 dark:text-slate-600'
                  }`}
                />
                <span className="text-3xl font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics.currentStreak}
                </span>
              </div>
              <div className="space-y-0.5">
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {metrics.currentStreak === 1 ? 'Day Reading Streak' : 'Day Reading Streak'}
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Best: {metrics.bestStreak}d · {metrics.daysGoalMet14}/14 days met goal
                </div>
              </div>
            </div>

            <div className="text-left sm:text-right">
              <div className="text-xs text-slate-500 dark:text-slate-400">Today&apos;s Goal Attainment</div>
              <div className="text-2xl font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {metrics.todayPct}%
              </div>
            </div>
          </div>

          {/* 3 Track Progress Bars */}
          <div className="space-y-3.5 pt-1">
            {tracks.map((track) => {
              const complete = track.current >= track.target;
              return (
                <div key={track.id} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {track.label}
                      </span>
                      <span className="hidden sm:inline text-[11px] text-slate-400 dark:text-slate-500 truncate">
                        · {track.helper}
                      </span>
                    </div>
                    <span
                      className={`font-mono tabular-nums whitespace-nowrap shrink-0 font-semibold ${
                        complete
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {track.current} / {track.target} {track.unit}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-opacity duration-200 ${
                        complete ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-blue-600 dark:bg-blue-500'
                      }`}
                      style={{ width: `${Math.max(track.pct, track.current > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: 14-Day Momentum Cadence + Live Active Study Session Control */}
        <div className="lg:col-span-5 p-5 flex flex-col justify-between gap-5">
          {/* 14-Day Cadence Bar Strip */}
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                14-Day Study Cadence
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                7d: {metrics.totalDrills7d} drills · {metrics.totalSessions7d} sessions
              </span>
            </div>

            <div
              className="grid grid-cols-14 gap-1.5 items-end h-20 pt-2"
              role="group"
              aria-label="14-day study momentum history"
            >
              {metrics.last14Days.map((day) => {
                const isSelected = metrics.selectedDay?.dateKey === day.dateKey;
                const barHeightPct = day.active ? Math.max(18, Math.min(100, day.pct)) : 8;
                return (
                  <button
                    key={day.dateKey}
                    type="button"
                    onClick={() => setSelectedDateKey(day.dateKey)}
                    title={`${day.label}: ${day.pct}% of daily goal (${day.log?.retrievalDrills ?? 0} drills, ${day.log?.activeSessions ?? 0} sessions, ${day.log?.readingMinutes ?? 0} min)`}
                    className={`group flex flex-col items-center justify-end gap-1 h-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-sm`}
                  >
                    <div className="w-full flex-1 flex items-end">
                      <div
                        className={`w-full rounded-sm transition-colors ${
                          day.goalMet
                            ? isSelected
                              ? 'bg-emerald-600 dark:bg-emerald-400'
                              : 'bg-emerald-500/80 dark:bg-emerald-500/75 group-hover:bg-emerald-600'
                            : day.active
                              ? isSelected
                                ? 'bg-blue-600 dark:bg-blue-400'
                                : 'bg-blue-500/75 dark:bg-blue-500/70 group-hover:bg-blue-600'
                              : isSelected
                                ? 'bg-slate-400 dark:bg-slate-600'
                                : 'bg-slate-200 dark:bg-slate-800 group-hover:bg-slate-300 dark:group-hover:bg-slate-700'
                        }`}
                        style={{ height: `${barHeightPct}%` }}
                      />
                    </div>
                    <span
                      className={`text-[10px] font-mono leading-none ${
                        day.isToday
                          ? 'font-bold text-slate-900 dark:text-slate-100'
                          : isSelected
                            ? 'font-semibold text-blue-600 dark:text-blue-400'
                            : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {day.weekday.slice(0, 1)}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Selected Day Inspector */}
            {metrics.selectedDay && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {metrics.selectedDay.isToday ? 'Today' : metrics.selectedDay.label}
                </span>
                <span>
                  {metrics.selectedDay.log?.retrievalDrills ?? 0} drills ·{' '}
                  {metrics.selectedDay.log?.activeSessions ?? 0} sessions ·{' '}
                  {metrics.selectedDay.log?.readingMinutes ?? 0} min
                </span>
              </div>
            )}
          </div>

          {/* Active Learning Session Tracker */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Active Study Session
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {formattedTimer}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {documents.length > 0 && (
                <select
                  aria-label="Study document for active session"
                  value={sessionDocId}
                  onChange={(e) => setSessionDocId(e.target.value)}
                  className="flex-1 min-w-[140px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600 truncate"
                >
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.shortCode} — {doc.title}
                    </option>
                  ))}
                </select>
              )}

              {!sessionRunning ? (
                <button
                  type="button"
                  onClick={() => setSessionRunning(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  {elapsedSeconds > 0 ? 'Resume' : 'Start Timer'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSessionRunning(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300 whitespace-nowrap shrink-0"
                >
                  <Pause className="w-3.5 h-3.5" />
                  Pause
                </button>
              )}

              {elapsedSeconds > 0 ? (
                <button
                  type="button"
                  onClick={handleCompleteTimerSession}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
                >
                  <Square className="w-3 h-3" />
                  Log Session
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleQuickLogReading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600 transition-colors whitespace-nowrap shrink-0"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  +15m Session
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                {lastLoggedBanner ? (
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    {lastLoggedBanner}
                  </span>
                ) : (
                  'Timer logs directly to your reading streak & session goal.'
                )}
              </span>
              {sessionDocId && (
                <button
                  type="button"
                  onClick={() => onOpenDocument(sessionDocId)}
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Open Doc
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
