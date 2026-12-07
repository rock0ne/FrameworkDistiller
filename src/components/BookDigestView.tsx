import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Layers,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { BookDigest, DigestDepth, StudyDocument } from '../types';
import { BOOK_TYPE_META } from '../types';
import { formatDigestDate, getDigestDepthMeta } from '../lib/digestPipeline';
import { buildBookDigestPipeline } from '../lib/digestRunner';
import type { DigestBuildProgress } from '../lib/digestRunner';
import { buildOfflineBookDigest } from '../lib/offlineDigest';
import { ListenButton } from './ListenButton';
import { describeExtraction } from '../lib/extraction';
import { CONFIDENCE_PHRASES, describeSynthesisInput, withConfidence } from '../lib/digestConfidence';

interface BookDigestViewProps {
  document: StudyDocument;
  allDocuments: StudyDocument[];
  isOnline: boolean;
  onSaveDigest: (digest: BookDigest) => void;
  onOpenPage: (pageNumber: number) => void;
  onOpenOtherBookPage?: (bookId: string, pageNumber: number) => void;
  onOpenFullReader: () => void;
}

// True only for AI-checked digests: there, an "unverified" item is one the page check could
// not confirm, and the reader is told so next to the item (review of 1.0.1, finding 1).
const ShowUnconfirmedContext = React.createContext(false);

const UnconfirmedBadge: React.FC<{ status?: 'supported' | 'fixed' | 'unverified' }> = ({ status }) => {
  const show = React.useContext(ShowUnconfirmedContext);
  if (!show || status !== 'unverified') return null;
  return (
    <span
      data-speak-as={CONFIDENCE_PHRASES.unconfirmed}
      title="The page check could not confirm this line. Open the cited page before relying on it."
      className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap"
    >
      <AlertCircle className="w-3 h-3 shrink-0" />
      not confirmed
    </span>
  );
};

const PageChips: React.FC<{
  pages: number[];
  ocrWarning?: boolean;
  status?: 'supported' | 'fixed' | 'unverified';
  onOpenPage: (pageNumber: number) => void;
}> = ({ pages, ocrWarning, status, onOpenPage }) => {
  if (!pages || pages.length === 0) {
    // No valid source page was found for this line: say so instead of inventing one.
    return (
      <span
        data-speak-as={CONFIDENCE_PHRASES.noSource}
        title="No page in the book could be matched to this line. Treat it as unsourced."
        className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap"
      >
        <AlertTriangle className="w-3 h-3 shrink-0" />
        no source page
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 align-baseline">
      {pages.slice(0, 6).map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => onOpenPage(p)}
          title={`Open full book reader at page ${p}`}
          className="inline-flex items-center font-mono text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:text-blue-900 dark:hover:text-blue-200 underline decoration-blue-400/50 underline-offset-2 transition-colors whitespace-nowrap tabular-nums"
        >
          p.{p}
        </button>
      ))}
      {ocrWarning && (
        <span
          data-speak-as={CONFIDENCE_PHRASES.checkPage}
          title="Cited page had low OCR text quality — tap the page link to verify directly against the page."
          className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap"
        >
          <AlertTriangle className="w-3 h-3 shrink-0" />
          check the page
        </span>
      )}
      <UnconfirmedBadge status={status} />
    </span>
  );
};

