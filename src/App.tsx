import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  Brain,
  Ellipsis,
  FileText,
  HelpCircle,
  Info,
  LayoutDashboard,
  Menu,
  Moon,
  Network,
  Plus,
  Rss,
  ScanText,
  Search,
  Sun,
  X,
} from 'lucide-react';
import type {
  AlertTriggerRule,
  AppDatabaseSnapshot,
  AppNotification,
  DailyGoalConfig,
  DailyStudyLog,
  DiagnosticState,
  DistractionChain,
  FeynmanRecord,
  Flashcard,
  GraphEdge,
  GraphNode,
  MistakeRecord,
  ParkingLotItem,
  QuizQuestion,
  SelfRegLog,
  StudyDocument,
} from './types';
import { createSeedSnapshot } from './data/seedLibrary';
import { loadWorkspaceSnapshot, saveWorkspaceSnapshot } from './lib/db';
import { estimateRetentionPercent } from './lib/sm2';
import { buildLocalOfflineDistillation } from './lib/localExtract';
import { needsLocalDocumentCleanup } from './lib/textClean';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { CommandSearchModal } from './components/CommandSearchModal';
import type { SearchJumpTarget } from './components/CommandSearchModal';
import { IngestModal } from './components/IngestModal';
import type { IngestTab } from './components/IngestModal';
import { DocumentWorkbench } from './components/DocumentWorkbench';
import type { DocTab } from './components/DocumentWorkbench';
import { KnowledgeGraphView } from './components/KnowledgeGraphView';
import { RecallView } from './components/RecallView';
import { QuizView } from './components/QuizView';
import { LearningDashboardView } from './components/LearningDashboardView';
import { MasteryCoachView } from './components/MasteryCoachView';
import { AlertsTriggersView } from './components/AlertsTriggersView';
import { getLocalDateKey } from './components/DailyStudyMomentum';
import {
  initialNotifyPermission,
  notifyPermission,
  requestNotifyPermission,
  showOsNotification,
} from './lib/osNotify';
import type { OsNotifyPermission } from './lib/osNotify';
import { FeedsView, useSecurityFeeds } from './components/FeedsView';
import { SelectionListen } from './components/ListenButton';
import { fetchFeed, loadFeedSettings } from './lib/feeds';
import { phonePlayback } from './lib/phonePlayback';
import { useCloudSync } from './hooks/useCloudSync';
import type { CveSolution } from './lib/cveSolution';
import {
  DESKTOP_ALERT_INTERVAL_MS,
  deliverDesktopAlertTap,
  isDesktopApp,
  runDesktopAlertCheck,
  tapOf,
} from './lib/desktopAlerts';
import { SettingsView } from './components/SettingsView';
import { FaqView } from './components/FaqView';
import { PAGE_META, pageMeta } from './components/navMeta';
import { MoreSheet } from './components/MoreSheet';
import { loadPins, prunePins, savePins } from './lib/navPins';
import type { PageId, PinId } from './lib/navPins';
import { loadAppSettings } from './lib/appSettings';
import { loadReaderPreferences } from './lib/readerEngine';
import { kokoroWarm } from './lib/kokoro/kokoroClient';

type MainView = PageId;

