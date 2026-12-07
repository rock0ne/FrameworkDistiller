import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  Circle,
  Code2,
  Copy,
  Download,
  ExternalLink,
  HelpCircle,
  Layers,
  Loader2,
  MessageSquare,
  Network,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Target,
  Terminal,
  Trash2,
} from 'lucide-react';
import { BookDigestView } from './BookDigestView';
import { ListenButton } from './ListenButton';
import { EmbeddedLabIde } from './EmbeddedLabIde';
import { DocumentReaderView } from './DocumentReaderView';
import { extractOfflineHandsOnCommands } from '../lib/localExtract';
import {
  runDigestFirstDistillation,
  runOfflineDigestFirstDistillation,
  syncDocumentFieldsFromDigest,
} from '../lib/distillationEngine';
import { LENS_META } from '../types';
import type {
  AnswerEvaluation,
  BookDigest,
  Flashcard,
  GraphNode,
  HandsOnCommand,
  QuizQuestion,
  StudyDocument,
  StudyLens,
} from '../types';
import { safeFetchJson, sampleSectionsForApi } from '../lib/api';

export type DocTab = 'summary' | 'commands' | 'ide' | 'deep' | 'source' | 'ask';

interface DocumentWorkbenchProps {
  document: StudyDocument;
  allDocuments: StudyDocument[];
  allNodes: GraphNode[];
  docFlashcards: Flashcard[];
  docQuizzes: QuizQuestion[];
  isOnline: boolean;
  initialSectionRef?: string;
  initialTab?: DocTab;
  onUpdateDocument: (updated: StudyDocument) => void;
  onRedistillResult: (payload: {
    document: StudyDocument;
    newNodes: GraphNode[];
    newEdges: Array<{
      id: string;
      source: string;
      target: string;
      relation: 'part_of' | 'implements' | 'mitigates' | 'depends_on' | 'contrasts_with' | 'maps_to';
      note?: string;
    }>;
    newFlashcards: Flashcard[];
    newQuizzes: QuizQuestion[];
  }) => void;
  onAddFlashcards: (cards: Flashcard[]) => void;
  onAddQuizzes: (questions: QuizQuestion[]) => void;
  onOpenGraphForDoc: (docId: string) => void;
  onOpenRecallForDoc: (docId: string) => void;
  onOpenQuizForDoc: (docId: string) => void;
  onOpenOtherBookPage?: (bookId: string, pageNumber: number) => void;
  onDeleteDocument: (docId: string) => void;
  onLogReadingMinutes?: (minutes: number) => void;
}

