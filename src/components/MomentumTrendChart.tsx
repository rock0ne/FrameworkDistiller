import React, { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import type { DailyGoalConfig, DailyStudyLog } from '../types';
import { getLocalDateKey } from './DailyStudyMomentum';

interface MomentumTrendChartProps {
  dailyLogs: DailyStudyLog[];
  dailyGoal: DailyGoalConfig;
}

type SeriesMode = 'both' | 'drills' | 'streak';

interface ChartDayPoint {
  dateKey: string;
  shortLabel: string;
  fullLabel: string;
  isToday: boolean;
  retrievalDrills: number;
  streakDays: number;
  activeSessions: number;
  readingMinutes: number;
  goalMet: boolean;
}

function getOffsetDate(daysAgo: number): Date {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d;
}

function isLogActive(log: DailyStudyLog | undefined): boolean {
  if (!log) return false;
  return log.retrievalDrills > 0 || log.activeSessions > 0 || log.readingMinutes > 0;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: ChartDayPoint }>;
  drillGoal: number;
}

const MomentumTooltip: React.FC<CustomTooltipProps> = ({ active, payload, drillGoal }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F141B] px-3 py-2.5 shadow-lg text-xs space-y-1.5 min-w-[190px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-1.5">
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {point.isToday ? `${point.fullLabel} (Today)` : point.fullLabel}
        </span>
        {point.goalMet && (
          <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            Goal Met
          </span>
        )}
      </div>

      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-sans">
            <span className="w-2 h-2 rounded-xs bg-blue-600 shrink-0" />
            Retrieval Drills
          </span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {point.retrievalDrills} / {drillGoal}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-sans">
            <span className="w-2 h-2 rounded-full bg-amber-600 shrink-0" />
            Reading Streak
          </span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {point.streakDays} {point.streakDays === 1 ? 'day' : 'days'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="font-sans">Sessions &amp; Reading</span>
          <span>
            {point.activeSessions} sess · {point.readingMinutes}m
          </span>
        </div>
      </div>
    </div>
  );
};

