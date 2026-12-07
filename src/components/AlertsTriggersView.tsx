import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Info,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  AlertChannel,
  AlertTriggerCondition,
  AlertTriggerRule,
  AppNotification,
  Flashcard,
  MistakeRecord,
  StudyDocument,
} from '../types';
import { estimateRetentionPercent } from '../lib/sm2';

interface AlertsTriggersViewProps {
  documents: StudyDocument[];
  flashcards: Flashcard[];
  mistakes: MistakeRecord[];
  alertRules: AlertTriggerRule[];
  notifications: AppNotification[];
  notificationPermission: NotificationPermission | 'unsupported';
  onRequestPermission: () => Promise<void>;
  onAddRule: (rule: AlertTriggerRule) => void;
  onToggleRule: (id: string) => void;
  onDeleteRule: (id: string) => void;
  onTestRule: (rule: AlertTriggerRule) => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onDeleteNotification: (id: string) => void;
  onClearReadNotifications: () => void;
  onExecuteNotificationAction: (notif: AppNotification) => void;
}

const CONDITION_META: Record<
  AlertTriggerCondition,
  { label: string; unit: string; defaultThreshold: number; helper: string }
> = {
  due_cards_threshold: {
    label: 'Due Flashcards ≥ threshold',
    unit: 'due cards',
    defaultThreshold: 5,
    helper: 'Alert when due spaced-repetition cards accumulate past your threshold.',
  },
  lapsed_cards_threshold: {
    label: 'Lapsed / Decaying Cards ≥ threshold',
    unit: 'lapsed cards',
    defaultThreshold: 1,
    helper: 'Alert immediately when cards slip into decay ("Again") so you drill them fast.',
  },
  retention_below: {
    label: 'Average SM-2 Retention drops below %',
    unit: '% stability',
    defaultThreshold: 75,
    helper: 'Alert when average reviewed memory stability falls below your floor.',
  },
  unrepaired_mistakes: {
    label: 'Unrepaired Quiz Mistakes ≥ threshold',
    unit: 'unrepaired misses',
    defaultThreshold: 1,
    helper: 'Alert when missed quiz questions have not yet been converted into spaced recall cards.',
  },
  unattained_outcomes: {
    label: 'Unattained Reader Outcomes ≥ threshold',
    unit: 'unattained outcomes',
    defaultThreshold: 6,
    helper: 'Alert when open document learning outcomes exceed your target WIP limit.',
  },
  daily_study_time: {
    label: 'Daily Study Reminder at local time',
    unit: 'daily',
    defaultThreshold: 1,
    helper: 'Trigger a scheduled study & retrieval alert at a set time each day while open.',
  },
};

const CHANNEL_LABELS: Record<AlertChannel, string> = {
  in_app: 'In-App Banner',
  browser: 'OS Notification',
  both: 'In-App + OS Notification',
};