export const DocumentWorkbench: React.FC<DocumentWorkbenchProps> = ({
  document,
  allDocuments,
  allNodes,
  docFlashcards,
  docQuizzes,
  isOnline,
  initialSectionRef,
  initialTab,
  onUpdateDocument,
  onRedistillResult,
  onAddFlashcards,
  onAddQuizzes,
  onOpenGraphForDoc,
  onOpenRecallForDoc,
  onOpenQuizForDoc,
  onOpenOtherBookPage,
  onDeleteDocument,
  onLogReadingMinutes,
}) => {
  const [activeTab, setActiveTab] = useState<DocTab>(initialTab ?? 'summary');
  const [readerFullPage, setReaderFullPage] = useState(false);
  const [readerSectionRef, setReaderSectionRef] = useState<string | undefined>(initialSectionRef);
  const [questionInput, setQuestionInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [redistilling, setRedistilling] = useState(false);
  const [redistillStatus, setRedistillStatus] = useState<string | null>(null);
  const [generatingMore, setGeneratingMore] = useState<'flashcards' | 'quizzes' | null>(null);
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Hands-On Commands state
  const [copiedCmdId, setCopiedCmdId] = useState<string | null>(null);
  const [cmdShellFilter, setCmdShellFilter] = useState<string>('all');
  const [showAddCmdForm, setShowAddCmdForm] = useState(false);
  const [newCmdTitle, setNewCmdTitle] = useState('');
  const [newCmdText, setNewCmdText] = useState('');
  const [newCmdShell, setNewCmdShell] = useState('bash');
  const [newCmdContext, setNewCmdContext] = useState('');
  const [newCmdExpected, setNewCmdExpected] = useState('');
  const [newCmdSourceRef, setNewCmdSourceRef] = useState('');
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);
  const [ideCommand, setIdeCommand] = useState<HandsOnCommand | null>(null);

  useEffect(() => {
    setReaderFullPage(false);
    setReaderSectionRef(undefined);
    setActionError(null);
    setConfirmDelete(false);
    setCmdShellFilter('all');
    setShowAddCmdForm(false);
    setScanFeedback(null);
    const initialDrafts: Record<string, string> = {};
    for (const ch of document.deepProcessing.challenges) {
      if (ch.userAnswer) initialDrafts[ch.id] = ch.userAnswer;
    }
    setDraftAnswers(initialDrafts);
  }, [document.id]);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab, document.id]);

  useEffect(() => {
    if (initialSectionRef) {
      setReaderSectionRef(initialSectionRef);
      setActiveTab('source');
    }
  }, [initialSectionRef, document.sections]);

  const openReadingPage = (sectionRef?: string) => {
    if (sectionRef !== undefined) {
      setReaderSectionRef(sectionRef);
    }
    setActiveTab('source');
    setReaderFullPage(true);
  };

  const jumpToRef = (refLabel: string) => {
    openReadingPage(refLabel);
  };

  const handleLensChange = (newLens: StudyLens) => {
    onUpdateDocument({ ...document, lens: newLens, updatedAt: Date.now() });
  };

  const handleRedistill = async () => {
    setActionError(null);
    setRedistilling(true);
    setRedistillStatus(
      isOnline
        ? 'Stage 0 · Preparing chapters as distinct context units…'
        : 'Building chapter-by-chapter offline Book Digest…'
    );
    try {
      const otherNodes = allNodes.filter((n) => n.documentId !== document.id);
      const result = isOnline
        ? await runDigestFirstDistillation({
            existingDocument: document,
            docTitle: document.title,
            versionStr: document.version,
            publicationDate: document.publicationDate,
            sourceUrl: document.sourceUrl,
            format: document.format,
            sha256: document.sha256,
            charCount: document.charCount,
            lens: document.lens,
            sections: document.sections,
            existingNodes: otherNodes,
            otherDocuments: allDocuments,
            onProgress: (msg) => setRedistillStatus(msg),
          })
        : await runOfflineDigestFirstDistillation({
            existingDocument: document,
            docTitle: document.title,
            versionStr: document.version,
            publicationDate: document.publicationDate,
            sourceUrl: document.sourceUrl,
            format: document.format,
            sha256: document.sha256,
            lens: document.lens,
            sections: document.sections,
            existingNodes: otherNodes,
            otherDocuments: allDocuments,
            onProgress: (msg) => setRedistillStatus(msg),
          });

      onRedistillResult({
        document: result.document,
        newNodes: result.nodes,
        newEdges: result.edges,
        newFlashcards: result.flashcards,
        newQuizzes: result.quizzes,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Re-distillation failed.');
    } finally {
      setRedistilling(false);
      setRedistillStatus(null);
    }
  };

  const handleGenerateMore = async (mode: 'flashcards' | 'quizzes') => {
    if (!isOnline) {
      setActionError('Generating additional AI study items requires an internet connection.');
      return;
    }
    setActionError(null);
    setGeneratingMore(mode);
    try {
      const existingPrompts =
        mode === 'flashcards' ? docFlashcards.map((c) => c.front) : docQuizzes.map((q) => q.question);
      const sampled = sampleSectionsForApi(
        document.sections.map((s) => ({
          refLabel: s.refLabel,
          title: s.title,
          content: s.content,
        })),
        18000,
        14
      );
      const json = await safeFetchJson<{
        flashcards?: Array<{
          level: Flashcard['level'];
          front: string;
          back: string;
          schemaLink: string;
          sourceRef: string;
          sourceExcerpt: string;
        }>;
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
          mode,
          title: document.title,
          lens: document.lens,
          sections: sampled,
          existingPrompts,
        }),
      });

      const now = Date.now();
      if (mode === 'flashcards' && Array.isArray(json.flashcards)) {
        const created: Flashcard[] = json.flashcards.map(
          (fc: { level: Flashcard['level']; front: string; back: string; schemaLink: string; sourceRef: string; sourceExcerpt: string }, i: number) => ({
            id: `fc-${document.id}-${now}-${i}`,
            documentId: document.id,
            sourceRef: fc.sourceRef,
            lens: document.lens,
            level: fc.level,
            front: fc.front,
            back: fc.back,
            schemaLink: fc.schemaLink,
            sourceExcerpt: fc.sourceExcerpt,
            easeFactor: 2.5,
            intervalDays: 0,
            repetitions: 0,
            lapses: 0,
            dueAt: now,
            createdAt: now,
          })
        );
        onAddFlashcards(created);
      } else if (mode === 'quizzes' && Array.isArray(json.quizQuestions)) {
        const created: QuizQuestion[] = json.quizQuestions.map(
          (q: { level: QuizQuestion['level']; question: string; options: string[]; correctIndex: number; explanation: string; schemaTakeaway: string; sourceRef: string }, i: number) => ({
            id: `qz-${document.id}-${now}-${i}`,
            documentId: document.id,
            sourceRef: q.sourceRef,
            level: q.level,
            question: q.question,
            options: q.options.slice(0, 4),
            correctIndex: Math.max(0, Math.min(q.correctIndex, q.options.length - 1)),
            explanation: q.explanation,
            schemaTakeaway: q.schemaTakeaway,
          })
        );
        onAddQuizzes(created);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Generation error.');
    } finally {
      setGeneratingMore(null);
    }
  };

  const handleSaveChallengeLocal = (
    challengeId: string,
    selfRadar?: 'isolated' | 'transitional' | 'integrated',
    evaluation?: AnswerEvaluation
  ) => {
    const answer = (draftAnswers[challengeId] || '').trim();
    const updatedChallenges = document.deepProcessing.challenges.map((ch) =>
      ch.id === challengeId
        ? {
            ...ch,
            userAnswer: answer,
            selfRadar: selfRadar ?? ch.selfRadar,
            evaluation: evaluation ?? ch.evaluation,
            updatedAt: Date.now(),
          }
        : ch
    );
    onUpdateDocument({
      ...document,
      deepProcessing: { ...document.deepProcessing, challenges: updatedChallenges },
      updatedAt: Date.now(),
    });
  };

  const handleEvaluateChallenge = async (challengeId: string) => {
    const ch = document.deepProcessing.challenges.find((c) => c.id === challengeId);
    const answer = (draftAnswers[challengeId] || '').trim();
    if (!ch || answer.length < 12) {
      setActionError('Write at least a couple of sentences before requesting Deep Processing feedback.');
      return;
    }
    if (!isOnline) {
      setActionError('AI evaluation requires a network connection. Your answer is saved locally.');
      handleSaveChallengeLocal(challengeId);
      return;
    }
    setActionError(null);
    setEvaluatingId(challengeId);
    try {
      const sourceContext = document.sections
        .slice(0, 4)
        .map((s) => `[${s.refLabel}] ${s.content.slice(0, 900)}`)
        .join('\n\n');
      const json = await safeFetchJson<{ evaluation: AnswerEvaluation }>('/api/evaluate-answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentTitle: document.title,
          challengePrompt: ch.prompt,
          targetSchemaLinks: ch.targetSchemaLinks,
          userAnswer: answer,
          sourceContext,
        }),
      });
      handleSaveChallengeLocal(challengeId, json.evaluation.processingDepth, json.evaluation);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setEvaluatingId(null);
    }
  };

  const handleAskSource = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = questionInput.trim();
    if (!q) return;
    if (!isOnline) {
      setActionError('Ask Source requires an internet connection. Use Search (Ctrl+K) for offline lookup.');
      return;
    }
    setActionError(null);
    setAsking(true);
    try {
      const sampled = sampleSectionsForApi(
        document.sections.map((s) => ({
          refLabel: s.refLabel,
          title: s.title,
          content: s.content,
        })),
        16000,
        10,
        q
      );
      const json = await safeFetchJson<{ answer: string; citations?: string[] }>('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: document.title,
          question: q,
          lens: document.lens,
          sections: sampled,
        }),
      });

      const entry = {
        id: `qa-${Date.now()}`,
        question: q,
        answer: json.answer,
        citations: json.citations || [],
        lens: document.lens,
        createdAt: Date.now(),
      };
      onUpdateDocument({
        ...document,
        qaHistory: [entry, ...document.qaHistory],
        updatedAt: Date.now(),
      });
      setQuestionInput('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Question failed.');
    } finally {
      setAsking(false);
    }
  };

  const handleToggleOutcome = (outcomeId: string) => {
    const outcomes = document.keyOutcomes ?? [];
    const updatedOutcomes = outcomes.map((ko) =>
      ko.id === outcomeId
        ? {
            ...ko,
            attained: !ko.attained,
            attainedAt: !ko.attained ? Date.now() : undefined,
          }
        : ko
    );
    onUpdateDocument({
      ...document,
      keyOutcomes: updatedOutcomes,
      updatedAt: Date.now(),
    });
  };

  const handleToggleCommandPracticed = (cmdId: string) => {
    const cmds = document.commands ?? [];
    const updated = cmds.map((c) =>
      c.id === cmdId
        ? { ...c, practiced: !c.practiced, practicedAt: !c.practiced ? Date.now() : undefined }
        : c
    );
    onUpdateDocument({ ...document, commands: updated, updatedAt: Date.now() });
  };

  const handleCopyCommand = async (cmdId: string, commandText: string) => {
    try {
      await navigator.clipboard.writeText(commandText);
      setCopiedCmdId(cmdId);
      window.setTimeout(() => {
        setCopiedCmdId((prev) => (prev === cmdId ? null : prev));
      }, 1800);
    } catch {
      setActionError('Clipboard copy was blocked by the browser. Select the command text manually to copy.');
    }
  };

  const handleAddCustomCommand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCmdTitle.trim() || !newCmdText.trim()) return;
    const now = Date.now();
    const created: HandsOnCommand = {
      id: `${document.id}-cmd-custom-${now}`,
      title: newCmdTitle.trim(),
      command: newCmdText.trim(),
      shell: newCmdShell.trim() || 'bash',
      context: newCmdContext.trim() || `Hands-on lab command added for ${document.shortCode}.`,
      expectedOutput: newCmdExpected.trim() || 'Verify command output matches expected lab state.',
      sourceRef: newCmdSourceRef.trim() || document.sections[0]?.refLabel || 'Custom Note',
      origin: 'extracted',
      practiced: false,
    };
    onUpdateDocument({
      ...document,
      commands: [created, ...(document.commands ?? [])],
      updatedAt: now,
    });
    setNewCmdTitle('');
    setNewCmdText('');
    setNewCmdContext('');
    setNewCmdExpected('');
    setNewCmdSourceRef('');
    setShowAddCmdForm(false);
  };

  const handleDeleteCommand = (cmdId: string) => {
    onUpdateDocument({
      ...document,
      commands: (document.commands ?? []).filter((c) => c.id !== cmdId),
      updatedAt: Date.now(),
    });
  };

  const handleScanLocalCommands = () => {
    const pulled = extractOfflineHandsOnCommands(document.sections, document.id);
    const existing = document.commands ?? [];
    const existingSigs = new Set(existing.map((c) => c.command.trim().toLowerCase()));
    const existingIds = new Set(existing.map((c) => c.id));
    const now = Date.now();
    const fresh = pulled
      .filter((p) => !existingSigs.has(p.command.trim().toLowerCase()))
      .map((p, idx) => ({
        ...p,
        id: existingIds.has(p.id) ? `${document.id}-cmd-scan-${now}-${idx + 1}` : p.id,
      }));
    if (fresh.length === 0) {
      setScanFeedback(
        'No additional literal CLI commands detected in the raw source text. Click "Re-Distill Lens" online for AI-assisted lab verification commands, or add one manually.'
      );
      return;
    }
    onUpdateDocument({
      ...document,
      commands: [...fresh, ...existing],
      updatedAt: now,
    });
    setScanFeedback(`Pulled ${fresh.length} hands-on ${fresh.length === 1 ? 'command' : 'commands'} with context from source sections.`);
  };

  const handleSaveDigest = (digest: BookDigest) => {
    onUpdateDocument(syncDocumentFieldsFromDigest(document, digest));
  };

  const handleExportMarkdown = () => {
    const vt = document.deepProcessing.verticalTranslation;
    const dg = document.digest;
    const fmtPages = (pages: number[]) =>
      pages && pages.length > 0 ? ` (${pages.map((p) => `p.${p}`).join(', ')})` : '';

    const md = [
      `# ${document.title}`,
      '',
      `- **Version:** ${document.version}`,
      `- **Format:** ${document.format.toUpperCase()}`,
      `- **SHA-256 Pin:** \`${document.sha256}\``,
      `- **Lens:** ${LENS_META[document.lens].label}`,
      document.sourceUrl ? `- **Official Source:** ${document.sourceUrl}` : '',
      '',
      ...(dg
        ? [
            '## TL;DR (30-Second Brief)',
            ...dg.tldr.lines.map((line, i) =>
              i === 0 ? `- ${line.text}${fmtPages(line.pages)}` : `${i}. ${line.text}${fmtPages(line.pages)}`
            ),
            `- **Start with:** ${dg.tldr.start_with.text}${fmtPages(dg.tldr.start_with.pages)}`,
            '',
            '## 1. The Point',
            `${dg.point.text}${fmtPages(dg.point.pages)}`,
            '',
            ...(dg.key_insights.length > 0
              ? [
                  '## Key Insights',
                  ...dg.key_insights.flatMap((ins, i) => [
                    `### ${i + 1}. ${ins.insight}${fmtPages(ins.pages)}`,
                    `- **Why it matters:** ${ins.why_it_matters}`,
                    `- **Apply it:** ${ins.apply_it}`,
                    '',
                  ]),
                ]
              : []),
            '## Summary',
            `${dg.summary.purpose.text}${fmtPages(dg.summary.purpose.pages)}`,
            '',
            ...dg.summary.approach.map(
              (part) => `**${part.part}:** ${part.text}${fmtPages(part.pages)}\n`
            ),
            `**What you can do after reading:** ${dg.summary.after_reading}`,
            '',
            ...(dg.summary.limits.length > 0
              ? [
                  '**Limits:**',
                  ...dg.summary.limits.map(
                    (lim) => `- ${lim.text}${lim.beyond_the_book ? ' *(Beyond the book)*' : ''}`
                  ),
                  '',
                ]
              : []),
            '## 2. Core Ideas',
            ...dg.core_ideas.map(
              (ci, i) => `${i + 1}. **${ci.claim}**${fmtPages(ci.pages)} — ${ci.reasoning}`
            ),
            '',
            ...(dg.details.length > 0
              ? [
                  '## 3. Essential Details',
                  ...dg.details.map(
                    (ed) =>
                      `- ${ed.text}${ed.exact ? ` (\`${ed.exact}\`)` : ''}${fmtPages(ed.pages)}`
                  ),
                  '',
                ]
              : []),
            ...(dg.do.length > 0
              ? [
                  '## 4. What to Do',
                  ...dg.do.map(
                    (act, i) =>
                      `${i + 1}. **${act.action}**${fmtPages(act.pages)} — _When it applies:_ ${act.when}`
                  ),
                  '',
                ]
              : []),
            ...(dg.watch_out.length > 0
              ? [
                  '## 5. Watch Out',
                  ...dg.watch_out.map((wo) => `- ${wo.text}${fmtPages(wo.pages)}`),
                  '',
                ]
              : []),
            ...(dg.chapter_map.length > 0
              ? [
                  '## 6. Chapter Map',
                  ...dg.chapter_map.map(
                    (cm) => `- **${cm.chapter}** (p.${cm.pages[0]}–${cm.pages[1]}): ${cm.line}`
                  ),
                  '',
                ]
              : []),
            ...(dg.beyond_the_book.length > 0
              ? [
                  '## 7. Beyond the Book',
                  ...dg.beyond_the_book.map((bb) => `- ${bb.text} _(Not in the book)_`),
                  '',
                ]
              : []),
          ]
        : [
            '## Source Overview',
            'Book Digest has not been built yet for this document. Open the Book Digest tab and click Build Book Digest to generate a chapter-verified digest.',
            '',
          ]),
      ...(document.keyOutcomes && document.keyOutcomes.length > 0
        ? [
            '## Key Outcomes After Reading',
            ...document.keyOutcomes.map(
              (ko) =>
                `- [${ko.attained ? 'x' : ' '}] ${ko.statement} _(${ko.sourceRef} — Verify: ${ko.verificationPrompt})_`
            ),
            '',
          ]
        : []),
      ...(document.commands && document.commands.length > 0
        ? [
            '## Hands-On Commands & Lab Reference',
            ...document.commands.flatMap((cmd) => [
              `### ${cmd.title} (${cmd.sourceRef})`,
              `**Context:** ${cmd.context}`,
              '```' + cmd.shell,
              cmd.command,
              '```',
              `**Expected Output:** ${cmd.expectedOutput}`,
              ...(cmd.caution ? [`**Caution:** ${cmd.caution}`] : []),
              '',
            ]),
          ]
        : []),
      '## Deep Processing Schema',
      document.deepProcessing.bigPictureSchema,
      '',
      ...(vt
        ? [
            '### 4-Layer Vertical Translation (CISA ↔ CISSP ↔ CySA+ ↔ BTL2)',
            `- **CISA (Governance & Assurance):** ${vt.cisaAssurance}`,
            `- **CISSP (Architecture & Risk):** ${vt.cisspArchitecture}`,
            `- **CySA+ (Detection & Threat Intel):** ${vt.cysaDetection}`,
            `- **BTL2 (Telemetry, DFIR & Adversary Tech):** ${vt.btl2Telemetry}`,
            `- **Author / Teacher Extraction (2-Min Model):** ${vt.teacherExtraction}`,
            '',
          ]
        : []),
      '### Comparisons',
      ...document.deepProcessing.comparisons.map(
        (c) => `- **${c.conceptA} vs. ${c.conceptB}**: ${c.criticalDifference} (Apply: ${c.whenToApply})`
      ),
      '',
      '### Analogies',
      ...document.deepProcessing.analogies.map(
        (a) => `- **${a.concept}**: ${a.analogy} _(Limit: ${a.breakdownLimit})_`
      ),
    ]
      .filter((line) => line !== undefined)
      .join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${document.shortCode.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-digest.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const dueCount = docFlashcards.filter((c) => c.dueAt <= Date.now()).length;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
      {/* Document Header */}
      <div className="space-y-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>{document.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono uppercase">{document.format}</span>
              <span aria-hidden="true">·</span>
              <span>{document.version}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums" title={`SHA-256: ${document.sha256}`}>
                sha256:{document.sha256.slice(0, 10)}
              </span>
              {document.sourceUrl && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={document.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Official Source
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </>
              )}
            </div>
            <h1 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {document.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 md:shrink-0">
            <button
              type="button"
              onClick={() => openReadingPage()}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              title="Open the full reading page with natural read-aloud, flags, and notes"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Read Document
            </button>
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export MD
            </button>
            <button
              type="button"
              disabled={redistilling}
              onClick={handleRedistill}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              title={
                isOnline
                  ? 'Rebuild chapter-by-chapter Book Digest (Point, Core Ideas, Details, Actions, Watch Outs) and update graph, flashcards & quiz'
                  : 'Rebuild chapter-by-chapter Book Digest locally offline'
              }
            >
              {redistilling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {isOnline ? 'Re-Distill Lens' : 'Re-Distill Offline'}
            </button>
            {confirmDelete ? (
              <button
                type="button"
                onClick={() => onDeleteDocument(document.id)}
                className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-medium text-white hover:bg-red-700 whitespace-nowrap shrink-0"
              >
                Confirm Delete
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-900/60"
                title="Remove document from local library"
                aria-label="Delete document"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {redistilling && redistillStatus && (
          <div className="flex items-center gap-2 rounded-lg border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-3.5 py-2 text-xs text-blue-800 dark:text-blue-200">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span className="truncate">{redistillStatus}</span>
          </div>
        )}

        {/* Lens Switcher + Quick Connected Actions */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
            {(Object.keys(LENS_META) as StudyLens[]).map((lensKey) => (
              <button
                key={lensKey}
                type="button"
                onClick={() => handleLensChange(lensKey)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  document.lens === lensKey
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {LENS_META[lensKey].shortLabel}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('commands')}
              className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap tabular-nums"
            >
              <Terminal className="w-3.5 h-3.5" />
              Commands ({document.commands?.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ide')}
              className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
            >
              <Code2 className="w-3.5 h-3.5" />
              Lab IDE
            </button>
            <button
              type="button"
              onClick={() => onOpenGraphForDoc(document.id)}
              className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
            >
              <Network className="w-3.5 h-3.5" />
              Mind Map
            </button>
            <button
              type="button"
              onClick={() => onOpenRecallForDoc(document.id)}
              className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap tabular-nums"
            >
              <Brain className="w-3.5 h-3.5" />
              Recall ({dueCount} due / {docFlashcards.length})
            </button>
            <button
              type="button"
              onClick={() => onOpenQuizForDoc(document.id)}
              className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap tabular-nums"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Quiz ({docQuizzes.length})
            </button>
          </div>
        </div>

        {actionError && (
          <div className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{actionError}</span>
          </div>
        )}
      </div>

      {/* Workbench Sub-navigation */}
      <div className="flex items-center gap-6 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {[
          { id: 'summary' as const, label: 'Book Digest', icon: Layers },
          {
            id: 'commands' as const,
            label: `Hands-On Commands (${document.commands?.length ?? 0})`,
            icon: Terminal,
          },
          { id: 'ide' as const, label: 'Lab IDE', icon: Code2 },
          { id: 'deep' as const, label: 'Deep Processing', icon: Brain },
          { id: 'source' as const, label: `Read Document (${document.sections.length})`, icon: BookOpen },
          { id: 'ask' as const, label: `Ask Source (${document.qaHistory.length})`, icon: MessageSquare },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`flex items-center gap-2 pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-blue-600 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: BOOK DIGEST (SPEC V2 + ADDENDUM) */}
      {activeTab === 'summary' && (
        <div className="space-y-10">
          <BookDigestView
            document={document}
            allDocuments={allDocuments}
            isOnline={isOnline}
            onSaveDigest={handleSaveDigest}
            onOpenPage={(pageNumber) => openReadingPage(`Page ${pageNumber}`)}
            onOpenOtherBookPage={onOpenOtherBookPage}
            onOpenFullReader={() => openReadingPage()}
          />

          {/* Key Outcomes & Study Drill Generators */}
          <div className="pt-8 border-t border-slate-200 dark:border-slate-800 space-y-8">
            {document.keyOutcomes && document.keyOutcomes.length > 0 && (
              <section className="space-y-4">
                {(() => {
                  const total = document.keyOutcomes.length;
                  const attained = document.keyOutcomes.filter((o) => o.attained).length;
                  const pct = total ? Math.round((attained / total) * 100) : 0;
                  return (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Target className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                            Key Outcomes After Reading
                          </h2>
                        </div>
                        <span className="ml-auto text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {attained} / {total} attained · {pct}%
                        </span>
                        <ListenButton />
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })()}

                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
                  {document.keyOutcomes.map((ko) => (
                    <div
                      key={ko.id}
                      className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => handleToggleOutcome(ko.id)}
                          className="mt-0.5 shrink-0 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                          aria-label={ko.attained ? 'Mark outcome as needs work' : 'Mark outcome as attained'}
                        >
                          {ko.attained ? (
                            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Circle className="w-5 h-5" />
                          )}
                        </button>
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-sm font-medium leading-snug text-slate-900 dark:text-slate-100">
                              {ko.statement}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            <strong className="font-medium text-slate-700 dark:text-slate-300">
                              Self-test:
                            </strong>{' '}
                            {ko.verificationPrompt}
                          </p>
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pl-8 sm:pl-0">
                        <button
                          type="button"
                          onClick={() => handleToggleOutcome(ko.id)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                            ko.attained
                              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                              : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {ko.attained ? 'Attained' : 'Needs Work'}
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToRef(ko.sourceRef)}
                          className="text-xs font-mono text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                        >
                          {ko.sourceRef} →
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Turn This Book Into Active Recall Drills
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Generate additional source-pinned flashcards or applied quiz questions for spaced repetition.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!!generatingMore || !isOnline}
                  onClick={() => handleGenerateMore('flashcards')}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  {generatingMore === 'flashcards' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  +5 Flashcards
                </button>
                <button
                  type="button"
                  disabled={!!generatingMore || !isOnline}
                  onClick={() => handleGenerateMore('quizzes')}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  {generatingMore === 'quizzes' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  +5 Quiz Questions
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: HANDS-ON COMMANDS & LABS */}
      {activeTab === 'commands' && (
        <div className="space-y-6">
          {(() => {
            const allCmds = document.commands ?? [];
            const practicedCount = allCmds.filter((c) => c.practiced).length;
            const practicedPct = allCmds.length
              ? Math.round((practicedCount / allCmds.length) * 100)
              : 0;
            const shells = Array.from(new Set(allCmds.map((c) => c.shell.toLowerCase())));
            const visibleCmds =
              cmdShellFilter === 'all'
                ? allCmds
                : allCmds.filter((c) => c.shell.toLowerCase() === cmdShellFilter);

            return (
              <>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        Hands-On Commands & Operational Context
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        CLI commands pulled from the source or mapped to lab verification, complete with why to run them and what signal to inspect.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleScanLocalCommands}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Search className="w-3.5 h-3.5" />
                        Scan Source
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddCmdForm((v) => !v)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3 py-1.5 text-xs font-semibold hover:opacity-90 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Command
                      </button>
                    </div>
                  </div>

                  {allCmds.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {practicedCount} / {allCmds.length} practiced in lab · {practicedPct}%
                        </span>
                        {shells.length > 1 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setCmdShellFilter('all')}
                              className={`px-2 py-0.5 rounded text-xs font-mono transition-colors ${
                                cmdShellFilter === 'all'
                                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              all
                            </button>
                            {shells.map((sh) => (
                              <button
                                key={sh}
                                type="button"
                                onClick={() => setCmdShellFilter(sh)}
                                className={`px-2 py-0.5 rounded text-xs font-mono transition-colors ${
                                  cmdShellFilter === sh
                                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {sh}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all duration-300"
                          style={{ width: `${practicedPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {scanFeedback && (
                    <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-3.5 py-2 text-xs text-blue-900 dark:text-blue-200">
                      {scanFeedback}
                    </div>
                  )}
                </div>

                {/* Add Custom Hands-On Command Form */}
                {showAddCmdForm && (
                  <form
                    onSubmit={handleAddCustomCommand}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-3"
                  >
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Save Hands-On Command with Context
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input
                        type="text"
                        required
                        value={newCmdTitle}
                        onChange={(e) => setNewCmdTitle(e.target.value)}
                        placeholder="Task title (e.g., Inspect TLS 1.3 cipher)"
                        className="sm:col-span-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={newCmdShell}
                        onChange={(e) => setNewCmdShell(e.target.value)}
                        placeholder="Shell/tool (bash, powershell, tshark, jq)"
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={newCmdSourceRef}
                        onChange={(e) => setNewCmdSourceRef(e.target.value)}
                        placeholder="Source ref (e.g., Page 12 / AU-2)"
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <textarea
                      rows={2}
                      required
                      value={newCmdText}
                      onChange={(e) => setNewCmdText(e.target.value)}
                      placeholder="Command (e.g., openssl s_client -connect <host>:443 -tls1_3 -brief)"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-950 text-emerald-300 px-3 py-2 text-xs font-mono"
                    />
                    <input
                      type="text"
                      value={newCmdContext}
                      onChange={(e) => setNewCmdContext(e.target.value)}
                      placeholder="Context: When and why do you run this command in an audit, SOC, or lab?"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={newCmdExpected}
                      onChange={(e) => setNewCmdExpected(e.target.value)}
                      placeholder="Expected output / signal proving the check worked"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddCmdForm(false)}
                        className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        Save Command
                      </button>
                    </div>
                  </form>
                )}

                {visibleCmds.length > 0 ? (
                  <div className="space-y-4">
                    {visibleCmds.map((cmd, idx) => {
                      const isCopied = copiedCmdId === cmd.id;
                      return (
                        <article
                          key={cmd.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 sm:p-6 space-y-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                                <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-slate-700 dark:text-slate-300">
                                  {cmd.shell}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {cmd.origin === 'lab-verification'
                                    ? 'Lab Verification'
                                    : 'Extracted from Source'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <button
                                  type="button"
                                  onClick={() => jumpToRef(cmd.sourceRef)}
                                  className="font-mono text-blue-600 dark:text-blue-400 hover:underline"
                                >
                                  {cmd.sourceRef} →
                                </button>
                              </div>
                              <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                                {cmd.title}
                              </h3>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleToggleCommandPracticed(cmd.id)}
                                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                                  cmd.practiced
                                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                                }`}
                              >
                                {cmd.practiced ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : (
                                  <Circle className="w-3.5 h-3.5" />
                                )}
                                {cmd.practiced ? 'Practiced' : 'Mark Practiced'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCommand(cmd.id)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                                aria-label="Remove command"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Operational Context */}
                          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 max-w-3xl">
                            <strong className="font-semibold text-slate-900 dark:text-slate-100">
                              Context:
                            </strong>{' '}
                            {cmd.context}
                          </p>

                          {/* Monospace Terminal Snippet */}
                          <div className="rounded-lg border border-slate-800 bg-[#0B0F14] overflow-hidden">
                            <div className="flex items-center justify-between px-3.5 py-2 border-b border-slate-800/90 text-[11px] font-mono text-slate-400">
                              <span>{cmd.shell}</span>
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIdeCommand(cmd);
                                    setActiveTab('ide');
                                  }}
                                  className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 transition-colors"
                                >
                                  <Play className="w-3 h-3" />
                                  <span>Test in IDE</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyCommand(cmd.id, cmd.command)}
                                  className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors"
                                >
                                  {isCopied ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      <span className="text-emerald-400">Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                            <pre className="p-4 overflow-x-auto text-xs sm:text-[13px] font-mono leading-relaxed text-slate-100">
                              <code>{cmd.command}</code>
                            </pre>
                          </div>

                          {/* Expected Output & Caution */}
                          <div className="space-y-1.5 text-xs leading-relaxed">
                            <p className="text-slate-600 dark:text-slate-300">
                              <strong className="font-semibold text-slate-800 dark:text-slate-100">
                                Expected Signal / Output:
                              </strong>{' '}
                              {cmd.expectedOutput}
                            </p>
                            {cmd.caution && (
                              <p className="text-amber-800 dark:text-amber-300">
                                <strong className="font-semibold">Lab Caution:</strong> {cmd.caution}
                              </p>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-10 text-center space-y-3">
                    <Terminal className="w-7 h-7 mx-auto text-slate-400" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      No hands-on commands captured yet
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      Click Scan Source to pull CLI blocks offline, Re-Distill Lens online to extract commands with context, or add your own lab command above.
                    </p>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* TAB 2B: EMBEDDED LAB IDE (Python 3, Bash, PowerShell, Windows CMD) */}
      {activeTab === 'ide' && (
        <EmbeddedLabIde
          document={document}
          isOnline={isOnline}
          initialCommand={ideCommand}
          onMarkCommandPracticed={(cmdId) => handleToggleCommandPracticed(cmdId)}
          onJumpToRef={jumpToRef}
        />
      )}

      {/* TAB 3: DEEP PROCESSING STUDIO */}
      {activeTab === 'deep' && (
        <div className="space-y-8">
          {/* Big-Picture Schema */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div data-no-speak className="text-xs font-medium text-blue-700 dark:text-blue-400">
                Dimension 1 · Schema Integration (Big Picture)
              </div>
              <ListenButton />
            </div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              How This Fits Into Your Wider Knowledge Network
            </h2>
            <p className="text-[15px] leading-relaxed text-slate-700 dark:text-slate-300 max-w-3xl pt-1">
              {document.deepProcessing.bigPictureSchema}
            </p>
          </section>

          {/* 4-Layer Vertical Translation Drill (CISA <-> CISSP <-> CySA+ <-> BTL2) + Teacher Extraction */}
          {document.deepProcessing.verticalTranslation && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    4-Layer Vertical Translation & Teacher Extraction
                  </h2>
                  <p data-no-speak className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Connect every concept up and down your cybersecurity stack so it rewrites your mental network instead of decaying as isolated facts.
                  </p>
                </div>
                <ListenButton />
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] divide-y divide-slate-200 dark:divide-slate-800">
                {[
                  {
                    code: 'CISA',
                    layer: 'Governance, Controls & Assurance',
                    question: 'Can we prove it works?',
                    text: document.deepProcessing.verticalTranslation.cisaAssurance,
                  },
                  {
                    code: 'CISSP',
                    layer: 'Architecture, Risk & Strategy',
                    question: 'How should the system be designed & prioritized?',
                    text: document.deepProcessing.verticalTranslation.cisspArchitecture,
                  },
                  {
                    code: 'CySA+',
                    layer: 'Detection, Triage & Threat Intel',
                    question: 'How do we spot & analyze it?',
                    text: document.deepProcessing.verticalTranslation.cysaDetection,
                  },
                  {
                    code: 'BTL2',
                    layer: 'Telemetry, DFIR & Adversary Tech',
                    question: 'What actually happened on the host/wire?',
                    text: document.deepProcessing.verticalTranslation.btl2Telemetry,
                  },
                ].map((row) => (
                  <div
                    key={row.code}
                    className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-[210px_1fr] gap-2 md:gap-6 items-start"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                          {row.code}
                        </span>
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                          {row.layer}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {row.question}
                      </div>
                    </div>
                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {row.text}
                    </p>
                  </div>
                ))}

                <div className="p-4 sm:p-5 bg-slate-50/70 dark:bg-slate-900/40 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Author & Teacher Extraction · 2-Minute Mental Model
                  </div>
                  <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 max-w-3xl">
                    {document.deepProcessing.verticalTranslation.teacherExtraction}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Compare & Contrast Matrix */}
          {document.deepProcessing.comparisons.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Compare & Contrast Matrix
                </h2>
                <ListenButton />
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4 font-medium">Pair</th>
                      <th className="py-3 px-4 font-medium">Shared Anchor</th>
                      <th className="py-3 px-4 font-medium">Critical Difference</th>
                      <th className="py-3 px-4 font-medium">When to Apply</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {document.deepProcessing.comparisons.map((cmp) => (
                      <tr key={cmp.id} className="align-top">
                        <td className="py-4 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {cmp.conceptA}
                          <div className="text-xs font-normal text-slate-500 dark:text-slate-400">
                            vs. {cmp.conceptB}
                          </div>
                        </td>
                        <td className="py-4 px-4 text-slate-600 dark:text-slate-300 leading-relaxed">
                          {cmp.similarity}
                        </td>
                        <td className="py-4 px-4 text-slate-800 dark:text-slate-200 leading-relaxed">
                          {cmp.criticalDifference}
                        </td>
                        <td className="py-4 px-4 text-slate-600 dark:text-slate-300 leading-relaxed">
                          {cmp.whenToApply}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Mental Model Analogies */}
          {document.deepProcessing.analogies.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Mental Model Analogies
                </h2>
                <ListenButton />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {document.deepProcessing.analogies.map((an) => (
                  <div
                    key={an.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-2.5"
                  >
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {an.concept}
                    </h3>
                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {an.analogy}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <strong>Where the analogy breaks down:</strong> {an.breakdownLimit}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Active Deep Processing Challenges */}
          <section className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Active Integration Challenges
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Force neuroplasticity by writing how concepts connect—not reciting isolated definitions.
              </p>
            </div>

            <div className="space-y-5">
              {document.deepProcessing.challenges.map((ch, idx) => {
                const draft = draftAnswers[ch.id] ?? ch.userAnswer ?? '';
                return (
                  <div
                    key={ch.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        Challenge 0{idx + 1} · {ch.sourceRef}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Target links: {ch.targetSchemaLinks.join(' · ')}
                      </span>
                    </div>

                    <p className="text-sm font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                      {ch.prompt}
                    </p>

                    <textarea
                      rows={4}
                      value={draft}
                      onChange={(e) =>
                        setDraftAnswers((prev) => ({ ...prev, [ch.id]: e.target.value }))
                      }
                      placeholder="Synthesize the relationships in your own words. Compare mechanisms, trade-offs, and upstream/downstream impacts..."
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/60 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                    />

                    {/* Isolated vs Integrated Radar Self-Check + Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          Self-Radar:
                        </span>
                        {(['isolated', 'transitional', 'integrated'] as const).map((level) => (
                          <button
                            key={level}
                            type="button"
                            onClick={() => handleSaveChallengeLocal(ch.id, level)}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                              ch.selfRadar === level
                                ? level === 'integrated'
                                  ? 'bg-emerald-600 text-white'
                                  : level === 'transitional'
                                    ? 'bg-amber-600 text-white'
                                    : 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            {level}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveChallengeLocal(ch.id)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          Save Local
                        </button>
                        <button
                          type="button"
                          disabled={evaluatingId === ch.id || !isOnline}
                          onClick={() => handleEvaluateChallenge(ch.id)}
                          className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                        >
                          {evaluatingId === ch.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Coach Evaluate Depth
                        </button>
                      </div>
                    </div>

                    {ch.evaluation && (
                      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3 text-sm">
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <span className="text-slate-900 dark:text-slate-100">
                            Processing Depth: {ch.evaluation.processingDepth.toUpperCase()}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed">
                          <div>
                            <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                              Integrated Strengths
                            </div>
                            <p className="text-slate-600 dark:text-slate-300">{ch.evaluation.strengths}</p>
                          </div>
                          <div>
                            <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                              Missing Schema Links
                            </div>
                            <p className="text-slate-600 dark:text-slate-300">{ch.evaluation.gaps}</p>
                          </div>
                          <div>
                            <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                              Growth Mindset Reframe
                            </div>
                            <p className="text-slate-600 dark:text-slate-300">{ch.evaluation.growthReframe}</p>
                          </div>
                          <div>
                            <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                              Next Self-Regulation Adjustment
                            </div>
                            <p className="text-slate-600 dark:text-slate-300">{ch.evaluation.nextAdjustment}</p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: ACTUAL READING PAGE & READ-ALOUD STUDIO */}
      {(activeTab === 'source' || readerFullPage) && (
        <DocumentReaderView
          document={document}
          isOnline={isOnline}
          fullPage={readerFullPage}
          initialSectionRef={readerSectionRef}
          onToggleFullPage={(full) => {
            setReaderFullPage(full);
            if (!full) {
              setReaderSectionRef(undefined);
            }
          }}
          onUpdateDocument={onUpdateDocument}
          onAddFlashcard={(card) => onAddFlashcards([card])}
          onLogReadingMinutes={onLogReadingMinutes}
        />
      )}

      {/* TAB 4: ASK SOURCE */}
      {activeTab === 'ask' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAskSource}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-3"
          >
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Ask a targeted question scoped to {document.title} under the {LENS_META[document.lens].label} lens
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                placeholder="e.g., What audit evidence proves operating effectiveness here, and where do teams fail?"
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
              <button
                type="submit"
                disabled={asking || !questionInput.trim() || !isOnline}
                className="flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {asking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Ask Source
              </button>
            </div>
          </form>

          {document.qaHistory.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-10 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No saved questions for this document yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Answers are strictly grounded in pinned sections and cached offline in IndexedDB.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {document.qaHistory.map((qa) => (
                <div
                  key={qa.id}
                  data-speak-root
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-3"
                >
                  <div data-no-speak className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{LENS_META[qa.lens].label}</span>
                    <span className="ml-auto font-mono tabular-nums">
                      {new Date(qa.createdAt).toLocaleDateString()}
                    </span>
                    <ListenButton text={`${qa.question}\n${qa.answer}`} />
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {qa.question}
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                    {qa.answer}
                  </p>
                  {qa.citations.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Citations:</span>
                      {qa.citations.map((cit, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => jumpToRef(cit)}
                          className="font-mono text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {cit}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