export const BookDigestView: React.FC<BookDigestViewProps> = ({
  document,
  allDocuments,
  isOnline,
  onSaveDigest,
  onOpenPage,
  onOpenOtherBookPage,
  onOpenFullReader,
}) => {
  const [depth, setDepth] = useState<DigestDepth>('core');
  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState<DigestBuildProgress | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [copiedTldr, setCopiedTldr] = useState(false);
  const [copiedDigest, setCopiedDigest] = useState(false);
  const [copiedExactId, setCopiedExactId] = useState<string | null>(null);
  const [beyondOpen, setBeyondOpen] = useState(false);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [expandedChapters, setExpandedChapters] = useState<Record<number, boolean>>({});

  const digest = document.digest;
  const autoUpgradedRef = useRef<Set<string>>(new Set());

  // Automatically refresh any previously cached offline-local-v2 digest using the upgraded offline-local-v3 engine
  useEffect(() => {
    if (
      !digest ||
      digest.modelUsed !== 'offline-local-v2' ||
      building ||
      autoUpgradedRef.current.has(document.id) ||
      document.sections.length === 0
    ) {
      return;
    }
    autoUpgradedRef.current.add(document.id);
    let cancelled = false;
    void buildOfflineBookDigest({
      document,
      otherDocuments: allDocuments,
    })
      .then((upgraded) => {
        if (!cancelled) onSaveDigest(upgraded);
      })
      .catch(() => {
        // Non-fatal: user can still trigger Rebuild manually
      });
    return () => {
      cancelled = true;
    };
  }, [digest, document, allDocuments, building, onSaveDigest]);

  const depthMeta = useMemo(
    () => ({
      brief: getDigestDepthMeta('brief', digest?.actualWords ?? 1800),
      core: getDigestDepthMeta('core', digest?.actualWords ?? 1800),
      full: getDigestDepthMeta('full', digest?.actualWords ?? 1800),
    }),
    [digest?.actualWords]
  );

  const handleBuildDigest = async (mode: 'auto' | 'offline' = 'auto') => {
    const runOffline = mode === 'offline' || !isOnline;
    setBuildError(null);
    setBuilding(true);
    setProgress({
      stage: 0,
      label: runOffline ? 'Stage 0 · Preparing pages offline' : 'Stage 0 · Preparing pages',
      detail: runOffline
        ? 'Indexing pages locally, scoring OCR quality, and detecting chapters…'
        : 'Indexing pages with [[p.N]] markers and scoring OCR quality…',
      percent: 4,
    });

    try {
      const built = runOffline
        ? await buildOfflineBookDigest({
            document,
            otherDocuments: allDocuments,
            onProgress: (p) => setProgress(p),
          })
        : await buildBookDigestPipeline({
            document,
            otherDocuments: allDocuments,
            onProgress: (p) => setProgress(p),
          });
      onSaveDigest(built);
      setBeyondOpen(false);
    } catch (err) {
      setBuildError(
        err instanceof Error ? err.message : 'Could not build the Book Digest. Please retry.'
      );
    } finally {
      setBuilding(false);
      setProgress(null);
    }
  };

  // Copied text keeps each line's confidence: "not confirmed", "no source page" and
  // "check the page" are written next to the line (review of 1.0.2, finding 4).
  const modelChecked = Boolean(digest && digest.verification.method === 'model' && !digest.modelUsed.startsWith('offline-local'));
  const handleCopyTldr = async () => {
    if (!digest?.tldr) return;
    const fmtPages = (pgs: number[]) => (pgs.length ? ` (${pgs.map((p) => `p.${p}`).join(', ')})` : '');
    const line = (l: { text: string; pages: number[]; ocrWarning?: boolean; verificationStatus?: 'supported' | 'fixed' | 'unverified' }) =>
      withConfidence(`${l.text}${fmtPages(l.pages)}`, l, modelChecked);
    const lines = [
      `TL;DR — ${document.title}`,
      ...digest.tldr.lines.map((l, idx) => (idx === 0 ? line(l) : `${idx}. ${line(l)}`)),
      `Start with: ${line(digest.tldr.start_with)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedTldr(true);
      window.setTimeout(() => setCopiedTldr(false), 1800);
    } catch {
      setBuildError('Clipboard copy was blocked by the browser.');
    }
  };

  const handleCopyDigest = async () => {
    if (!digest) return;
    const fmtPages = (pgs: number[]) => (pgs.length ? ` [${pgs.map((p) => `p.${p}`).join(', ')}]` : '');
    type Conf = { pages?: number[]; ocrWarning?: boolean; verificationStatus?: 'supported' | 'fixed' | 'unverified' };
    const q = (it: Conf) => withConfidence('', it, modelChecked);
    const out: string[] = [
      `# ${document.title} — Book Digest (${depthMeta[depth].label}, Fast overview)`,
      '',
      '## TL;DR',
      ...digest.tldr.lines.map((l) => `- ${l.text}${fmtPages(l.pages)}${q(l)}`),
      `- **Start with:** ${digest.tldr.start_with.text}${fmtPages(digest.tldr.start_with.pages)}${q(digest.tldr.start_with)}`,
      '',
      '## The Point',
      `${digest.point.text}${fmtPages(digest.point.pages)}${q(digest.point)}`,
      '',
    ];

    if (depth === 'brief') {
      out.push('## 5 Most Important Ideas');
      digest.core_ideas
        .filter((c) => c.depth === 'brief')
        .slice(0, 5)
        .forEach((c, idx) => out.push(`${idx + 1}. ${c.claim}${fmtPages(c.pages)}${q(c)}`));
    } else {
      if (digest.key_insights.length > 0) {
        out.push('## Key Insights');
        digest.key_insights.forEach((ki, idx) => {
          out.push(`${idx + 1}. **${ki.insight}**${fmtPages(ki.pages)}${q(ki)}`);
          out.push(`   - Why it matters: ${ki.why_it_matters}`);
          out.push(`   - Apply it: ${ki.apply_it}`);
        });
        out.push('');
      }
      out.push('## Summary');
      out.push(`${digest.summary.purpose.text}${fmtPages(digest.summary.purpose.pages)}${q(digest.summary.purpose)}`);
      digest.summary.approach.forEach((p) => {
        out.push(`\n**${p.part}:** ${p.text}${fmtPages(p.pages)}${q(p)}`);
      });
      if (digest.summary.after_reading) {
        out.push(`\n**After reading** ${CONFIDENCE_PHRASES.interpretation}: ${digest.summary.after_reading}`);
      }
      if (digest.summary.limits.length > 0) {
        out.push('\n**Limits & scope boundaries:**');
        digest.summary.limits.forEach((lm) =>
          out.push(
            lm.beyond_the_book
              ? `- ${lm.text} ${CONFIDENCE_PHRASES.interpretation}`
              : `- ${lm.text}${fmtPages(lm.pages ?? [])}${q({ ...lm, pages: lm.pages ?? [] })}`
          )
        );
      }
      out.push('');
      out.push('## Core Ideas');
      digest.core_ideas.forEach((c, idx) => {
        out.push(`${idx + 1}. **${c.claim}**${fmtPages(c.pages)}${q(c)}\n   ${c.reasoning}`);
      });
      out.push('');
      const visDetails =
        depth === 'full' ? digest.details : digest.details.filter((d) => d.depth === 'core');
      if (visDetails.length > 0) {
        out.push('## Essential Details');
        visDetails.forEach((d) => {
          out.push(`- ${d.text}${d.exact ? ` \`${d.exact}\`` : ''}${fmtPages(d.pages)}${q(d)}`);
        });
        out.push('');
      }
      const visActions = depth === 'full' ? digest.do : digest.do.filter((a) => a.depth === 'core');
      if (visActions.length > 0) {
        out.push('## What to Do');
        visActions.forEach((a, idx) => {
          out.push(`${idx + 1}. ${a.action} _(When: ${a.when})_${fmtPages(a.pages)}${q(a)}`);
        });
        out.push('');
      }
      const visWatch =
        depth === 'full' ? digest.watch_out : digest.watch_out.filter((w) => w.depth === 'core');
      if (visWatch.length > 0) {
        out.push('## Watch Out');
        visWatch.forEach((w) => out.push(`- ${w.text}${fmtPages(w.pages)}${q(w)}`));
        out.push('');
      }
      if (depth === 'full' && digest.chapter_map.length > 0) {
        out.push('## Chapter Map');
        digest.chapter_map.forEach((cm) => {
          out.push(
            cm.textRemoved
              ? `- **${cm.chapter}** (p.${cm.pages[0]}–${cm.pages[1]}) ${CONFIDENCE_PHRASES.textRemoved}`
              : `- **${cm.chapter}** (p.${cm.pages[0]}–${cm.pages[1]}): ${withConfidence(cm.line, cm, modelChecked, false)}`
          );
        });
      }
    }

    try {
      await navigator.clipboard.writeText(out.join('\n'));
      setCopiedDigest(true);
      window.setTimeout(() => setCopiedDigest(false), 1800);
    } catch {
      setBuildError('Clipboard copy was blocked by the browser.');
    }
  };

  const handleCopyExact = async (id: string, exactText: string) => {
    try {
      await navigator.clipboard.writeText(exactText);
      setCopiedExactId(id);
      window.setTimeout(() => setCopiedExactId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  // --- LIVE PROGRESS STATE WHILE BUILDING / REBUILDING ---
  if (building && progress) {
    const stages = [
      { id: 0, name: 'Classify' },
      { id: 1, name: 'Chapter notes' },
      { id: 2, name: 'Synthesize' },
      { id: 3, name: 'Verify pages' },
      { id: 4, name: 'Coverage check' },
    ];
    return (
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Loader2 className="w-4 h-4 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
              <span>{progress.label}</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">{progress.detail}</p>
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums text-blue-700 dark:text-blue-400 shrink-0">
            {progress.percent}%
          </span>
        </div>

        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
            style={{ width: `${Math.max(4, progress.percent)}%` }}
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
          {stages.map((st) => {
            const done = progress.stage > st.id;
            const current = progress.stage === st.id;
            return (
              <div
                key={st.id}
                className={`text-xs flex items-center gap-1.5 ${
                  done
                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                    : current
                      ? 'text-blue-700 dark:text-blue-400 font-semibold'
                      : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <span className="font-mono tabular-nums shrink-0">{st.id}.</span>
                )}
                <span className="truncate">{st.name}</span>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  // --- NO BUILT DIGEST YET (NEVER FAKE WITH SENTENCE PICKING!) ---
  if (!digest) {
    return (
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 sm:p-8 space-y-5">
        <div className="space-y-2 max-w-2xl">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Fast overview · Written from whole chapters & verified against pages
          </div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Build Book Digest for {document.title}
          </h2>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Instead of pulling random sentences out of the text, the Digest classifies the book type,
            reads every chapter with page markers, synthesizes a 30-second TL;DR, 7–12 non-obvious Key
            Insights, a 5-minute Summary, and a three-depth Book Digest (Brief, Core, Full), then
            verifies claims and tests chapter coverage against the actual pages.
          </p>
        </div>

        {buildError && (
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{buildError}</span>
            </div>
            <button
              type="button"
              onClick={() => handleBuildDigest('offline')}
              className="rounded-md border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/40 whitespace-nowrap shrink-0"
            >
              Build Offline Instead
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => handleBuildDigest('auto')}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {isOnline ? 'Build Book Digest' : 'Build Book Digest (Offline)'}
          </button>
          {isOnline && (
            <button
              type="button"
              onClick={() => handleBuildDigest('offline')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              title="Build locally on this device without waiting for the network"
            >
              <Layers className="w-3.5 h-3.5" />
              Build Offline
            </button>
          )}
          <button
            type="button"
            onClick={onOpenFullReader}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Read Full Book
          </button>
        </div>

        {!isOnline && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Offline mode: builds locally from the book’s chapters and pages on this device. Reconnect anytime to rebuild with AI synthesis.
          </p>
        )}
      </section>
    );
  }

  // --- BUILT BOOK DIGEST VIEW ---
  const briefIdeas = digest.core_ideas.filter((c) => c.depth === 'brief').slice(0, 5);
  const visibleDetails =
    depth === 'full' ? digest.details : digest.details.filter((d) => d.depth === 'core');
  const visibleActions =
    depth === 'full' ? digest.do : digest.do.filter((a) => a.depth === 'core');
  const visibleWatchOuts =
    depth === 'full' ? digest.watch_out : digest.watch_out.filter((w) => w.depth === 'core');

  // Older digests have no `assessed` flag; treat zero questions as not assessed either way.
  const coverageAssessed = digest.coverage.assessed !== false && digest.coverage.total > 0;
  const coveragePassing = coverageAssessed && digest.coverage.scorePct >= 85;
  const coverageSampled =
    digest.coverage.chaptersSampled !== undefined &&
    digest.coverage.chaptersTotal !== undefined &&
    digest.coverage.chaptersSampled < digest.coverage.chaptersTotal;
  const offlineChecked = digest.verification.method === 'deterministic' || digest.modelUsed.startsWith('offline-local');
  const extractionNote = describeExtraction(document.extraction);
  const condensedNote = describeSynthesisInput(digest.synthesisInput);
  const bookTypeInfo = BOOK_TYPE_META[digest.book_type] ?? BOOK_TYPE_META.practitioner;

  return (
    <ShowUnconfirmedContext.Provider value={!offlineChecked && digest.verification.method === 'model'}>
    <div className="space-y-8">
      {/* Digest Top Bar: Fast overview metadata + 3-depth segmented switcher + Rebuild */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-200">Fast overview</span>
            {digest.modelUsed.startsWith('offline-local') && (
              <>
                <span aria-hidden="true">·</span>
                <span>Offline local</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{bookTypeInfo.label}</span>
            <span aria-hidden="true">·</span>
            <span>Built {formatDigestDate(digest.builtAt)}</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setCoverageOpen((v) => !v)}
              className={`inline-flex items-center gap-1 font-mono tabular-nums hover:underline whitespace-nowrap ${
                coveragePassing
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
              title="Inspect Prompt E chapter coverage questions and Stage 3 page verification results"
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              {coverageAssessed
                ? `Coverage ${digest.coverage.scorePct}% (${digest.coverage.answered}/${digest.coverage.total})${
                    coverageSampled
                      ? ` · ${digest.coverage.chaptersSampled} of ${digest.coverage.chaptersTotal} chapters tested`
                      : ''
                  }`
                : 'Coverage not assessed'}
            </button>
            {offlineChecked && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-400">Not AI-checked</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 md:shrink-0">
            <button
              type="button"
              onClick={handleCopyDigest}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {copiedDigest ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Copied Digest
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Digest
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleBuildDigest('auto')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              title={
                isOnline
                  ? 'Run the 5-stage AI Digest pipeline from the book’s chapters'
                  : 'Rebuild the Book Digest locally offline from the book’s chapters'
              }
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {!isOnline
                ? 'Rebuild offline'
                : digest.modelUsed.startsWith('offline-local')
                  ? 'Rebuild with AI'
                  : 'Rebuild digest'}
            </button>
          </div>
        </div>

        {/* Depth Segmented Control: Brief (~2 min) | Core (~15 min) | Full digest (~45-60 min) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Digest reading depth"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
          >
            {(['brief', 'core', 'full'] as DigestDepth[]).map((d) => {
              const active = depth === d;
              return (
                <button
                  key={d}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setDepth(d)}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span>{depthMeta[d].label}</span>
                  <span className="ml-1.5 font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                    {depthMeta[d].readTime}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {depthMeta[depth].subtitle} · Tap any page link to open the full book there.
          </p>
        </div>

        {extractionNote && (
          <div
            role="note"
            className="flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{extractionNote} Use OCR repair on those pages to include them.</span>
          </div>
        )}

        {condensedNote && (
          <div
            role="note"
            className="flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{condensedNote}</span>
          </div>
        )}

        {buildError && (
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{buildError}</span>
            </div>
            <button
              type="button"
              onClick={() => handleBuildDigest('offline')}
              className="rounded-md border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/40 whitespace-nowrap shrink-0"
            >
              Build Offline Instead
            </button>
          </div>
        )}

        {/* Expandable Coverage & Grounding Audit Panel (Stages 3 & 4) */}
        {coverageOpen && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#10151D] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Coverage & Page Verification Audit
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {offlineChecked
                    ? `Offline build: items are taken from the book's own sentences but no AI checked them · ${
                        digest.verification.deterministicDropped
                      } dropped by rule checks`
                    : `${digest.verification.supportedCount} verified supported · ${
                        digest.verification.fixedCount
                      } refined against page · ${
                        digest.verification.removedCount + digest.verification.deterministicDropped
                      } dropped${
                        digest.verification.unverifiedCount
                          ? ` · ${digest.verification.unverifiedCount} not checked`
                          : ''
                      }`}
                  {digest.coverage.refinedOnce
                    ? offlineChecked
                      ? ' · Missed facts added after scoring (score is from before)'
                      : ' · Coverage gap pass applied'
                    : ''}
                  {digest.ocrPoorPages.length > 0
                    ? ` · ${digest.ocrPoorPages.length} low-OCR pages flagged`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCoverageOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Hide
              </button>
            </div>

            {digest.coverage.questions.length > 0 && (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800 max-h-72 overflow-y-auto pr-1">
                {digest.coverage.questions.map((q, idx) => (
                  <div key={idx} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-start gap-2">
                        <span
                          className={`font-medium shrink-0 ${
                            q.digest_answers_it
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {q.digest_answers_it ? 'Answered' : 'Missed'}
                        </span>
                        <span className="text-slate-800 dark:text-slate-200">{q.question}</span>
                      </div>
                      <p className="text-slate-500 dark:text-slate-400 pl-16">
                        {q.answer_from_book}
                      </p>
                    </div>
                    <PageChips pages={[q.page]} onOpenPage={onOpenPage} />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ADDENDUM SECTION 1: TL;DR · 30-Second Brief (Always at top, with Copy TL;DR) */}
      {digest.tldr && digest.tldr.lines.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#131922] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div data-no-speak className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <span className="font-mono tracking-wider text-blue-700 dark:text-blue-400">
                TL;DR
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                ·
              </span>
              <span className="font-normal text-slate-500 dark:text-slate-400">
                30-Second Brief
              </span>
            </div>
            <div className="flex items-center gap-2">
            <ListenButton />
            <button
              type="button"
              onClick={handleCopyTldr}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 transition-colors whitespace-nowrap"
            >
              {copiedTldr ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Copied TL;DR
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy TL;DR
                </>
              )}
            </button>
            </div>
          </div>

          {/* Line 1: What the book gives you */}
          <p className="text-[15px] sm:text-base font-semibold leading-relaxed text-slate-900 dark:text-slate-100 max-w-3xl">
            {digest.tldr.lines[0].text}{' '}
            <PageChips
              pages={digest.tldr.lines[0].pages}
              ocrWarning={digest.tldr.lines[0].ocrWarning}
              status={digest.tldr.lines[0].verificationStatus}
              onOpenPage={onOpenPage}
            />
          </p>

          {/* Lines 2-4: Three actionable fact/action takeaways */}
          {digest.tldr.lines.length > 1 && (
            <ol className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 max-w-3xl">
              {digest.tldr.lines.slice(1).map((line, i) => (
                <li key={i} className="flex items-start gap-2.5 leading-relaxed min-w-0">
                  <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 mt-0.5 tabular-nums shrink-0">
                    {i + 1}.
                  </span>
                  <span className="min-w-0">
                    {line.text}{' '}
                    <PageChips
                      pages={line.pages}
                      ocrWarning={line.ocrWarning}
              status={line.verificationStatus}
                      onOpenPage={onOpenPage}
                    />
                  </span>
                </li>
              ))}
            </ol>
          )}

          {/* Last line: Start with */}
          <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 text-sm leading-relaxed text-slate-700 dark:text-slate-300 max-w-3xl">
            <strong className="font-semibold text-slate-900 dark:text-slate-100">
              Start with:
            </strong>{' '}
            {digest.tldr.start_with.text}{' '}
            <PageChips
              pages={digest.tldr.start_with.pages}
              ocrWarning={digest.tldr.start_with.ocrWarning}
              status={digest.tldr.start_with.verificationStatus}
              onOpenPage={onOpenPage}
            />
          </div>
        </section>
      )}

      {/* SPEC §3 SECTION 1: THE POINT (Shown in Brief, Core, Full) */}
      <section className="space-y-2.5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            1. The point
          </h2>
          <ListenButton className="ml-auto" />
          <PageChips
            pages={digest.point.pages}
            ocrWarning={digest.point.ocrWarning}
              status={digest.point.verificationStatus}
            onOpenPage={onOpenPage}
          />
        </div>
        <p className="text-[15px] leading-relaxed text-slate-700 dark:text-slate-300 max-w-3xl">
          {digest.point.text}
        </p>
      </section>

      {/* BRIEF DEPTH: Only 5 most important ideas, one line each */}
      {depth === 'brief' && (
        <section className="space-y-4 pt-2 border-t border-slate-200/80 dark:border-slate-800">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              2. Five most important ideas
            </h2>
            <ListenButton className="ml-auto" />
            <button
              type="button"
              onClick={() => setDepth('core')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Switch to Core ({depthMeta.core.readTime}) →
            </button>
          </div>
          <ol className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
            {briefIdeas.map((idea, idx) => (
              <li key={idea.id} className="p-4 sm:p-5 space-y-2">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-baseline gap-2.5 min-w-0">
                    <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
                      0{idx + 1}.
                    </span>
                    <p className="text-sm font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                      {idea.claim}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <PageChips
                      pages={idea.pages}
                      ocrWarning={idea.ocrWarning}
              status={idea.verificationStatus}
                      onOpenPage={onOpenPage}
                    />
                  </div>
                </div>
                {idea.alsoIn && idea.alsoIn.length > 0 && (
                  <div className="pl-7 space-y-1">
                    {idea.alsoIn.map((link, lIdx) => (
                      <div key={lIdx} className="text-xs text-slate-500 dark:text-slate-400">
                        <button
                          type="button"
                          onClick={() => onOpenOtherBookPage?.(link.bookId, link.page)}
                          className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          Also in: {link.bookTitle}, p.{link.page}
                          <ExternalLink className="w-3 h-3" />
                        </button>{' '}
                        — {link.difference}
                      </div>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* CORE & FULL DEPTHS: Addendum Key Insights + Summary + Full Spec v2 Sections */}
      {depth !== 'brief' && (
        <>
          {/* ADDENDUM SECTION 3: KEY INSIGHTS (Between TL;DR and Summary per Addendum §6) */}
          {digest.key_insights && digest.key_insights.length > 0 && (
            <section className="space-y-4 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Key Insights
                  </h2>
                  <p data-no-speak className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    10-minute read · Non-obvious, decision-changing points vetted against the pages.
                  </p>
                </div>
                <ListenButton />
              </div>

              <ol className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
                {digest.key_insights.map((ki, idx) => (
                  <li key={ki.id} className="p-5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-baseline gap-2.5 min-w-0 flex-1 max-w-3xl">
                        <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}.
                        </span>
                        <p className="text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
                          {ki.insight}
                        </p>
                      </div>
                      <div className="shrink-0">
                        <PageChips
                          pages={ki.pages}
                          ocrWarning={ki.ocrWarning}
              status={ki.verificationStatus}
                          onOpenPage={onOpenPage}
                        />
                      </div>
                    </div>
                    <div className="pl-7 space-y-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300 max-w-3xl">
                      <p>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          Why it matters:
                        </span>{' '}
                        {ki.why_it_matters}
                      </p>
                      <p>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          Apply it:
                        </span>{' '}
                        {ki.apply_it}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* ADDENDUM SECTION 2: SUMMARY (Replaces Executive Synthesis, 300-500 words) */}
          {digest.summary && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 space-y-5">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Summary
                </h2>
                <span data-no-speak className="ml-auto text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  5-minute read · {digest.summary.wordCount} words
                </span>
                <ListenButton />
              </div>

              {/* 1. Purpose and reader */}
              <div className="space-y-1.5 max-w-3xl">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Purpose and reader
                </h3>
                <p className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
                  {digest.summary.purpose.text}{' '}
                  <PageChips
                    pages={digest.summary.purpose.pages}
                    ocrWarning={digest.summary.purpose.ocrWarning}
              status={digest.summary.purpose.verificationStatus}
                    onOpenPage={onOpenPage}
                  />
                </p>
              </div>

              {/* 2. The book's approach, part by part */}
              {digest.summary.approach.length > 0 && (
                <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800/80 max-w-3xl">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    The book’s approach
                  </h3>
                  <div className="space-y-3.5">
                    {digest.summary.approach.map((part, idx) => (
                      <p
                        key={idx}
                        className="text-sm leading-relaxed text-slate-700 dark:text-slate-300"
                      >
                        <strong className="font-semibold text-slate-900 dark:text-slate-100">
                          {part.part}.
                        </strong>{' '}
                        {part.text}{' '}
                        <PageChips
                          pages={part.pages}
                          ocrWarning={part.ocrWarning}
              status={part.verificationStatus}
                          onOpenPage={onOpenPage}
                        />
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. What you can do after reading */}
              {digest.summary.after_reading && (
                <div className="space-y-1.5 pt-4 border-t border-slate-100 dark:border-slate-800/80 max-w-3xl">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    What you can do after reading
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    {digest.summary.after_reading}{' '}
                    <span
                      data-speak-as={CONFIDENCE_PHRASES.interpretation}
                      className="text-xs font-medium text-slate-500 dark:text-slate-400"
                    >
                      (the digest's interpretation)
                    </span>
                  </p>
                </div>
              )}

              {/* 4. Limits */}
              {digest.summary.limits.length > 0 && (
                <div className="space-y-1.5 pt-4 border-t border-slate-100 dark:border-slate-800/80 max-w-3xl">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Limits & scope boundaries
                  </h3>
                  <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
                    {digest.summary.limits.map((lm, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {lm.text}{' '}
                        {lm.beyond_the_book ? (
                          <span
                            data-speak-as={CONFIDENCE_PHRASES.interpretation}
                            className="text-xs font-medium text-slate-500 dark:text-slate-400"
                          >
                            (beyond the book: the digest's own note)
                          </span>
                        ) : (
                          <PageChips
                            pages={lm.pages ?? []}
                            ocrWarning={lm.ocrWarning}
                            status={lm.verificationStatus}
                            onOpenPage={onOpenPage}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* SPEC §3 SECTION 2: CORE IDEAS (5-12) */}
          {digest.core_ideas.length > 0 && (
            <section className="space-y-4 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <div className="flex flex-wrap items-start justify-between gap-3"><div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  2. Core ideas
                </h2>
                <p data-no-speak className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Ranked by how much of the book rests on each idea and the cost of missing it.
                </p>
              </div>
                <ListenButton />
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
                {digest.core_ideas.map((idea, idx) => (
                  <div key={idea.id} className="p-5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-baseline gap-2.5 min-w-0 flex-1 max-w-3xl">
                        <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}.
                        </span>
                        <h3 className="text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
                          {idea.claim}
                        </h3>
                      </div>
                      <div className="shrink-0">
                        <PageChips
                          pages={idea.pages}
                          ocrWarning={idea.ocrWarning}
              status={idea.verificationStatus}
                          onOpenPage={onOpenPage}
                        />
                      </div>
                    </div>

                    <p className="pl-7 text-sm leading-relaxed text-slate-600 dark:text-slate-300 max-w-3xl">
                      {idea.reasoning}
                    </p>

                    {idea.alsoIn && idea.alsoIn.length > 0 && (
                      <div className="pl-7 pt-1 space-y-1">
                        {idea.alsoIn.map((link, lIdx) => (
                          <div
                            key={lIdx}
                            className="text-xs leading-relaxed text-slate-500 dark:text-slate-400"
                          >
                            <button
                              type="button"
                              onClick={() => onOpenOtherBookPage?.(link.bookId, link.page)}
                              className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-blue-400 hover:underline"
                            >
                              Also in: {link.bookTitle}, p.{link.page}
                              <ExternalLink className="w-3 h-3" />
                            </button>{' '}
                            — {link.difference}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* SPEC §3 SECTION 3: ESSENTIAL DETAILS */}
          {visibleDetails.length > 0 && (
            <section className="space-y-4 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    3. Essential details
                  </h2>
                  <p data-no-speak className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Exact numbers, thresholds, commands, syntax, IDs, field names, and definitions copied as printed.
                  </p>
                </div>
                <ListenButton className="ml-auto" />
                {depth === 'core' && digest.details.length > visibleDetails.length && (
                  <button
                    type="button"
                    onClick={() => setDepth('full')}
                    className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                  >
                    Show all supporting details in Full digest →
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
                {visibleDetails.map((dt) => (
                  <div key={dt.id} className="p-5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200 max-w-3xl flex-1">
                        {dt.text}
                      </p>
                      <div className="shrink-0">
                        <PageChips
                          pages={dt.pages}
                          ocrWarning={dt.ocrWarning}
              status={dt.verificationStatus}
                          onOpenPage={onOpenPage}
                        />
                      </div>
                    </div>
                    {dt.exact && (
                      <div className="flex items-start justify-between gap-3 rounded-lg bg-slate-50 dark:bg-[#0C1016] border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5">
                        <code className="text-xs font-mono text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-all leading-relaxed">
                          {dt.exact}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyExact(dt.id, dt.exact!)}
                          className="text-xs text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 shrink-0 mt-0.5"
                          title="Copy exact value"
                          aria-label="Copy exact value"
                        >
                          {copiedExactId === dt.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* SPEC §3 SECTION 4: WHAT TO DO */}
          {visibleActions.length > 0 && (
            <section className="space-y-4 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <div className="flex flex-wrap items-start justify-between gap-3"><div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  4. What to do
                </h2>
                <p data-no-speak className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Recommended actions in the sequence the book presents them, with when each applies.
                </p>
              </div>
                <ListenButton />
              </div>

              <ol className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
                {visibleActions.map((act, idx) => (
                  <li key={act.id} className="p-5 space-y-1.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-baseline gap-2.5 min-w-0 flex-1 max-w-3xl">
                        <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}.
                        </span>
                        <p className="text-sm font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                          {act.action}
                        </p>
                      </div>
                      <div className="shrink-0">
                        <PageChips
                          pages={act.pages}
                          ocrWarning={act.ocrWarning}
              status={act.verificationStatus}
                          onOpenPage={onOpenPage}
                        />
                      </div>
                    </div>
                    <p className="pl-7 text-xs leading-relaxed text-slate-600 dark:text-slate-400 max-w-3xl">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        When it applies:
                      </span>{' '}
                      {act.when}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* SPEC §3 SECTION 5: WATCH OUT */}
          {visibleWatchOuts.length > 0 && (
            <section className="space-y-4 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <div className="flex flex-wrap items-start justify-between gap-3"><div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  5. Watch out
                </h2>
                <p data-no-speak className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Mistakes the book explicitly warns against and boundary cases where its advice changes.
                </p>
              </div>
                <ListenButton />
              </div>

              <ul className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
                {visibleWatchOuts.map((wo) => (
                  <li key={wo.id} className="p-5 flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1 max-w-3xl">
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                        {wo.text}
                      </p>
                    </div>
                    <div className="shrink-0">
                      <PageChips
                        pages={wo.pages}
                        ocrWarning={wo.ocrWarning}
              status={wo.verificationStatus}
                        onOpenPage={onOpenPage}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* SPEC §3 SECTION 6: CHAPTER MAP (Full digest only, with expandable 3-5 sentence per-chapter summary!) */}
          {depth === 'full' && digest.chapter_map.length > 0 && (
            <section className="space-y-4 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <div className="flex flex-wrap items-start justify-between gap-3"><div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  6. Chapter map
                </h2>
                <p data-no-speak className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  What each chapter holds and why you would open it. Expand any chapter for a 3–5 sentence summary.
                </p>
              </div>
                <ListenButton />
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922]">
                {digest.chapter_map.map((cm, idx) => {
                  const isOpen = Boolean(expandedChapters[idx]);
                  const pageLabel =
                    cm.pages[0] === cm.pages[1]
                      ? `p.${cm.pages[0]}`
                      : `p.${cm.pages[0]}–${cm.pages[1]}`;
                  return (
                    <div key={idx} className="p-5 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1 max-w-3xl">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
                              {String(idx + 1).padStart(2, '0')}.
                            </span>
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {cm.chapter}
                            </h3>
                            {digest.book_type === 'mixed' && cm.type && (
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                · {BOOK_TYPE_META[cm.type].label}
                              </span>
                            )}
                          </div>
                          {cm.textRemoved ? (
                            <p
                              data-speak-as={CONFIDENCE_PHRASES.textRemoved}
                              className="pl-7 text-xs font-medium text-amber-700 dark:text-amber-400"
                            >
                              Description removed: the page check did not support it.
                            </p>
                          ) : (
                            <p className="pl-7 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                              {cm.line} <UnconfirmedBadge status={cm.verificationStatus} />
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          {cm.chapter_summary && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedChapters((prev) => ({ ...prev, [idx]: !prev[idx] }))
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                            >
                              {isOpen ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                              Chapter summary
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenPage(cm.pages[0])}
                            className="font-mono text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap tabular-nums"
                          >
                            {pageLabel} →
                          </button>
                        </div>
                      </div>

                      {isOpen && cm.chapter_summary && (
                        <div className="ml-7 rounded-lg bg-slate-50 dark:bg-[#0E131B] border border-slate-200/70 dark:border-slate-800 p-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300 max-w-3xl">
                          {cm.chapter_summary} <UnconfirmedBadge status={cm.verificationStatus} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* SPEC §3 SECTION 7: BEYOND THE BOOK (Collapsed by default, never mixed above) */}
      {digest.beyond_the_book && digest.beyond_the_book.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#10151D]">
          <button
            type="button"
            onClick={() => setBeyondOpen((v) => !v)}
            aria-expanded={beyondOpen}
            className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left"
          >
            <div className="flex items-center gap-2 min-w-0">
              {beyondOpen ? (
                <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
              )}
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                7. Beyond the book
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                · Context added from outside this book (never mixed into sections above)
              </span>
            </div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
              {beyondOpen ? 'Hide' : 'Show'}
            </span>
          </button>

          {beyondOpen && (
            <div className="px-5 pb-5 pt-1 border-t border-slate-200/70 dark:border-slate-800 space-y-2.5">
              <ul className="space-y-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300 max-w-3xl">
                {digest.beyond_the_book.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <Layers className="w-3.5 h-3.5 text-slate-400 mt-1 shrink-0" />
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
    </ShowUnconfirmedContext.Provider>
  );
};