export const MomentumTrendChart: React.FC<MomentumTrendChartProps> = ({
  dailyLogs,
  dailyGoal,
}) => {
  const [seriesMode, setSeriesMode] = useState<SeriesMode>('both');

  const { data, summary } = useMemo(() => {
    const byDate = new Map<string, DailyStudyLog>();
    for (const log of dailyLogs) {
      byDate.set(log.dateKey, log);
    }

    // Seed running streak from days immediately preceding the 30-day window
    let runningStreak = 0;
    for (let lookback = 30; lookback < 180; lookback++) {
      const key = getLocalDateKey(getOffsetDate(lookback));
      if (isLogActive(byDate.get(key))) {
        runningStreak += 1;
      } else {
        break;
      }
    }

    const points: ChartDayPoint[] = [];
    let totalDrills30 = 0;
    let activeDays30 = 0;
    let peakStreak30 = 0;
    let goalDays30 = 0;

    for (let offset = 29; offset >= 0; offset--) {
      const dt = getOffsetDate(offset);
      const dateKey = getLocalDateKey(dt);
      const log = byDate.get(dateKey);
      const active = isLogActive(log);

      if (active) {
        runningStreak += 1;
        activeDays30 += 1;
      } else {
        runningStreak = 0;
      }

      const drills = log?.retrievalDrills ?? 0;
      const sessions = log?.activeSessions ?? 0;
      const minutes = log?.readingMinutes ?? 0;
      const goalMet =
        drills >= dailyGoal.retrievalDrillsTarget &&
        sessions >= dailyGoal.activeSessionsTarget &&
        minutes >= dailyGoal.readingMinutesTarget;

      totalDrills30 += drills;
      if (runningStreak > peakStreak30) peakStreak30 = runningStreak;
      if (goalMet) goalDays30 += 1;

      points.push({
        dateKey,
        shortLabel: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        fullLabel: dt.toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
        isToday: offset === 0,
        retrievalDrills: drills,
        streakDays: runningStreak,
        activeSessions: sessions,
        readingMinutes: minutes,
        goalMet,
      });
    }

    const maxDrills = Math.max(
      dailyGoal.retrievalDrillsTarget,
      ...points.map((p) => p.retrievalDrills),
      4
    );
    const maxStreak = Math.max(...points.map((p) => p.streakDays), 4);

    return {
      data: points,
      summary: {
        totalDrills30,
        activeDays30,
        peakStreak30,
        goalDays30,
        maxDrills: Math.ceil(maxDrills * 1.15),
        maxStreak: Math.ceil(maxStreak * 1.2),
      },
    };
  }, [dailyLogs, dailyGoal]);

  const showDrills = seriesMode === 'both' || seriesMode === 'drills';
  const showStreak = seriesMode === 'both' || seriesMode === 'streak';

  return (
    <section
      aria-label="30-Day Study Momentum Visualization"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden"
    >
      {/* Header Row */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              30-Day Retrieval &amp; Streak Trend
            </h2>
          </div>
          <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {summary.totalDrills30} drills · {summary.activeDays30}/30 active days · Peak streak:{' '}
            {summary.peakStreak30}d · Goal line: {dailyGoal.retrievalDrillsTarget} drills/day
          </p>
        </div>

        {/* Series Filter Buttons */}
        <div
          className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-0.5 shrink-0"
          role="group"
          aria-label="Chart metric filter"
        >
          {(
            [
              { id: 'both', label: 'Combined' },
              { id: 'drills', label: 'Drills' },
              { id: 'streak', label: 'Streak' },
            ] as const
          ).map((tab) => {
            const active = seriesMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSeriesMode(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#131922] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Recharts Canvas */}
      <div className="p-5 pb-3">
        <div className="h-[264px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 10, right: 8, left: -14, bottom: 2 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="rgba(148, 163, 184, 0.22)"
              />
              <XAxis
                dataKey="shortLabel"
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={{ stroke: 'rgba(148, 163, 184, 0.3)' }}
                interval={4}
                minTickGap={20}
              />
              {showDrills && (
                <YAxis
                  yAxisId="drills"
                  allowDecimals={false}
                  domain={[0, summary.maxDrills]}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                />
              )}
              {showStreak && (
                <YAxis
                  yAxisId="streak"
                  orientation={showDrills ? 'right' : 'left'}
                  allowDecimals={false}
                  domain={[0, summary.maxStreak]}
                  tick={{ fontSize: 11, fill: '#d97706' }}
                  tickLine={false}
                  axisLine={false}
                  width={34}
                />
              )}
              <Tooltip
                content={<MomentumTooltip drillGoal={dailyGoal.retrievalDrillsTarget} />}
                cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
              />
              {showDrills && (
                <ReferenceLine
                  yAxisId="drills"
                  y={dailyGoal.retrievalDrillsTarget}
                  stroke="#10b981"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
              )}
              {showDrills && (
                <Bar
                  yAxisId="drills"
                  dataKey="retrievalDrills"
                  name="Retrieval Drills"
                  fill="#2563eb"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={16}
                />
              )}
              {showStreak && (
                <Line
                  yAxisId="streak"
                  type="monotone"
                  dataKey="streakDays"
                  name="Reading Streak (days)"
                  stroke="#d97706"
                  strokeWidth={2}
                  dot={{ r: 2, fill: '#d97706', strokeWidth: 0 }}
                  activeDot={{ r: 4, fill: '#d97706', stroke: '#ffffff', strokeWidth: 1.5 }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* Crisp Custom Legend Footer */}
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            {showDrills && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 shrink-0" />
                Daily Retrieval Drills (bars)
              </span>
            )}
            {showStreak && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-amber-600 shrink-0" />
                Running Reading Streak in Days (line)
              </span>
            )}
            {showDrills && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 border-t-2 border-dashed border-emerald-500 shrink-0" />
                Daily Drill Goal ({dailyGoal.retrievalDrillsTarget})
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {summary.goalDays30} full goal {summary.goalDays30 === 1 ? 'day' : 'days'} in 30d
          </span>
        </div>
      </div>
    </section>
  );
};