export default function App() {
  const isOnline = useOnlineStatus();
  const [hydrated, setHydrated] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem('fd_theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  // Core workspace state (persisted offline in IndexedDB)
  const [documents, setDocuments] = useState<StudyDocument[]>([]);
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [quizzes, setQuizzes] = useState<QuizQuestion[]>([]);
  const [mistakes, setMistakes] = useState<MistakeRecord[]>([]);
  const [selfRegLogs, setSelfRegLogs] = useState<SelfRegLog[]>([]);
  const [distractionChains, setDistractionChains] = useState<DistractionChain[]>([]);
  const [parkingLot, setParkingLot] = useState<ParkingLotItem[]>([]);
  const [alertRules, setAlertRules] = useState<AlertTriggerRule[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [dailyGoal, setDailyGoal] = useState<DailyGoalConfig>({
    retrievalDrillsTarget: 10,
    activeSessionsTarget: 2,
    readingMinutesTarget: 30,
  });
  const [dailyStudyLogs, setDailyStudyLogs] = useState<DailyStudyLog[]>([]);
  const [feynmanLogs, setFeynmanLogs] = useState<FeynmanRecord[]>([]);
  const [cveSolutions, setCveSolutions] = useState<CveSolution[]>([]);
  const [diagnostic, setDiagnostic] = useState<DiagnosticState | null>(null);

  // Notification delivery state
  const [activeToast, setActiveToast] = useState<AppNotification | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [notificationPermission, setNotificationPermission] =
    useState<OsNotifyPermission>(initialNotifyPermission);
  useEffect(() => {
    // Re-check when the app comes back to the front (the user may have changed phone settings).
    const refresh = () => {
      void notifyPermission().then(setNotificationPermission);
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  // Navigation & overlay state
  const [view, setView] = useState<MainView>('documents');
  const [dashboardTab, setDashboardTab] = useState<'overview' | 'coach' | 'alerts'>('overview');
  const [activeDocId, setActiveDocId] = useState<string>('');
  const [jumpSectionRef, setJumpSectionRef] = useState<string | undefined>(undefined);
  const [jumpDocTab, setJumpDocTab] = useState<DocTab | undefined>(undefined);
  const [graphScopeDocId, setGraphScopeDocId] = useState<string | 'all'>('all');
  const [graphSelectedNodeId, setGraphSelectedNodeId] = useState<string | undefined>(undefined);
  const [recallScopeDocId, setRecallScopeDocId] = useState<string | 'all'>('all');
  const [quizScopeDocId, setQuizScopeDocId] = useState<string | 'all'>('all');

  const [searchOpen, setSearchOpen] = useState(false);
  const [ingestOpen, setIngestOpen] = useState(false);
  const [ingestInitialTab, setIngestInitialTab] = useState<IngestTab>('file');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [sidebarFilter, setSidebarFilter] = useState('');
  const [pins, setPinsState] = useState<PinId[]>(loadPins);
  const [moreOpen, setMoreOpen] = useState(false);
  const setPins = useCallback((next: PinId[]) => {
    setPinsState(next);
    savePins(next);
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('fd_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('fd_theme', 'light');
    }
  }, [darkMode]);

  // Drop bottom-bar pins for documents that were removed.
  useEffect(() => {
    if (!hydrated) return;
    const next = prunePins(pins, documents.map((d) => d.id));
    if (next.length !== pins.length) setPins(next);
  }, [hydrated, documents, pins, setPins]);

  // Load the offline voice in the background shortly after start, so the first Listen is quicker.
  useEffect(() => {
    if (!hydrated || !loadAppSettings().voiceWarmup) return;
    const prefs = loadReaderPreferences();
    if (prefs.engine !== 'studio' || !prefs.studioVoice.startsWith('kokoro:')) return;
    const t = window.setTimeout(() => {
      void kokoroWarm().catch(() => undefined);
    }, 3000);
    return () => window.clearTimeout(t);
  }, [hydrated]);

  // Hydrate offline IndexedDB on startup (fallback to curated NIST seed library & backfill newly added schema fields)
  useEffect(() => {
    let active = true;
    (async () => {
      const saved = await loadWorkspaceSnapshot();
      const seed = createSeedSnapshot();
      const snap = saved && saved.documents?.length > 0 ? saved : seed;
      const seedDocMap = new Map<string, StudyDocument>();
      for (const sd of seed.documents) seedDocMap.set(sd.id, sd);

      const mergedDocuments = await Promise.all(
        snap.documents.map(async (doc) => {
          const seedMatch = seedDocMap.get(doc.id);
          if (seedMatch) {
            return {
              ...doc,
              digest: doc.digest ?? seedMatch.digest,
              tldr: doc.tldr ?? seedMatch.tldr,
              hook: doc.hook || seedMatch.hook,
              chapters: doc.chapters && doc.chapters.length > 0 ? doc.chapters : seedMatch.chapters,
              keyOutcomes:
                doc.keyOutcomes && doc.keyOutcomes.length > 0 ? doc.keyOutcomes : seedMatch.keyOutcomes,
              commands:
                doc.commands && doc.commands.length > 0 ? doc.commands : seedMatch.commands,
              deepProcessing: {
                ...doc.deepProcessing,
                verticalTranslation:
                  doc.deepProcessing.verticalTranslation ?? seedMatch.deepProcessing.verticalTranslation,
              },
            };
          }

          // Automatically sanitize & re-extract previously imported offline PDFs polluted by OCR cover noise or TOC dot-leaders
          if (!doc.digest && needsLocalDocumentCleanup(doc) && doc.sections.length > 0) {
            try {
              const cleaned = await buildLocalOfflineDistillation({
                title: doc.title,
                rawText: doc.sections.map((s) => `${s.title}\n${s.content}`).join('\n\n'),
                sections: doc.sections,
                preserveDocId: doc.id,
                format: doc.format,
                version: doc.version,
                publicationDate: doc.publicationDate,
                sourceUrl: doc.sourceUrl,
                lens: doc.lens,
                existingNodes: snap.nodes.filter((n) => n.documentId !== doc.id),
              });
              return {
                ...cleaned.document,
                digest: doc.digest,
                sha256: doc.sha256,
                createdAt: doc.createdAt,
                qaHistory: doc.qaHistory,
                readerFlags: doc.readerFlags,
                readerNotes: doc.readerNotes,
                readerPosition: doc.readerPosition,
              };
            } catch {
              return doc;
            }
          }

          return doc;
        })
      );

      const normalizedDocuments = mergedDocuments.map((doc) => {
        if (!doc.commands || doc.commands.length === 0) return doc;
        const seenIds = new Set<string>();
        let changed = false;
        const dedupedCommands = doc.commands.map((cmd, idx) => {
          if (!seenIds.has(cmd.id)) {
            seenIds.add(cmd.id);
            return cmd;
          }
          changed = true;
          const uniqueId = `${doc.id}-cmd-u${idx}-${Math.random().toString(36).slice(2, 6)}`;
          seenIds.add(uniqueId);
          return { ...cmd, id: uniqueId };
        });
        return changed ? { ...doc, commands: dedupedCommands } : doc;
      });

      if (!active) return;
      setDocuments(normalizedDocuments);
      setNodes(snap.nodes);
      setEdges(snap.edges);
      setFlashcards(snap.flashcards);
      setQuizzes(snap.quizzes);
      setMistakes(snap.mistakes ?? []);
      setSelfRegLogs(snap.selfRegLogs ?? []);
      setDistractionChains(snap.distractionChains ?? []);
      setParkingLot(snap.parkingLot ?? seed.parkingLot ?? []);
      setAlertRules(snap.alertRules ?? seed.alertRules ?? []);
      setNotifications(snap.notifications ?? seed.notifications ?? []);
      setDailyGoal(
        snap.dailyGoal ??
          seed.dailyGoal ?? {
            retrievalDrillsTarget: 10,
            activeSessionsTarget: 2,
            readingMinutesTarget: 30,
          }
      );
      setDailyStudyLogs(snap.dailyStudyLogs ?? seed.dailyStudyLogs ?? []);
      setFeynmanLogs(snap.feynmanLogs ?? []);
      setCveSolutions(snap.cveSolutions ?? []);
      setDiagnostic(snap.diagnostic ?? null);
      setActiveDocId(mergedDocuments[0]?.id ?? '');
      setHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // 1.1.0: cloud sync through the user's own private GitHub repo.
  const snapshotRef = useRef<AppDatabaseSnapshot | null>(null);
  const applySyncedSnapshot = useCallback((snap: AppDatabaseSnapshot) => {
    setDocuments(snap.documents);
    setNodes(snap.nodes);
    setEdges(snap.edges);
    setFlashcards(snap.flashcards);
    setQuizzes(snap.quizzes);
    setMistakes(snap.mistakes ?? []);
    setSelfRegLogs(snap.selfRegLogs ?? []);
    setDistractionChains(snap.distractionChains ?? []);
    setParkingLot(snap.parkingLot ?? []);
    setAlertRules(snap.alertRules ?? []);
    setNotifications(snap.notifications ?? []);
    if (snap.dailyGoal) setDailyGoal(snap.dailyGoal);
    setDailyStudyLogs(snap.dailyStudyLogs ?? []);
    setFeynmanLogs(snap.feynmanLogs ?? []);
    setCveSolutions(snap.cveSolutions ?? []);
    setDiagnostic(snap.diagnostic ?? null);
  }, []);
  // A new object whenever any part of the library changes.
  const libraryVersion = useMemo(
    () => ({}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [documents, nodes, edges, flashcards, quizzes, mistakes, selfRegLogs, distractionChains, parkingLot, alertRules, notifications, dailyGoal, dailyStudyLogs, feynmanLogs, cveSolutions, diagnostic],
  );
  useCloudSync({
    hydrated,
    snapshot: () => snapshotRef.current,
    apply: applySyncedSnapshot,
    changeToken: libraryVersion,
  });

  // Persist every change automatically to IndexedDB
  useEffect(() => {
    if (!hydrated) return;
    const snapshot: AppDatabaseSnapshot = {
      version: 2,
      exportedAt: Date.now(),
      documents,
      nodes,
      edges,
      flashcards,
      quizzes,
      mistakes,
      selfRegLogs,
      distractionChains,
      parkingLot,
      alertRules,
      notifications,
      dailyGoal,
      dailyStudyLogs,
      feynmanLogs,
      cveSolutions,
      diagnostic,
    };
    snapshotRef.current = snapshot;
    const timer = window.setTimeout(() => {
      saveWorkspaceSnapshot(snapshot);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    documents,
    nodes,
    edges,
    flashcards,
    quizzes,
    mistakes,
    selfRegLogs,
    distractionChains,
    parkingLot,
    alertRules,
    notifications,
    dailyGoal,
    dailyStudyLogs,
    feynmanLogs,
    cveSolutions,
    diagnostic,
  ]);

  // Global keyboard shortcut: Ctrl+K / Cmd+K or "/" opens instant search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === '/' && !searchOpen && !ingestOpen) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
          setSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, ingestOpen]);

  const activeDocument = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? documents[0] ?? null,
    [documents, activeDocId]
  );

  const filteredSidebarDocs = useMemo(() => {
    const q = sidebarFilter.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.shortCode.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q)
    );
  }, [documents, sidebarFilter]);

  const dueCountTotal = useMemo(
    () => flashcards.filter((c) => c.dueAt <= Date.now()).length,
    [flashcards]
  );

  const unreadAlerts = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const showToastNotification = useCallback((notif: AppNotification) => {
    setActiveToast(notif);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setActiveToast(null);
    }, 7000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const dispatchBrowserNotification = useCallback((title: string, body: string) => {
    showOsNotification(title, body);
  }, []);

  const buildNotificationForRule = useCallback(
    (rule: AlertTriggerRule, isTest: boolean): AppNotification => {
      const now = Date.now();
      const dueCount = flashcards.filter((c) => c.dueAt <= now).length;
      const lapsedCount = flashcards.filter((c) => c.lapses > 0).length;
      const avgRetention =
        flashcards.length > 0
          ? Math.round(
              flashcards.reduce((acc, c) => acc + estimateRetentionPercent(c), 0) /
                flashcards.length
            )
          : 100;
      const unrepairedCount = mistakes.filter((m) => !m.convertedToCard).length;
      const unattainedCount = documents.reduce(
        (acc, d) => acc + (d.keyOutcomes ?? []).filter((o) => !o.attained).length,
        0
      );

      const prefix = isTest ? '[Test] ' : '';
      let severity: AppNotification['severity'] = 'info';
      let title = `${prefix}${rule.name}`;
      let message = '';
      let actionLabel = 'Open Recall';
      let actionView: AppNotification['actionView'] = 'recall';

      if (rule.condition === 'due_cards_threshold') {
        severity = dueCount >= rule.threshold * 2 ? 'critical' : 'warning';
        message = `${dueCount} spaced-repetition cards are due right now (trigger ≥ ${rule.threshold}). Run a retrieval sprint before decay deepens.`;
        actionLabel = 'Start Recall Sprint';
        actionView = 'recall';
      } else if (rule.condition === 'lapsed_cards_threshold') {
        severity = 'critical';
        message = `${lapsedCount} cards have lapsed into decay (trigger ≥ ${rule.threshold}). Re-anchor them with vertical CISA ↔ BTL2 links.`;
        actionLabel = 'Repair Decaying Cards';
        actionView = 'recall';
      } else if (rule.condition === 'retention_below') {
        severity = avgRetention < Math.max(50, rule.threshold - 15) ? 'critical' : 'warning';
        message = `Estimated library retention is ${avgRetention}% (trigger < ${rule.threshold}%). Complete due retrieval reviews to restore memory stability.`;
        actionLabel = 'Boost Retention';
        actionView = 'recall';
      } else if (rule.condition === 'unrepaired_mistakes') {
        severity = 'warning';
        message = `${unrepairedCount} missed quiz items have not been converted into active-recall flashcards (trigger ≥ ${rule.threshold}).`;
        actionLabel = 'Repair Mistakes';
        actionView = 'quizzes';
      } else if (rule.condition === 'unattained_outcomes') {
        severity = 'info';
        message = `${unattainedCount} document mastery outcomes remain unchecked (trigger ≥ ${rule.threshold}). Review your dashboard priority queue.`;
        actionLabel = 'View Dashboard';
        actionView = 'dashboard';
      } else {
        severity = 'info';
        message = `Scheduled ${rule.timeOfDay ?? '18:00'} retrieval block reached. You have ${dueCount} due cards and ${unrepairedCount} unrepaired mistakes.`;
        actionLabel = 'Start Daily Drill';
        actionView = 'recall';
      }

      return {
        id: `notif-${now}-${Math.random().toString(36).slice(2, 7)}`,
        ruleId: rule.id,
        severity,
        title,
        message,
        actionLabel,
        actionView,
        read: false,
        createdAt: now,
      };
    },
    [documents, flashcards, mistakes]
  );

  const handleTestAlertRule = useCallback(
    (rule: AlertTriggerRule) => {
      const notif = buildNotificationForRule(rule, true);
      setNotifications((prev) => [notif, ...prev].slice(0, 50));
      setAlertRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, lastFiredAt: notif.createdAt } : r))
      );
      showToastNotification(notif);
      if (
        (rule.channel === 'browser' || rule.channel === 'both') &&
        notificationPermission === 'granted'
      ) {
        dispatchBrowserNotification(notif.title, notif.message);
      }
    },
    [
      buildNotificationForRule,
      dispatchBrowserNotification,
      notificationPermission,
      showToastNotification,
    ]
  );

  // Live security feeds: refresh in the background and announce new items.
  const securityFeeds = useSecurityFeeds((newItems) => {
    if (!loadFeedSettings().notifyNew) return;
    const title =
      newItems.length === 1 ? `New: ${newItems[0].feedTitle}` : `${newItems.length} new security feed items`;
    const body = newItems
      .slice(0, 3)
      .map((i) => i.title)
      .join(' · ');
    showOsNotification(title, body);
  });

  const handleRequestNotificationPermission = useCallback(async () => {
    setNotificationPermission(await requestNotifyPermission());
  }, []);

  // 1.0.7: tapping a background security alert opens the Feeds page on that item.
  useEffect(() => {
    const open = () => setView('feeds');
    window.addEventListener('fd:open-feed-item', open);
    return () => window.removeEventListener('fd:open-feed-item', open);
  }, []);

  // 1.0.8: "Play / pause reading" in the Windows tray menu.
  useEffect(() => {
    const api = (window as unknown as { distillerApp?: { onTogglePlayback?: (fn: () => void) => () => void } }).distillerApp;
    return api?.onTogglePlayback?.(() => phonePlayback().toggle());
  }, []);

  // 1.0.8: background security alerts on Windows, while the app is open or in the tray.
  useEffect(() => {
    if (!isDesktopApp()) return;
    const check = () =>
      void runDesktopAlertCheck({
        mode: () => loadFeedSettings().securityAlertMode,
        online: () => navigator.onLine,
        fetchFeed,
        storage: localStorage,
        notify: (item) => {
          if (!('Notification' in window) || Notification.permission === 'denied') return;
          const n = new Notification(item.exploited ? 'Exploited vulnerability (CISA KEV)' : 'Critical vulnerability', {
            body: item.title,
            icon: '/pwa-192x192.png',
            tag: `fd-sec-${item.id}`,
          });
          n.onclick = () => {
            (window as unknown as { distillerApp?: { showWindow?: () => void } }).distillerApp?.showWindow?.();
            deliverDesktopAlertTap(tapOf(item));
          };
        },
      }).catch(() => undefined);
    const first = window.setTimeout(check, 60_000);
    const every = window.setInterval(check, DESKTOP_ALERT_INTERVAL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, []);

  const handleExecuteNotificationAction = useCallback((notif: AppNotification) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n))
    );
    setActiveToast((curr) => (curr?.id === notif.id ? null : curr));
    if (notif.actionDocId) {
      setActiveDocId(notif.actionDocId);
    }
    const target = notif.actionView ?? 'dashboard';
    if (target === 'dashboard') {
      setDashboardTab('overview');
    } else if (target === 'recall') {
      setRecallScopeDocId(notif.actionDocId ?? 'all');
    } else if (target === 'quizzes') {
      setQuizScopeDocId(notif.actionDocId ?? 'all');
    } else if (target === 'graph') {
      setGraphScopeDocId(notif.actionDocId ?? 'all');
    }
    setView(target);
  }, []);

  // Live Alert Trigger Evaluation Engine (metrics + scheduled daily reminder)
  useEffect(() => {
    if (!hydrated || alertRules.length === 0) return;

    const evaluateTriggers = () => {
      const now = Date.now();
      const nowDate = new Date(now);
      const currentHHMM = `${String(nowDate.getHours()).padStart(2, '0')}:${String(
        nowDate.getMinutes()
      ).padStart(2, '0')}`;
      const todayKey = nowDate.toDateString();
      const cooldownMs = 6 * 60 * 60 * 1000;

      const dueCount = flashcards.filter((c) => c.dueAt <= now).length;
      const lapsedCount = flashcards.filter((c) => c.lapses > 0).length;
      const avgRetention =
        flashcards.length > 0
          ? Math.round(
              flashcards.reduce((acc, c) => acc + estimateRetentionPercent(c), 0) /
                flashcards.length
            )
          : 100;
      const unrepairedCount = mistakes.filter((m) => !m.convertedToCard).length;
      const unattainedCount = documents.reduce(
        (acc, d) => acc + (d.keyOutcomes ?? []).filter((o) => !o.attained).length,
        0
      );

      const triggeredRules: AlertTriggerRule[] = [];

      for (const rule of alertRules) {
        if (!rule.enabled) continue;

        if (rule.condition === 'daily_study_time') {
          const target = rule.timeOfDay ?? '18:00';
          const firedToday =
            rule.lastFiredAt !== undefined && new Date(rule.lastFiredAt).toDateString() === todayKey;
          if (!firedToday && currentHHMM >= target) {
            triggeredRules.push(rule);
          }
          continue;
        }

        if (rule.lastFiredAt !== undefined && now - rule.lastFiredAt < cooldownMs) {
          continue;
        }

        let met = false;
        if (rule.condition === 'due_cards_threshold') met = dueCount >= rule.threshold;
        else if (rule.condition === 'lapsed_cards_threshold') met = lapsedCount >= rule.threshold;
        else if (rule.condition === 'retention_below')
          met = flashcards.length > 0 && avgRetention < rule.threshold;
        else if (rule.condition === 'unrepaired_mistakes') met = unrepairedCount >= rule.threshold;
        else if (rule.condition === 'unattained_outcomes') met = unattainedCount >= rule.threshold;

        if (met) {
          triggeredRules.push(rule);
        }
      }

      if (triggeredRules.length === 0) return;

      const newNotifs = triggeredRules.map((rule) => buildNotificationForRule(rule, false));
      const firedIds = new Set(triggeredRules.map((r) => r.id));

      setAlertRules((prev) =>
        prev.map((r) => (firedIds.has(r.id) ? { ...r, lastFiredAt: now } : r))
      );
      setNotifications((prev) => [...newNotifs, ...prev].slice(0, 50));

      const toastCandidate = triggeredRules.find(
        (r) => r.channel === 'in_app' || r.channel === 'both'
      );
      if (toastCandidate) {
        const matchingNotif = newNotifs.find((n) => n.ruleId === toastCandidate.id);
        if (matchingNotif) showToastNotification(matchingNotif);
      }

      if (notificationPermission === 'granted') {
        triggeredRules.forEach((rule, idx) => {
          if (rule.channel === 'browser' || rule.channel === 'both') {
            const notif = newNotifs[idx];
            if (notif) dispatchBrowserNotification(notif.title, notif.message);
          }
        });
      }
    };

    evaluateTriggers();
    const interval = window.setInterval(evaluateTriggers, 60_000);
    return () => window.clearInterval(interval);
  }, [
    hydrated,
    documents,
    flashcards,
    mistakes,
    alertRules,
    notificationPermission,
    buildNotificationForRule,
    dispatchBrowserNotification,
    showToastNotification,
  ]);

  const handleJumpToSource = (documentId: string, sectionRef?: string, tab?: DocTab) => {
    setActiveDocId(documentId);
    setJumpSectionRef(sectionRef);
    setJumpDocTab(tab);
    setView('documents');
    setMobileDrawerOpen(false);
  };

  const handleSearchJump = (target: SearchJumpTarget) => {
    if (target.type === 'document') {
      handleJumpToSource(target.documentId, target.sectionRef, target.tab);
    } else if (target.type === 'node') {
      setGraphScopeDocId('all');
      setGraphSelectedNodeId(target.nodeId);
      setView('graph');
    } else if (target.type === 'flashcard') {
      setRecallScopeDocId(target.documentId);
      setView('recall');
    } else if (target.type === 'quiz') {
      setQuizScopeDocId(target.documentId);
      setView('quizzes');
    }
  };

  const recordDailyStudyActivity = useCallback(
    (delta: {
      retrievalDrills?: number;
      activeSessions?: number;
      readingMinutes?: number;
      documentId?: string;
    }) => {
      const today = getLocalDateKey();
      const now = Date.now();
      setDailyStudyLogs((prev) => {
        const existingIdx = prev.findIndex((entry) => entry.dateKey === today);
        if (existingIdx >= 0) {
          const current = prev[existingIdx];
          const docs =
            delta.documentId && !current.documentsTouched.includes(delta.documentId)
              ? [...current.documentsTouched, delta.documentId]
              : current.documentsTouched;
          const updated: DailyStudyLog = {
            ...current,
            retrievalDrills: current.retrievalDrills + (delta.retrievalDrills ?? 0),
            activeSessions: current.activeSessions + (delta.activeSessions ?? 0),
            readingMinutes: current.readingMinutes + (delta.readingMinutes ?? 0),
            documentsTouched: docs,
            updatedAt: now,
          };
          const next = [...prev];
          next[existingIdx] = updated;
          return next;
        }
        return [
          ...prev,
          {
            dateKey: today,
            retrievalDrills: delta.retrievalDrills ?? 0,
            activeSessions: delta.activeSessions ?? 0,
            readingMinutes: delta.readingMinutes ?? 0,
            documentsTouched: delta.documentId ? [delta.documentId] : [],
            updatedAt: now,
          },
        ].slice(-90);
      });
    },
    []
  );

  const handleIngestComplete = (payload: {
    document: StudyDocument;
    nodes: GraphNode[];
    edges: GraphEdge[];
    flashcards: Flashcard[];
    quizzes: QuizQuestion[];
  }) => {
    setDocuments((prev) => [payload.document, ...prev]);
    setNodes((prev) => [...prev, ...payload.nodes]);
    setEdges((prev) => [...prev, ...payload.edges]);
    setFlashcards((prev) => [...payload.flashcards, ...prev]);
    setQuizzes((prev) => [...payload.quizzes, ...prev]);
    setActiveDocId(payload.document.id);
    setJumpSectionRef(undefined);
    setView('documents');
    recordDailyStudyActivity({
      activeSessions: 1,
      readingMinutes: 10,
      documentId: payload.document.id,
    });
  };

  const handleDeleteDocument = (docId: string) => {
    const remaining = documents.filter((d) => d.id !== docId);
    setDocuments(remaining);
    const removedNodeIds = new Set(nodes.filter((n) => n.documentId === docId).map((n) => n.id));
    setNodes((prev) => prev.filter((n) => n.documentId !== docId));
    setEdges((prev) =>
      prev.filter((e) => !removedNodeIds.has(e.source) && !removedNodeIds.has(e.target))
    );
    setFlashcards((prev) => prev.filter((c) => c.documentId !== docId));
    setQuizzes((prev) => prev.filter((q) => q.documentId !== docId));
    setActiveDocId(remaining[0]?.id ?? '');
  };

  const handleExportBackup = () => {
    const snapshot: AppDatabaseSnapshot = {
      version: 2,
      exportedAt: Date.now(),
      documents,
      nodes,
      edges,
      flashcards,
      quizzes,
      mistakes,
      selfRegLogs,
      distractionChains,
      parkingLot,
      alertRules,
      notifications,
      dailyGoal,
      dailyStudyLogs,
      feynmanLogs,
      diagnostic,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `framework-distiller-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (file: File) => {
    const text = await file.text();
    const parsed = JSON.parse(text) as AppDatabaseSnapshot;
    if (!parsed || !Array.isArray(parsed.documents) || !Array.isArray(parsed.nodes)) {
      throw new Error('Selected JSON is not a valid Framework Distiller backup.');
    }
    setDocuments(parsed.documents);
    setNodes(parsed.nodes);
    setEdges(parsed.edges ?? []);
    setFlashcards(parsed.flashcards ?? []);
    setQuizzes(parsed.quizzes ?? []);
    setMistakes(parsed.mistakes ?? []);
    setSelfRegLogs(parsed.selfRegLogs ?? []);
    setDistractionChains(parsed.distractionChains ?? []);
    setParkingLot(parsed.parkingLot ?? []);
    setAlertRules(parsed.alertRules ?? []);
    setNotifications(parsed.notifications ?? []);
    if (parsed.dailyGoal) setDailyGoal(parsed.dailyGoal);
    if (Array.isArray(parsed.dailyStudyLogs)) setDailyStudyLogs(parsed.dailyStudyLogs);
    if (Array.isArray(parsed.feynmanLogs)) setFeynmanLogs(parsed.feynmanLogs);
    setDiagnostic(parsed.diagnostic ?? null);
    setActiveDocId(parsed.documents[0]?.id ?? '');
  };

  // Top bar on wider screens: the study pages. Settings and FAQ sit in the side bar footer.
  const navItems = PAGE_META.filter((p) => p.id !== 'settings' && p.id !== 'faq');

  const goToPage = (id: PageId) => {
    if (id === 'graph') setGraphScopeDocId('all');
    if (id === 'recall') setRecallScopeDocId('all');
    if (id === 'quizzes') setQuizScopeDocId('all');
    setView(id);
  };
  const openDocument = (docId: string) => {
    setActiveDocId(docId);
    setJumpSectionRef(undefined);
    setJumpDocTab(undefined);
    setView('documents');
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Quick Search Button */}
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <button
          type="button"
          onClick={() => {
            setMobileDrawerOpen(false);
            setSearchOpen(true);
          }}
          className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-xs text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 shrink-0" />
            Search library...
          </span>
          <span className="font-mono text-[10px] text-slate-400">Ctrl K</span>
        </button>

        <input
          type="text"
          value={sidebarFilter}
          onChange={(e) => setSidebarFilter(e.target.value)}
          placeholder="Filter pinned docs..."
          className="w-full rounded-lg border border-transparent focus:border-slate-200 dark:focus:border-slate-700 bg-transparent px-2 py-1 text-xs text-slate-700 dark:text-slate-300 placeholder:text-slate-400 focus:outline-none"
        />
      </div>

      {/* Document Library List */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
        <div className="px-2 py-1.5 flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span>Pinned Sources</span>
          <span className="font-mono tabular-nums">{documents.length}</span>
        </div>

        {filteredSidebarDocs.map((doc) => {
          const isActive = view === 'documents' && activeDocument?.id === doc.id;
          const docDue = flashcards.filter(
            (c) => c.documentId === doc.id && c.dueAt <= Date.now()
          ).length;
          return (
            <button
              key={doc.id}
              type="button"
              onClick={() => {
                setActiveDocId(doc.id);
                setJumpSectionRef(undefined);
                setJumpDocTab(undefined);
                setView('documents');
                setMobileDrawerOpen(false);
              }}
              className={`w-full text-left rounded-lg px-3 py-2.5 transition-colors ${
                isActive
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold truncate">{doc.shortCode}</span>
                {docDue > 0 && (
                  <span
                    className={`text-[11px] font-mono tabular-nums shrink-0 ${
                      isActive
                        ? 'text-slate-300 dark:text-slate-600'
                        : 'text-blue-600 dark:text-blue-400'
                    }`}
                  >
                    {docDue} due
                  </span>
                )}
              </div>
              <div
                className={`text-[11px] truncate mt-0.5 ${
                  isActive
                    ? 'text-slate-300 dark:text-slate-600'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {doc.title}
              </div>
            </button>
          );
        })}

        {filteredSidebarDocs.length === 0 && (
          <p className="px-3 py-6 text-center text-xs text-slate-400">
            No matching documents.
          </p>
        )}
      </div>

      {/* Sidebar Utility Footer: Fix/OCR PDF + Alerts Quick Link + PWA Offline Install + Theme Toggle */}
      <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <button
          type="button"
          onClick={() => {
            setIngestInitialTab('ocr');
            setIngestOpen(true);
            setMobileDrawerOpen(false);
          }}
          className="w-full flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
        >
          <span className="inline-flex items-center gap-2">
            <ScanText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            Fix / OCR PDF
          </span>
          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
            Local
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            setDashboardTab('alerts');
            setView('dashboard');
            setMobileDrawerOpen(false);
          }}
          className={`w-full flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
            view === 'dashboard' && dashboardTab === 'alerts'
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <Bell className="w-3.5 h-3.5" />
            Alerts &amp; Triggers
          </span>
          <span
            className={`font-mono text-[11px] tabular-nums ${
              view === 'dashboard' && dashboardTab === 'alerts'
                ? 'text-slate-300 dark:text-slate-600'
                : unreadAlerts > 0
                  ? 'text-blue-600 dark:text-blue-400 font-semibold'
                  : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {unreadAlerts > 0
              ? `${unreadAlerts} unread`
              : `${alertRules.filter((r) => r.enabled).length} active`}
          </span>
        </button>
        <PWAInstallButton />
        {(['settings', 'faq'] as const).map((id) => {
          const meta = pageMeta(id);
          const Icon = meta.icon;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setView(id);
                setMobileDrawerOpen(false);
              }}
              className={`w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                view === id
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {meta.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setDarkMode((d) => !d)}
          className="w-full flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
        >
          <span>{darkMode ? 'Light Theme' : 'Dark Theme'}</span>
          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip bg-[#F8F9FB] dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0F141B]/95 backdrop-blur px-4 sm:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Open document library"
          >
            <Menu className="w-5 h-5" />
          </button>
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setView('documents');
            }}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            Framework Distiller
          </a>
        </div>

        {/* Zone 2: 5 Concise Single-Line Text Nav Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {navItems.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => goToPage(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-blue-600 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
                {item.id === 'recall' && dueCountTotal > 0 ? ` (${dueCountTotal})` : ''}
                {item.id === 'feeds' && securityFeeds.unread > 0 ? ` (${securityFeeds.unread})` : ''}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => {
              setIngestInitialTab('file');
              setIngestOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Document
          </button>
        </div>
      </header>

      {/* Main Workspace Shell */}
      <div className="flex-1 flex min-h-0">
        {/* Desktop Persistent Document Sidebar */}
        <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F141B]">
          <div className="sticky top-14 h-[calc(100vh-3.5rem)]">{renderSidebarContent()}</div>
        </aside>

        {/* Mobile Slide-Out Library Drawer */}
        {mobileDrawerOpen && (
          <div
            className="fixed inset-0 z-50 lg:hidden flex bg-black/50"
            onClick={() => setMobileDrawerOpen(false)}
          >
            <div
              className="w-72 max-w-[85vw] h-full bg-white dark:bg-[#0F141B] border-r border-slate-200 dark:border-slate-800 flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="font-display text-base font-semibold">Library</span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Close library drawer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0">{renderSidebarContent()}</div>
            </div>
          </div>
        )}

        {/* Active Viewport */}
        <main className="flex-1 min-w-0 pb-20 md:pb-8">
          {!hydrated ? (
            <div className="max-w-4xl mx-auto px-6 py-16 text-center text-sm text-slate-500">
              Loading offline workspace...
            </div>
          ) : view === 'feeds' ? (
            <FeedsView
            feeds={securityFeeds}
            isOnline={isOnline}
            solutions={cveSolutions}
            onSaveSolution={(s) => setCveSolutions((prev) => [s, ...prev.filter((x) => x.id !== s.id)])}
            onDeleteSolution={(id) => setCveSolutions((prev) => prev.filter((x) => x.id !== id))}
          />
          ) : view === 'settings' ? (
            <SettingsView
              pins={pins}
              onPinsChange={setPins}
              documents={documents}
              darkMode={darkMode}
              onDarkModeChange={setDarkMode}
              feeds={securityFeeds}
              onOpenFaq={() => setView('faq')}
            />
          ) : view === 'faq' ? (
            <FaqView />
          ) : view === 'documents' ? (
            activeDocument ? (
              <DocumentWorkbench
                document={activeDocument}
                allDocuments={documents}
                allNodes={nodes}
                docFlashcards={flashcards.filter((c) => c.documentId === activeDocument.id)}
                docQuizzes={quizzes.filter((q) => q.documentId === activeDocument.id)}
                isOnline={isOnline}
                initialSectionRef={jumpSectionRef}
                initialTab={jumpDocTab}
                onUpdateDocument={(updated) => {
                  const prevDoc = documents.find((d) => d.id === updated.id);
                  if (prevDoc) {
                    const prevAttained = (prevDoc.keyOutcomes ?? []).filter((o) => o.attained).length;
                    const nextAttained = (updated.keyOutcomes ?? []).filter((o) => o.attained).length;
                    const prevPracticed = (prevDoc.commands ?? []).filter((c) => c.practiced).length;
                    const nextPracticed = (updated.commands ?? []).filter((c) => c.practiced).length;
                    const prevAnswers = prevDoc.deepProcessing.challenges.filter((c) =>
                      (c.userAnswer || '').trim()
                    ).length;
                    const nextAnswers = updated.deepProcessing.challenges.filter((c) =>
                      (c.userAnswer || '').trim()
                    ).length;
                    const qaAdded = updated.qaHistory.length > prevDoc.qaHistory.length;

                    if (nextAttained > prevAttained || nextPracticed > prevPracticed || nextAnswers > prevAnswers) {
                      recordDailyStudyActivity({
                        activeSessions: 1,
                        readingMinutes: 5,
                        documentId: updated.id,
                      });
                    } else if (qaAdded) {
                      recordDailyStudyActivity({
                        readingMinutes: 3,
                        documentId: updated.id,
                      });
                    }
                  }
                  setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
                }}
                onRedistillResult={({ document, newNodes, newEdges, newFlashcards, newQuizzes }) => {
                  setDocuments((prev) => prev.map((d) => (d.id === document.id ? document : d)));
                  const oldNodeIds = new Set(
                    nodes.filter((n) => n.documentId === document.id).map((n) => n.id)
                  );
                  setNodes((prev) => [
                    ...prev.filter((n) => n.documentId !== document.id),
                    ...newNodes,
                  ]);
                  setEdges((prev) => [
                    ...prev.filter((e) => !oldNodeIds.has(e.source) && !oldNodeIds.has(e.target)),
                    ...newEdges,
                  ]);
                  setFlashcards((prev) => [...newFlashcards, ...prev]);
                  setQuizzes((prev) => [...newQuizzes, ...prev]);
                }}
                onAddFlashcards={(cards) => setFlashcards((prev) => [...cards, ...prev])}
                onAddQuizzes={(qs) => setQuizzes((prev) => [...qs, ...prev])}
                onOpenGraphForDoc={(docId) => {
                  setGraphScopeDocId(docId);
                  setGraphSelectedNodeId(undefined);
                  setView('graph');
                }}
                onOpenRecallForDoc={(docId) => {
                  setRecallScopeDocId(docId);
                  setView('recall');
                }}
                onOpenQuizForDoc={(docId) => {
                  setQuizScopeDocId(docId);
                  setView('quizzes');
                }}
                onOpenOtherBookPage={(bookId, pageNumber) => {
                  handleJumpToSource(bookId, `Page ${pageNumber}`, 'source');
                }}
                onDeleteDocument={handleDeleteDocument}
                onLogReadingMinutes={(minutes) =>
                  recordDailyStudyActivity({
                    readingMinutes: minutes,
                    documentId: activeDocument.id,
                  })
                }
              />
            ) : (
              <div className="max-w-xl mx-auto px-6 py-20 text-center space-y-4">
                <FileText className="w-8 h-8 mx-auto text-slate-400" />
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Your local library is empty
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Upload a PDF, DOCX, NIST OSCAL JSON, or Markdown specification to distill key points, mind maps, flashcards, and quizzes.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setIngestInitialTab('file');
                    setIngestOpen(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Plus className="w-4 h-4" />
                  Ingest First Document
                </button>
              </div>
            )
          ) : view === 'graph' ? (
            <KnowledgeGraphView
              documents={documents}
              nodes={nodes}
              edges={edges}
              initialDocumentId={graphScopeDocId}
              initialSelectedNodeId={graphSelectedNodeId}
              onAddNode={(node) => setNodes((prev) => [...prev, node])}
              onAddEdge={(edge) => setEdges((prev) => [...prev, edge])}
              onJumpToSource={handleJumpToSource}
            />
          ) : view === 'recall' ? (
            <RecallView
              documents={documents}
              flashcards={flashcards}
              initialDocumentId={recallScopeDocId}
              onUpdateCard={(updated) => {
                setFlashcards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
                recordDailyStudyActivity({
                  retrievalDrills: 1,
                  readingMinutes: 1,
                  documentId: updated.documentId,
                });
              }}
              onAddCard={(card) => setFlashcards((prev) => [card, ...prev])}
              onJumpToSource={handleJumpToSource}
            />
          ) : view === 'quizzes' ? (
            <QuizView
              documents={documents}
              quizzes={quizzes}
              mistakes={mistakes}
              initialDocumentId={quizScopeDocId}
              isOnline={isOnline}
              onRecordMistake={(m) => setMistakes((prev) => [m, ...prev])}
              onQuestionAnswered={(docId) =>
                recordDailyStudyActivity({
                  retrievalDrills: 1,
                  readingMinutes: 1,
                  documentId: docId,
                })
              }
              onConvertMistakeToCard={(mistakeId, card) => {
                setMistakes((prev) =>
                  prev.map((m) => (m.id === mistakeId ? { ...m, convertedToCard: true } : m))
                );
                setFlashcards((prev) => [card, ...prev]);
              }}
              onAddQuizzes={(qs) => setQuizzes((prev) => [...qs, ...prev])}
              onJumpToSource={handleJumpToSource}
            />
          ) : (
            <div className="max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
              {/* Dashboard / Coach / Alerts Sub-Navigation */}
              <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
                {[
                  { id: 'overview' as const, label: 'Learning Dashboard' },
                  { id: 'coach' as const, label: '5-Dimension Coach & Sprints' },
                  {
                    id: 'alerts' as const,
                    label:
                      unreadAlerts > 0
                        ? `Alerts & Triggers (${unreadAlerts})`
                        : 'Alerts & Triggers',
                  },
                ].map((tab) => {
                  const active = dashboardTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDashboardTab(tab.id)}
                      className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-blue-600 text-slate-900 dark:text-slate-100'
                          : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {dashboardTab === 'overview' ? (
                <LearningDashboardView
                  documents={documents}
                  nodes={nodes}
                  edges={edges}
                  flashcards={flashcards}
                  quizzes={quizzes}
                  mistakes={mistakes}
                  selfRegLogs={selfRegLogs}
                  distractionChains={distractionChains}
                  parkingLot={parkingLot}
                  dailyGoal={dailyGoal}
                  dailyStudyLogs={dailyStudyLogs}
                  diagnostic={diagnostic}
                  onUpdateDailyGoal={setDailyGoal}
                  onLogStudyActivity={recordDailyStudyActivity}
                  onOpenDocument={(docId) => {
                    setActiveDocId(docId);
                    setJumpSectionRef(undefined);
                    setView('documents');
                  }}
                  onOpenRecall={(docId) => {
                    setRecallScopeDocId(docId);
                    setView('recall');
                  }}
                  onOpenQuiz={(docId) => {
                    setQuizScopeDocId(docId);
                    setView('quizzes');
                  }}
                  onOpenGraph={(docId) => {
                    setGraphScopeDocId(docId);
                    setGraphSelectedNodeId(undefined);
                    setView('graph');
                  }}
                  onOpenCoachTab={() => setDashboardTab('coach')}
                />
              ) : dashboardTab === 'coach' ? (
                <MasteryCoachView
                  documents={documents}
                  nodes={nodes}
                  edges={edges}
                  flashcards={flashcards}
                  mistakes={mistakes}
                  selfRegLogs={selfRegLogs}
                  distractionChains={distractionChains}
                  parkingLot={parkingLot}
                  feynmanLogs={feynmanLogs}
                  isOnline={isOnline}
                  diagnostic={diagnostic}
                  onSaveDiagnostic={setDiagnostic}
                  onAddSelfRegLog={(entry) => {
                    setSelfRegLogs((prev) => [entry, ...prev]);
                    recordDailyStudyActivity({ activeSessions: 1, readingMinutes: 5 });
                  }}
                  onDeleteSelfRegLog={(id) =>
                    setSelfRegLogs((prev) => prev.filter((item) => item.id !== id))
                  }
                  onAddDistractionChain={(chain) =>
                    setDistractionChains((prev) => [chain, ...prev])
                  }
                  onDeleteDistractionChain={(id) =>
                    setDistractionChains((prev) => prev.filter((item) => item.id !== id))
                  }
                  onAddParkingLotItem={(item) => setParkingLot((prev) => [item, ...prev])}
                  onToggleParkingLotItem={(id) =>
                    setParkingLot((prev) =>
                      prev.map((item) =>
                        item.id === id ? { ...item, resolved: !item.resolved } : item
                      )
                    )
                  }
                  onDeleteParkingLotItem={(id) =>
                    setParkingLot((prev) => prev.filter((item) => item.id !== id))
                  }
                  onAddFeynmanLog={(entry) => {
                    setFeynmanLogs((prev) => [entry, ...prev]);
                    recordDailyStudyActivity({
                      retrievalDrills: 1,
                      activeSessions: 1,
                      readingMinutes: Math.max(1, Math.round(entry.durationSeconds / 60)),
                      documentId: entry.documentId,
                    });
                  }}
                  onDeleteFeynmanLog={(id) =>
                    setFeynmanLogs((prev) => prev.filter((item) => item.id !== id))
                  }
                  onExportBackup={handleExportBackup}
                  onImportBackup={handleImportBackup}
                />
              ) : (
                <AlertsTriggersView
                  documents={documents}
                  flashcards={flashcards}
                  mistakes={mistakes}
                  alertRules={alertRules}
                  notifications={notifications}
                  notificationPermission={notificationPermission}
                  onRequestPermission={handleRequestNotificationPermission}
                  onAddRule={(rule) => setAlertRules((prev) => [rule, ...prev])}
                  onToggleRule={(id) =>
                    setAlertRules((prev) =>
                      prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
                    )
                  }
                  onDeleteRule={(id) =>
                    setAlertRules((prev) => prev.filter((r) => r.id !== id))
                  }
                  onTestRule={handleTestAlertRule}
                  onMarkRead={(id) =>
                    setNotifications((prev) =>
                      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
                    )
                  }
                  onMarkAllRead={() =>
                    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                  }
                  onDeleteNotification={(id) =>
                    setNotifications((prev) => prev.filter((n) => n.id !== id))
                  }
                  onClearReadNotifications={() =>
                    setNotifications((prev) => prev.filter((n) => !n.read))
                  }
                  onExecuteNotificationAction={handleExecuteNotificationAction}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Android / Mobile Bottom Thumb Navigation (<= 56px, touches >= 44px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-14 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0F141B]/95 backdrop-blur flex"
      >
        {pins.map((id) => {
          const isDoc = id.startsWith('doc:');
          const doc = isDoc ? documents.find((d) => d.id === id.slice(4)) : undefined;
          if (isDoc && !doc) return null;
          const meta = isDoc ? null : pageMeta(id.slice(5) as PageId);
          const Icon = meta ? meta.icon : BookOpen;
          const label = doc ? doc.shortCode : meta!.shortLabel;
          const active = doc
            ? view === 'documents' && activeDocument?.id === doc.id
            : view === meta!.id && !(meta!.id === 'documents' && pins.includes(`doc:${activeDocument?.id ?? ''}`));
          return (
            <button
              key={id}
              type="button"
              onClick={() => (doc ? openDocument(doc.id) : goToPage(meta!.id))}
              title={doc ? doc.title : meta!.label}
              className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 px-0.5 text-[11px] font-medium transition-colors ${
                active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="max-w-full truncate">{label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-haspopup="dialog"
          className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            moreOpen ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Ellipsis className="w-4 h-4" />
          <span>More</span>
        </button>
      </nav>
      <MoreSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        pins={pins}
        onPinsChange={setPins}
        documents={documents}
        onOpenPage={(id) => {
          goToPage(id);
          setMoreOpen(false);
        }}
        onOpenDocument={(docId) => {
          openDocument(docId);
          setMoreOpen(false);
        }}
      />

      {/* Modals & Offline Banner */}
      <CommandSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        documents={documents}
        nodes={nodes}
        flashcards={flashcards}
        quizzes={quizzes}
        onSelect={handleSearchJump}
      />

      <IngestModal
        open={ingestOpen}
        initialTab={ingestInitialTab}
        onClose={() => setIngestOpen(false)}
        existingNodes={nodes}
        existingDocuments={documents}
        isOnline={isOnline}
        onIngestComplete={handleIngestComplete}
      />

      {/* In-App Alert Trigger Toast */}
      {activeToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 md:bottom-5 right-4 z-40 w-[calc(100vw-2rem)] max-w-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F141B] shadow-lg p-3.5 space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              {activeToast.severity === 'critical' ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                  <span className="text-red-700 dark:text-red-400">Critical Alert</span>
                </>
              ) : activeToast.severity === 'warning' ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="text-amber-700 dark:text-amber-400">Attention Needed</span>
                </>
              ) : (
                <>
                  <Info className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="text-blue-700 dark:text-blue-400">Study Trigger</span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActiveToast(null)}
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Dismiss alert"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
            {activeToast.title}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {activeToast.message}
          </p>
          <div className="pt-1 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => handleExecuteNotificationAction(activeToast)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              {activeToast.actionLabel ?? 'Open'}
              <ArrowRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveToast(null);
                setDashboardTab('alerts');
                setView('dashboard');
              }}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Manage Triggers
            </button>
          </div>
        </div>
      )}

      <SelectionListen />
      <OfflineIndicator />
    </div>
  );
}
