import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Download,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  WifiOff,
} from 'lucide-react';
import type {
  DiagnosticState,
  DistractionChain,
  FeynmanRecord,
  Flashcard,
  GraphEdge,
  GraphNode,
  LearningDimension,
  MistakeRecord,
  ParkingLotItem,
  SelfRegLog,
  StudyDocument,
} from '../types';
import { estimateRetentionPercent } from '../lib/sm2';
import { safeFetchJson } from '../lib/api';

const MAX_FEYNMAN_SECONDS = 180; // 3-minute Feynman voice memo ceiling

interface MasteryCoachViewProps {
  documents: StudyDocument[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  flashcards: Flashcard[];
  mistakes: MistakeRecord[];
  selfRegLogs: SelfRegLog[];
  distractionChains: DistractionChain[];
  parkingLot: ParkingLotItem[];
  feynmanLogs: FeynmanRecord[];
  isOnline: boolean;
  diagnostic: DiagnosticState | null;
  onSaveDiagnostic: (diag: DiagnosticState) => void;
  onAddSelfRegLog: (entry: SelfRegLog) => void;
  onDeleteSelfRegLog: (id: string) => void;
  onAddDistractionChain: (chain: DistractionChain) => void;
  onDeleteDistractionChain: (id: string) => void;
  onAddParkingLotItem: (item: ParkingLotItem) => void;
  onToggleParkingLotItem: (id: string) => void;
  onDeleteParkingLotItem: (id: string) => void;
  onAddFeynmanLog: (entry: FeynmanRecord) => void;
  onDeleteFeynmanLog: (id: string) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => Promise<void>;
}

const DIMENSION_INFO: Record<
  LearningDimension,
  { title: string; question: string; lowHint: string; highHint: string; prescription: string }
> = {
  processing: {
    title: '1. Deep Processing',
    question:
      'When reading a dense NIST standard or protocol spec, do you actively compare, contrast, and fit concepts into a bigger schema rather than re-reading to memorize?',
    lowHint: 'Mostly isolated re-reading',
    highHint: 'Habitual schema integration',
    prescription:
      'Build your Isolated vs. Integrated radar. After every section, ask: "How does this compare to another control/protocol I know?" Link it in Knowledge Map before making flashcards.',
  },
  self_regulation: {
    title: '2. Self-Regulation',
    question:
      'Do you consistently notice cues of shallow study (Cue), monitor your comprehension honestly (Monitor), and deliberately tweak your method (Adjust)?',
    lowHint: 'Fixed study habits by default',
    highHint: 'Active Cue → Monitor → Adjust loop',
    prescription:
      'Beware the Misinterpreted Effort Hypothesis: deeper techniques feel harder at first because they work. Log one Cue → Adjust cycle below after each study block.',
  },
  mindset: {
    title: '3. Growth Mindset',
    question:
      'When trying a hard protocol or new learning method, do you jump in quickly to make your "First Mistake" rather than over-consuming info to avoid errors?',
    lowHint: 'Over-research / fear of mistakes',
    highHint: 'Excited to test & iterate',
    prescription:
      'Respect the Inverted-U of information: once you know enough to attempt your first recall or scenario challenge, stop reading and test yourself immediately.',
  },
  retrieval: {
    title: '4. Interleaved Retrieval',
    question:
      'Do you practice recalling knowledge the way you actually use it (cross-framework scenarios & interleaving) instead of isolated definition flashcards?',
    lowHint: 'Rare or isolated rote recall',
    highHint: 'Spaced, interleaved & scenario-based',
    prescription:
      'Practice how you play. Keep Interleaving turned ON in Recall and favor Integrated and Scenario cards so your memory stays fluent under pressure.',
  },
  self_management: {
    title: '5. Self-Management',
    question:
      'Can you sit down at your scheduled block, protect your attention from distractions, and execute prioritized deep study consistently?',
    lowHint: 'Frequent distraction / schedule drift',
    highHint: 'Protected deep focus blocks',
    prescription:
      'Stop using vague labels like "I procrastinate." Isolate the exact behavioral chain below (trigger → action → distraction) and commit to one concrete environmental intervention.',
  },
};

const DIMENSION_ORDER: LearningDimension[] = [
  'processing',
  'self_regulation',
  'mindset',
  'retrieval',
  'self_management',
];

export const MasteryCoachView: React.FC<MasteryCoachViewProps> = ({
  documents,
  nodes,
  edges,
  flashcards,
  mistakes,
  selfRegLogs,
  distractionChains,
  parkingLot,
  feynmanLogs,
  isOnline,
  diagnostic,
  onSaveDiagnostic,
  onAddSelfRegLog,
  onDeleteSelfRegLog,
  onAddDistractionChain,
  onDeleteDistractionChain,
  onAddParkingLotItem,
  onToggleParkingLotItem,
  onDeleteParkingLotItem,
  onAddFeynmanLog,
  onDeleteFeynmanLog,
  onExportBackup,
  onImportBackup,
}) => {
  const [scores, setScores] = useState<Record<LearningDimension, number>>(
    diagnostic?.scores ?? {
      processing: 3,
      self_regulation: 3,
      mindset: 3,
      retrieval: 3,
      self_management: 3,
    }
  );
  const [editingDiag, setEditingDiag] = useState(!diagnostic);

  // Self-Reg form
  const [cue, setCue] = useState('');
  const [monitoringNote, setMonitoringNote] = useState('');
  const [adjustment, setAdjustment] = useState('');

  // Distraction chain form
  const [triggerChain, setTriggerChain] = useState('');
  const [intervention, setIntervention] = useState('');
  const [commitment, setCommitment] = useState('');

  // Rabbit-Hole Parking Lot form
  const [parkTerm, setParkTerm] = useState('');
  const [parkNote, setParkNote] = useState('');

  // Mission Sprint Timer (Dimension 5)
  const [sprintQuestion, setSprintQuestion] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(25);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  // 3-Minute Feynman Voice Studio state
  const [feynmanTopic, setFeynmanTopic] = useState('');
  const [feynmanDocId, setFeynmanDocId] = useState<string>(documents[0]?.id ?? '');
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused' | 'recorded'>('idle');
  const [feynmanSeconds, setFeynmanSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [feynmanError, setFeynmanError] = useState<string | null>(null);
  const [expandedTranscriptIds, setExpandedTranscriptIds] = useState<Record<string, boolean>>({});

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafLevelRef = useRef<number | null>(null);
  const feynmanSecondsRef = useRef(0);

  // Backup import feedback
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);

  const stopAudioMeter = useCallback(() => {
    if (rafLevelRef.current !== null) {
      window.cancelAnimationFrame(rafLevelRef.current);
      rafLevelRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const stopMediaTracks = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    stopAudioMeter();
  }, [stopAudioMeter]);

  const stopFeynmanRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        stopMediaTracks();
      }
    } else {
      stopMediaTracks();
    }
  }, [stopMediaTracks]);

  // Cleanup microphone & object URLs on unmount
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore cleanup stop errors
        }
      }
      stopMediaTracks();
    };
  }, [stopMediaTracks]);

  useEffect(() => {
    return () => {
      if (recordedAudioUrl) {
        URL.revokeObjectURL(recordedAudioUrl);
      }
    };
  }, [recordedAudioUrl]);

  // 3-minute recording countdown & auto-stop at 180s
  useEffect(() => {
    if (recordingState !== 'recording') return;
    const id = window.setInterval(() => {
      setFeynmanSeconds((prev) => {
        const next = prev + 1;
        feynmanSecondsRef.current = next;
        if (next >= MAX_FEYNMAN_SECONDS) {
          stopFeynmanRecording();
          return MAX_FEYNMAN_SECONDS;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [recordingState, stopFeynmanRecording]);

  const handleStartFeynmanRecording = async () => {
    setFeynmanError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setFeynmanError('Microphone recording is not supported in this browser environment.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setFeynmanError('Audio MediaRecorder API is unavailable in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const candidateTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const supportedMime = candidateTypes.find(
        (type) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(type)
      );

      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      if (recordedAudioUrl) {
        URL.revokeObjectURL(recordedAudioUrl);
        setRecordedAudioUrl(null);
      }
      setRecordedBlob(null);
      setFeynmanSeconds(0);
      feynmanSecondsRef.current = 0;

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalType = recorder.mimeType || supportedMime || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: finalType });
        stopMediaTracks();
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          setRecordedBlob(blob);
          setRecordedAudioUrl(url);
          setRecordingState('recorded');
        } else {
          setRecordingState('idle');
          setFeynmanError('Recording was empty. Speak into your microphone and try again.');
        }
      };

      recorder.onerror = () => {
        stopMediaTracks();
        setRecordingState('idle');
        setFeynmanError('Microphone capture was interrupted. Please try recording again.');
      };

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setRecordingState('recording');

      // Subtle live input level meter
      try {
        const AudioContextCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioContextCtor) {
          const ctx = new AudioContextCtor();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          audioCtxRef.current = ctx;
          const samples = new Uint8Array(analyser.frequencyBinCount);
          const tickLevel = () => {
            if (!audioCtxRef.current) return;
            analyser.getByteTimeDomainData(samples);
            let sum = 0;
            for (let i = 0; i < samples.length; i++) {
              const v = (samples[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / samples.length);
            setAudioLevel(Math.min(100, Math.round(rms * 280)));
            rafLevelRef.current = window.requestAnimationFrame(tickLevel);
          };
          tickLevel();
        }
      } catch {
        // Skip level meter cleanly if Web Audio API is restricted
      }
    } catch (err) {
      stopMediaTracks();
      const domErr = err as { name?: string; message?: string };
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
        setFeynmanError(
          'Microphone permission was denied. Allow microphone access in your browser site settings and retry.'
        );
      } else if (domErr?.name === 'NotFoundError') {
        setFeynmanError('No microphone device was found. Connect a microphone and try again.');
      } else {
        setFeynmanError(domErr?.message || 'Unable to start microphone recording.');
      }
    }
  };

  const handleTogglePauseRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    if (recordingState === 'recording' && recorder.state === 'recording') {
      recorder.pause();
      setRecordingState('paused');
    } else if (recordingState === 'paused' && recorder.state === 'paused') {
      recorder.resume();
      setRecordingState('recording');
    }
  };

  const handleDiscardRecording = () => {
    if (recordedAudioUrl) {
      URL.revokeObjectURL(recordedAudioUrl);
    }
    setRecordedAudioUrl(null);
    setRecordedBlob(null);
    setFeynmanSeconds(0);
    feynmanSecondsRef.current = 0;
    setRecordingState('idle');
    setFeynmanError(null);
  };

  const handleTranscribeFeynman = async () => {
    if (!recordedBlob) return;
    if (!isOnline) {
      setFeynmanError('You are currently offline. Reconnect to transcribe and summarize with Gemini.');
      return;
    }

    const linkedDoc = documents.find((d) => d.id === feynmanDocId);
    const resolvedTopic =
      feynmanTopic.trim() ||
      (linkedDoc ? `${linkedDoc.shortCode}: ${linkedDoc.title}` : 'Cybersecurity Protocol / Concept');

    setTranscribing(true);
    setFeynmanError(null);

    try {
      const ext = recordedBlob.type.includes('mp4')
        ? 'm4a'
        : recordedBlob.type.includes('ogg')
          ? 'ogg'
          : 'webm';
      const formData = new FormData();
      formData.append('audio', recordedBlob, `feynman-explanation.${ext}`);
      formData.append('topic', resolvedTopic);
      if (linkedDoc) {
        formData.append('documentTitle', `${linkedDoc.shortCode} — ${linkedDoc.title}`);
      }
      formData.append('durationSeconds', String(Math.max(1, feynmanSecondsRef.current || feynmanSeconds)));

      const result = await safeFetchJson<{
        transcript: string;
        summary: string;
        keyConceptsCovered: string[];
        clarityGaps: string[];
        analogyHighlight?: string;
        nextReviewPrompt: string;
      }>(
        '/api/feynman-transcribe',
        {
          method: 'POST',
          body: formData,
        },
        { timeoutMs: 110_000, retries: 1 }
      );

      const newRecord: FeynmanRecord = {
        id: `feynman-${Date.now()}`,
        topic: resolvedTopic,
        documentId: linkedDoc?.id,
        durationSeconds: Math.max(1, feynmanSecondsRef.current || feynmanSeconds),
        transcript: result.transcript,
        summary: result.summary,
        keyConceptsCovered: result.keyConceptsCovered ?? [],
        clarityGaps: result.clarityGaps ?? [],
        analogyHighlight: result.analogyHighlight || undefined,
        nextReviewPrompt: result.nextReviewPrompt,
        createdAt: Date.now(),
      };

      onAddFeynmanLog(newRecord);
      setFeynmanTopic('');
      handleDiscardRecording();
    } catch (err) {
      setFeynmanError(
        err instanceof Error ? err.message : 'Transcription failed. Please try again.'
      );
    } finally {
      setTranscribing(false);
    }
  };

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const metrics = useMemo(() => {
    const crossDocEdges = edges.filter((e) => {
      const s = nodes.find((n) => n.id === e.source);
      const t = nodes.find((n) => n.id === e.target);
      return s && t && s.documentId !== t.documentId;
    }).length;

    const integratedCards = flashcards.filter((c) => c.level !== 'isolated').length;
    const integratedPct = flashcards.length
      ? Math.round((integratedCards / flashcards.length) * 100)
      : 0;

    const reviewedCards = flashcards.filter((c) => c.repetitions > 0);
    const avgStability = reviewedCards.length
      ? Math.round(
          reviewedCards.reduce((sum, c) => sum + estimateRetentionPercent(c), 0) /
            reviewedCards.length
        )
      : 0;

    const completedChallenges = documents.reduce(
      (sum, d) =>
        sum + d.deepProcessing.challenges.filter((c) => (c.userAnswer || '').trim().length > 0).length,
      0
    );

    return {
      crossDocEdges,
      integratedPct,
      avgStability,
      reviewedCount: reviewedCards.length,
      completedChallenges,
      convertedMistakes: mistakes.filter((m) => m.convertedToCard).length,
    };
  }, [documents, nodes, edges, flashcards, mistakes]);

  const handleSaveDiagnostic = (e: React.FormEvent) => {
    e.preventDefault();
    let lowestKey: LearningDimension = 'mindset';
    let lowestVal = 6;
    for (const key of DIMENSION_ORDER) {
      if (scores[key] < lowestVal) {
        lowestVal = scores[key];
        lowestKey = key;
      }
    }
    onSaveDiagnostic({
      scores,
      primaryLimiter: lowestKey,
      completedAt: Date.now(),
    });
    setEditingDiag(false);
  };

  const handleAddSelfReg = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cue.trim() || !adjustment.trim()) return;
    onAddSelfRegLog({
      id: `sr-${Date.now()}`,
      cue: cue.trim(),
      monitoringNote: monitoringNote.trim() || 'Caught during active review.',
      adjustment: adjustment.trim(),
      createdAt: Date.now(),
    });
    setCue('');
    setMonitoringNote('');
    setAdjustment('');
  };

  const handleAddChain = (e: React.FormEvent) => {
    e.preventDefault();
    if (!triggerChain.trim() || !intervention.trim()) return;
    onAddDistractionChain({
      id: `dc-${Date.now()}`,
      triggerChain: triggerChain.trim(),
      intervention: intervention.trim(),
      commitment: commitment.trim() || 'Execute intervention before every study block.',
      active: true,
      createdAt: Date.now(),
    });
    setTriggerChain('');
    setIntervention('');
    setCommitment('');
  };

  const handleAddParkingItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parkTerm.trim()) return;
    onAddParkingLotItem({
      id: `pl-${Date.now()}`,
      term: parkTerm.trim(),
      note: parkNote.trim() || undefined,
      resolved: false,
      createdAt: Date.now(),
    });
    setParkTerm('');
    setParkNote('');
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            5-Dimension Learning Mastery
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Diagnose your primary rate limiter across Deep Processing, Self-Regulation, Mindset, Retrieval, and Self-Management.
          </p>
        </div>

        {/* Cross-Device Windows <-> Android Backup Controls */}
        <div className="flex items-center gap-2">
          <input
            ref={backupInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                await onImportBackup(file);
                setBackupMessage(`Imported library backup from ${file.name}.`);
              } catch (err) {
                setBackupMessage(
                  err instanceof Error ? err.message : 'Invalid backup file.'
                );
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={onExportBackup}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Library JSON
          </button>
          <button
            type="button"
            onClick={() => backupInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Backup
          </button>
        </div>
      </div>

      {backupMessage && (
        <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/30 px-4 py-2.5 text-xs text-blue-900 dark:text-blue-200">
          {backupMessage}
        </div>
      )}

      {/* Grounded Real Progress Row (4 Columns) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Schema Cross-Links</div>
          <div className="mt-1 text-2xl font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.crossDocEdges}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {nodes.length} nodes · {edges.length} edges
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Integrated Card Share</div>
          <div className="mt-1 text-2xl font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.integratedPct}%
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {flashcards.length} active recall cards
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Reviewed Memory Stability</div>
          <div className="mt-1 text-2xl font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.reviewedCount > 0 ? `${metrics.avgStability}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {metrics.reviewedCount} cards scheduled
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Deep Syntheses & Repairs</div>
          <div className="mt-1 text-2xl font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.completedChallenges + metrics.convertedMistakes}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {metrics.completedChallenges} written · {metrics.convertedMistakes} repairs
          </div>
        </div>
      </div>

      {/* 3-Minute Feynman Voice Studio (Dimension 4: Closed-Book Retrieval) */}
      <section
        aria-label="3-Minute Feynman Voice Studio"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Mic className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                3-Minute Feynman Voice Studio
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Close your notes and explain a protocol or framework out loud for up to 3 minutes. Gemini transcribes it into a structured text summary and flags clarity gaps.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {feynmanLogs.length} saved {feynmanLogs.length === 1 ? 'review' : 'reviews'}
          </span>
        </div>

        <div className="p-6 space-y-5">
          {/* Topic & Document Scope Controls */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-7 space-y-1">
              <label
                htmlFor="feynman-topic-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Topic to Explain (Closed-Book)
              </label>
              <input
                id="feynman-topic-input"
                type="text"
                value={feynmanTopic}
                onChange={(e) => setFeynmanTopic(e.target.value)}
                disabled={recordingState === 'recording' || recordingState === 'paused' || transcribing}
                placeholder="e.g., How TLS 1.3 1-RTT handshake enforces forward secrecy vs. TLS 1.2"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600 disabled:opacity-60"
              />
            </div>

            <div className="md:col-span-5 space-y-1">
              <label
                htmlFor="feynman-doc-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Linked Document (Optional)
              </label>
              <select
                id="feynman-doc-select"
                value={feynmanDocId}
                onChange={(e) => setFeynmanDocId(e.target.value)}
                disabled={recordingState === 'recording' || recordingState === 'paused' || transcribing}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600 disabled:opacity-60"
              >
                <option value="">General Cybersecurity Topic</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.shortCode} — {doc.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Recorder Control Strip */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-3xl font-mono font-semibold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
                    {formatTimer(feynmanSeconds)}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    / 03:00 ({formatTimer(Math.max(0, MAX_FEYNMAN_SECONDS - feynmanSeconds))} left)
                  </span>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {recordingState === 'recording'
                    ? 'Microphone active — explain without notes as if teaching a junior analyst.'
                    : recordingState === 'paused'
                      ? 'Recording paused — resume to continue or stop to review.'
                      : recordingState === 'recorded'
                        ? 'Recording captured — preview audio below or transcribe into a review summary.'
                        : 'Press Record to start a 3-minute voice explanation.'}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {recordingState === 'idle' && (
                  <button
                    type="button"
                    onClick={handleStartFeynmanRecording}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    Record 3-Min Explanation
                  </button>
                )}

                {(recordingState === 'recording' || recordingState === 'paused') && (
                  <>
                    <button
                      type="button"
                      onClick={handleTogglePauseRecording}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap"
                    >
                      {recordingState === 'recording' ? (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          Resume
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={stopFeynmanRecording}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
                    >
                      <Square className="w-3.5 h-3.5" />
                      Stop Recording
                    </button>
                  </>
                )}

                {recordingState === 'recorded' && (
                  <>
                    <button
                      type="button"
                      disabled={transcribing}
                      onClick={handleDiscardRecording}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Re-record
                    </button>
                    <button
                      type="button"
                      disabled={transcribing || !isOnline}
                      onClick={handleTranscribeFeynman}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      {transcribing ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Transcribing &amp; Summarizing...
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />
                          Transcribe &amp; Summarize
                        </>
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* 3-Minute Progress Bar + Live Mic Level */}
            <div className="space-y-2">
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    recordingState === 'recording'
                      ? 'bg-red-600 dark:bg-red-500'
                      : 'bg-blue-600 dark:bg-blue-500'
                  }`}
                  style={{ width: `${Math.min(100, (feynmanSeconds / MAX_FEYNMAN_SECONDS) * 100)}%` }}
                />
              </div>

              {recordingState === 'recording' && (
                <div className="flex items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-700 dark:text-slate-300 shrink-0">
                    Input Level
                  </span>
                  <div className="h-1.5 flex-1 max-w-[200px] rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-75"
                      style={{ width: `${Math.max(4, audioLevel)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Audio Playback Preview */}
            {recordedAudioUrl && recordingState === 'recorded' && (
              <div className="pt-1">
                <audio controls src={recordedAudioUrl} className="w-full h-10" />
              </div>
            )}

            {!isOnline && recordingState === 'recorded' && (
              <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                Offline right now — reconnect to transcribe and summarize this clip with Gemini.
              </div>
            )}

            {feynmanError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-800 dark:text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{feynmanError}</span>
              </div>
            )}
          </div>

          {/* Saved Feynman Summaries Archive */}
          {feynmanLogs.length > 0 && (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Saved Feynman Summaries for Review
                </h3>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Stored offline in IndexedDB
                </span>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                {feynmanLogs.map((item) => {
                  const linkedDoc = documents.find((d) => d.id === item.documentId);
                  const transcriptOpen = !!expandedTranscriptIds[item.id];
                  const dateLabel = new Date(item.createdAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <article key={item.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {item.topic}
                          </h4>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {dateLabel} · {formatTimer(item.durationSeconds)}
                            {linkedDoc ? ` · ${linkedDoc.shortCode}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteFeynmanLog(item.id)}
                          className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                          aria-label={`Delete Feynman review for ${item.topic}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {item.summary}
                      </p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 text-xs">
                        {item.keyConceptsCovered.length > 0 && (
                          <div className="space-y-1">
                            <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                              Articulated Clearly
                            </div>
                            <ul className="space-y-1 text-slate-600 dark:text-slate-400 list-disc pl-4">
                              {item.keyConceptsCovered.map((concept, idx) => (
                                <li key={idx}>{concept}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {item.clarityGaps.length > 0 && (
                          <div className="space-y-1">
                            <div className="font-semibold text-amber-700 dark:text-amber-400">
                              Clarity Gaps to Tighten
                            </div>
                            <ul className="space-y-1 text-slate-600 dark:text-slate-400 list-disc pl-4">
                              {item.clarityGaps.map((gap, idx) => (
                                <li key={idx}>{gap}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>

                      {(item.analogyHighlight || item.nextReviewPrompt) && (
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                          {item.analogyHighlight && (
                            <div>
                              <strong className="text-slate-800 dark:text-slate-200">
                                Mental Model:
                              </strong>{' '}
                              {item.analogyHighlight}
                            </div>
                          )}
                          <div>
                            <strong className="text-slate-800 dark:text-slate-200">
                              Next Review Prompt:
                            </strong>{' '}
                            {item.nextReviewPrompt}
                          </div>
                        </div>
                      )}

                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTranscriptIds((prev) => ({
                              ...prev,
                              [item.id]: !prev[item.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {transcriptOpen ? (
                            <>
                              <ChevronUp className="w-3.5 h-3.5" />
                              Hide Full Transcript
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3.5 h-3.5" />
                              View Full Transcript
                            </>
                          )}
                        </button>

                        {transcriptOpen && (
                          <div className="mt-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                            {item.transcript}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Rate Limiter Diagnostic */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Rate-Limiter Diagnostic (5 Core Dimensions)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Identify the single bottleneck holding back your comprehension speed and retention.
            </p>
          </div>
          {diagnostic && !editingDiag && (
            <button
              type="button"
              onClick={() => setEditingDiag(true)}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Retake Diagnostic
            </button>
          )}
        </div>

        {editingDiag ? (
          <form onSubmit={handleSaveDiagnostic} className="space-y-5">
            {DIMENSION_ORDER.map((dim) => {
              const info = DIMENSION_INFO[dim];
              return (
                <div
                  key={dim}
                  className="pb-4 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 last:pb-0 space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {info.title}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-blue-400">
                      Score: {scores[dim]} / 5
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {info.question}
                  </p>
                  <div className="flex items-center gap-3 pt-1">
                    <span className="text-[11px] text-slate-400 w-32 shrink-0">{info.lowHint}</span>
                    <input
                      type="range"
                      min={1}
                      max={5}
                      step={1}
                      value={scores[dim]}
                      onChange={(e) =>
                        setScores((prev) => ({ ...prev, [dim]: Number(e.target.value) }))
                      }
                      aria-label={`${info.title} score`}
                      className="flex-1 accent-blue-600"
                    />
                    <span className="text-[11px] text-slate-400 w-32 text-right shrink-0">
                      {info.highHint}
                    </span>
                  </div>
                </div>
              );
            })}
            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Diagnose Primary Rate Limiter
              </button>
            </div>
          </form>
        ) : diagnostic ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              {DIMENSION_ORDER.map((dim) => {
                const isLimiter = diagnostic.primaryLimiter === dim;
                const val = diagnostic.scores[dim];
                return (
                  <div
                    key={dim}
                    className={`rounded-lg border p-3.5 ${
                      isLimiter
                        ? 'border-amber-400 dark:border-amber-600 bg-amber-50/50 dark:bg-amber-950/30'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {DIMENSION_INFO[dim].title.replace(/^\d+\.\s*/, '')}
                    </div>
                    <div className="mt-1.5 text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {val} / 5
                    </div>
                    {isLimiter && (
                      <div className="mt-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                        Primary Limiter
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Actionable Focus: {DIMENSION_INFO[diagnostic.primaryLimiter].title}
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {DIMENSION_INFO[diagnostic.primaryLimiter].prescription}
              </p>
            </div>
          </div>
        ) : null}
      </section>

      {/* Two-Column Operational Tools: Self-Regulation Loop + Self-Management Focus & Distraction Isolator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Dimension 2: Self-Regulation (Cue -> Monitor -> Adjust) */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Self-Regulation Log (Cue → Monitor → Adjust)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Upgrade your study techniques iteratively instead of repeating passive habits.
            </p>
          </div>

          <form onSubmit={handleAddSelfReg} className="space-y-3">
            <input
              type="text"
              required
              value={cue}
              onChange={(e) => setCue(e.target.value)}
              placeholder="Cue: What signaled shallow or isolated study?"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={monitoringNote}
              onChange={(e) => setMonitoringNote(e.target.value)}
              placeholder="Monitor: What mental habit was happening?"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              required
              value={adjustment}
              onChange={(e) => setAdjustment(e.target.value)}
              placeholder="Adjust: Concrete technique tweak for next block..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3.5 py-2 text-xs font-semibold hover:opacity-90"
            >
              <Plus className="w-3.5 h-3.5" />
              Log Adjustment
            </button>
          </form>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 pt-2">
            {selfRegLogs.map((log) => (
              <div key={log.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="text-slate-800 dark:text-slate-200">
                    <strong>Cue:</strong> {log.cue}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    <strong>Monitor:</strong> {log.monitoringNote}
                  </div>
                  <div className="text-blue-700 dark:text-blue-400">
                    <strong>Adjust:</strong> {log.adjustment}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteSelfRegLog(log.id)}
                  className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                  aria-label="Delete self-regulation entry"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Dimension 5: Deep Focus Timer + Distraction Chain Isolator */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 space-y-6">
          {/* Mission Sprint Block Timer */}
          <div className="space-y-3 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Mission Sprint Block
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Dimension 5 · Single-question reading sprint
                </p>
              </div>
              <div className="flex items-center gap-1">
                {[15, 25, 45].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setTimerRunning(false);
                      setDurationMinutes(mins);
                      setSecondsLeft(mins * 60);
                    }}
                    className={`px-2.5 py-1 rounded text-xs font-mono tabular-nums ${
                      durationMinutes === mins
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </div>

            <input
              type="text"
              value={sprintQuestion}
              onChange={(e) => setSprintQuestion(e.target.value)}
              placeholder="Mission question for this sprint (e.g., What BTL2 telemetry proves SP 800-207 PEP enforcement?)"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />

            <div className="flex items-center justify-between gap-4 pt-1">
              <div className="text-4xl font-mono font-semibold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
                {formatTimer(secondsLeft)}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTimerRunning((r) => !r)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {timerRunning ? 'Pause' : 'Start Sprint'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTimerRunning(false);
                    setSecondsLeft(durationMinutes * 60);
                  }}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  aria-label="Reset timer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Rabbit-Hole Parking Lot */}
          <div className="space-y-3.5 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Rabbit-Hole Parking Lot
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Park unfamiliar RFCs, CVEs, or side terms mid-sprint so you stay locked on the chapter schema.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                {parkingLot.filter((p) => !p.resolved).length} open
              </span>
            </div>

            <form onSubmit={handleAddParkingItem} className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={parkTerm}
                  onChange={(e) => setParkTerm(e.target.value)}
                  placeholder="Term, RFC, or CVE to look up later..."
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3 py-2 text-xs font-semibold hover:opacity-90 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Park
                </button>
              </div>
              <input
                type="text"
                value={parkNote}
                onChange={(e) => setParkNote(e.target.value)}
                placeholder="Optional context (which chapter or audit question triggered it)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </form>

            {parkingLot.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {parkingLot.map((item) => (
                  <div
                    key={item.id}
                    className="py-2.5 flex items-start justify-between gap-3 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleParkingLotItem(item.id)}
                      className="flex items-start gap-2.5 text-left min-w-0 flex-1"
                    >
                      {item.resolved ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <Circle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div
                          className={`font-medium ${
                            item.resolved
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {item.term}
                        </div>
                        {item.note && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {item.note}
                          </div>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteParkingLotItem(item.id)}
                      className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                      aria-label="Remove parked item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Distraction Chain Isolator */}
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Distraction Chain Isolator
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Break vague labels ("I procrastinate") into the exact behavioral chain and commit to removing the trigger.
              </p>
            </div>

            <form onSubmit={handleAddChain} className="space-y-2.5">
              <input
                type="text"
                required
                value={triggerChain}
                onChange={(e) => setTriggerChain(e.target.value)}
                placeholder="Exact chain: Sit down → see phone → open feed → lose 40 min"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                required
                value={intervention}
                onChange={(e) => setIntervention(e.target.value)}
                placeholder="Intervention: Leave phone in other room / enable site blocker"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={commitment}
                onChange={(e) => setCommitment(e.target.value)}
                placeholder="Commitment: Non-negotiable rule before next study session"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700"
              >
                <Plus className="w-3.5 h-3.5" />
                Isolate & Commit
              </button>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {distractionChains.map((dc) => (
                <div key={dc.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="text-slate-800 dark:text-slate-200">
                      <strong>Chain:</strong> {dc.triggerChain}
                    </div>
                    <div className="text-emerald-700 dark:text-emerald-400">
                      <strong>Intervention:</strong> {dc.intervention}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">
                      <strong>Commitment:</strong> {dc.commitment}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteDistractionChain(dc.id)}
                    className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                    aria-label="Remove distraction chain"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