export const AlertsTriggersView: React.FC<AlertsTriggersViewProps> = ({
  documents,
  flashcards,
  mistakes,
  alertRules,
  notifications,
  notificationPermission,
  onRequestPermission,
  onAddRule,
  onToggleRule,
  onDeleteRule,
  onTestRule,
  onMarkRead,
  onMarkAllRead,
  onDeleteNotification,
  onClearReadNotifications,
  onExecuteNotificationAction,
}) => {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [name, setName] = useState('');
  const [condition, setCondition] = useState<AlertTriggerCondition>('due_cards_threshold');
  const [threshold, setThreshold] = useState<number>(5);
  const [timeOfDay, setTimeOfDay] = useState('09:00');
  const [channel, setChannel] = useState<AlertChannel>('both');

  const liveMetrics = useMemo(() => {
    const now = Date.now();
    const dueCards = flashcards.filter((c) => c.dueAt <= now).length;
    const lapsedCards = flashcards.filter((c) => c.lapses > 0).length;
    const reviewed = flashcards.filter((c) => c.repetitions > 0);
    const avgRetention = reviewed.length
      ? Math.round(
          reviewed.reduce((sum, c) => sum + estimateRetentionPercent(c, now), 0) / reviewed.length
        )
      : null;
    const unrepairedMistakes = mistakes.filter((m) => !m.convertedToCard).length;
    const unattainedOutcomes = documents.reduce(
      (sum, d) => sum + (d.keyOutcomes ?? []).filter((o) => !o.attained).length,
      0
    );
    return {
      dueCards,
      lapsedCards,
      avgRetention,
      unrepairedMistakes,
      unattainedOutcomes,
    };
  }, [documents, flashcards, mistakes]);

  const evaluateRuleLiveStatus = (
    rule: AlertTriggerRule
  ): { triggered: boolean; liveText: string } => {
    switch (rule.condition) {
      case 'due_cards_threshold':
        return {
          triggered: liveMetrics.dueCards >= rule.threshold,
          liveText: `Live: ${liveMetrics.dueCards} due · Trigger at ≥ ${rule.threshold}`,
        };
      case 'lapsed_cards_threshold':
        return {
          triggered: liveMetrics.lapsedCards >= rule.threshold,
          liveText: `Live: ${liveMetrics.lapsedCards} lapsed · Trigger at ≥ ${rule.threshold}`,
        };
      case 'retention_below':
        return {
          triggered:
            liveMetrics.avgRetention !== null && liveMetrics.avgRetention < rule.threshold,
          liveText:
            liveMetrics.avgRetention !== null
              ? `Live: ${liveMetrics.avgRetention}% stability · Trigger below ${rule.threshold}%`
              : `No cards reviewed yet · Floor ${rule.threshold}%`,
        };
      case 'unrepaired_mistakes':
        return {
          triggered: liveMetrics.unrepairedMistakes >= rule.threshold,
          liveText: `Live: ${liveMetrics.unrepairedMistakes} unrepaired · Trigger at ≥ ${rule.threshold}`,
        };
      case 'unattained_outcomes':
        return {
          triggered: liveMetrics.unattainedOutcomes >= rule.threshold,
          liveText: `Live: ${liveMetrics.unattainedOutcomes} open outcomes · Trigger at ≥ ${rule.threshold}`,
        };
      case 'daily_study_time':
        return {
          triggered: false,
          liveText: `Scheduled daily at ${rule.timeOfDay || '09:00'} local time`,
        };
    }
  };

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim() || CONDITION_META[condition].label;
    onAddRule({
      id: `rule-${Date.now()}`,
      name: trimmedName,
      condition,
      threshold: Math.max(1, Number(threshold) || 1),
      timeOfDay: condition === 'daily_study_time' ? timeOfDay : undefined,
      channel,
      enabled: true,
      createdAt: Date.now(),
    });
    setName('');
    setShowCreateForm(false);
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="space-y-6">
      {/* Header + Browser/OS Notification Control */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Notifications & Alert Triggers
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Configure automated triggers for spaced-repetition decay, unrepaired quiz misses, outcome gaps, and daily retrieval blocks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {notificationPermission === 'granted' ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
              <CheckCircle2 className="w-3.5 h-3.5" />
              OS Notifications Enabled
            </span>
          ) : notificationPermission === 'denied' ? (
            <span
              title="Turn them on in your phone or Windows settings: Apps › Framework Distiller › Notifications"
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300"
            >
              <BellOff className="w-3.5 h-3.5 shrink-0" />
              Notifications off: turn on in Settings › Apps › Framework Distiller (using in-app alerts)
            </span>
          ) : notificationPermission === 'default' ? (
            <button
              type="button"
              onClick={onRequestPermission}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
            >
              <BellRing className="w-3.5 h-3.5" />
              Enable Windows / Android Notifications
            </button>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              In-App Alerts Active
            </span>
          )}

          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Trigger Rule
          </button>
        </div>
      </div>

      {/* Create New Trigger Rule Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateRule}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Create Custom Alert Trigger
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {CONDITION_META[condition].helper}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Trigger Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., High Decay Warning"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Condition
              </label>
              <select
                value={condition}
                onChange={(e) => {
                  const next = e.target.value as AlertTriggerCondition;
                  setCondition(next);
                  setThreshold(CONDITION_META[next].defaultThreshold);
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(CONDITION_META) as AlertTriggerCondition[]).map((k) => (
                  <option key={k} value={k}>
                    {CONDITION_META[k].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                {condition === 'daily_study_time'
                  ? 'Daily Trigger Time'
                  : `Threshold (${CONDITION_META[condition].unit})`}
              </label>
              {condition === 'daily_study_time' ? (
                <input
                  type="time"
                  value={timeOfDay}
                  onChange={(e) => setTimeOfDay(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              ) : (
                <input
                  type="number"
                  min={1}
                  max={condition === 'retention_below' ? 99 : 500}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Delivery Channel
              </label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as AlertChannel)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="both">In-App + OS Notification</option>
                <option value="in_app">In-App Banner Only</option>
                <option value="browser">OS Notification Only</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-1.5 text-xs font-semibold hover:opacity-90"
            >
              Save Trigger Rule
            </button>
          </div>
        </form>
      )}

      {/* Main 2-Column Split: Trigger Rules vs. Notification Center */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Alert Trigger Rules */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Alert Trigger Rules
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {alertRules.filter((r) => r.enabled).length} / {alertRules.length} active
            </span>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {alertRules.map((rule) => {
              const status = evaluateRuleLiveStatus(rule);
              return (
                <div key={rule.id} className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
                        {!rule.enabled ? (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <BellOff className="w-3 h-3" />
                            Paused
                          </span>
                        ) : status.triggered ? (
                          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                            <AlertTriangle className="w-3 h-3" />
                            Condition Met
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" />
                            Monitoring
                          </span>
                        )}
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                          ·
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {CHANNEL_LABELS[rule.channel]}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {rule.name}
                      </h3>
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {status.liveText}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleRule(rule.id)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        rule.enabled
                          ? 'border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {rule.enabled ? 'Active' : 'Paused'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {rule.lastFiredAt
                        ? `Last fired ${new Date(rule.lastFiredAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}`
                        : 'Not fired yet'}
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onTestRule(rule)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                      >
                        <Play className="w-3 h-3" />
                        Test Trigger
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRule(rule.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        aria-label="Delete trigger rule"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {alertRules.length === 0 && (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No trigger rules configured. Create one above to automate recall and decay alerts.
              </div>
            )}
          </div>
        </section>

        {/* Notification Center Feed */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-slate-700 dark:text-slate-300" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Notification Feed
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                · {unreadCount} unread
              </span>
            </div>

            <div className="flex items-center gap-3 text-xs">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                >
                  Mark all read
                </button>
              )}
              {notifications.some((n) => n.read) && (
                <button
                  type="button"
                  onClick={onClearReadNotifications}
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Clear read
                </button>
              )}
            </div>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {notifications.map((notif) => (
              <div
                key={notif.id}
                className={`p-5 space-y-2.5 transition-colors ${
                  notif.read ? 'opacity-65' : 'bg-blue-50/20 dark:bg-blue-950/10'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-[11px] font-medium">
                      {notif.severity === 'critical' ? (
                        <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400">
                          <AlertTriangle className="w-3 h-3" />
                          Critical Alert
                        </span>
                      ) : notif.severity === 'warning' ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="w-3 h-3" />
                          Alert Triggered
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400">
                          <Info className="w-3 h-3" />
                          Study Reminder
                        </span>
                      )}
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                        ·
                      </span>
                      <span className="font-mono text-slate-400">
                        {new Date(notif.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {notif.title}
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {notif.message}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!notif.read && (
                      <button
                        type="button"
                        onClick={() => onMarkRead(notif.id)}
                        className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400"
                        title="Mark as read"
                        aria-label="Mark notification as read"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteNotification(notif.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                      aria-label="Delete notification"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {notif.actionLabel && notif.actionView && (
                  <button
                    type="button"
                    onClick={() => onExecuteNotificationAction(notif)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {notif.actionLabel}
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}

            {notifications.length === 0 && (
              <div className="p-10 text-center space-y-2">
                <Bell className="w-6 h-6 mx-auto text-slate-400" />
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  No alerts in your feed
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click Test Trigger on any rule to preview in-app and OS notifications.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
