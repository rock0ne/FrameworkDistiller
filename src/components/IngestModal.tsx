import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ClipboardPaste,
  FileUp,
  Globe,
  Loader2,
  ScanText,
  Sparkles,
  WifiOff,
  X,
  Minus,
  Maximize2,
  CheckCircle2,
} from 'lucide-react';
import { PdfOcrRepairPanel } from './PdfOcrRepairPanel';
import type { OcrMiniProgress } from './PdfOcrRepairPanel';
import { LENS_META } from '../types';
import type {
  DocumentSection,
  ExtractionManifest,
  Flashcard,
  GraphEdge,
  GraphNode,
  QuizQuestion,
  StudyDocument,
  StudyLens,
} from '../types';
import { computeSha256Hex } from '../lib/db';
import { splitIntoSections } from '../lib/localExtract';
import {
  runDigestFirstDistillation,
  runOfflineDigestFirstDistillation,
} from '../lib/distillationEngine';
import { safeFetchJson } from '../lib/api';
import { parseFileInBrowser } from '../lib/clientParser';
import type { ClientParsedDocument } from '../lib/clientParser';

export type IngestTab = 'file' | 'ocr' | 'paste' | 'official';

/** Keeps the parser's record of unread pages on the saved document. */
function withExtraction<T extends { document: StudyDocument }>(
  result: T,
  extraction: ExtractionManifest | undefined
): T {
  return extraction ? { ...result, document: { ...result.document, extraction } } : result;
}

interface IngestModalProps {
  open: boolean;
  onClose: () => void;
  existingNodes: GraphNode[];
  existingDocuments?: StudyDocument[];
  isOnline: boolean;
  initialTab?: IngestTab;
  onIngestComplete: (payload: {
    document: StudyDocument;
    nodes: GraphNode[];
    edges: GraphEdge[];
    flashcards: Flashcard[];
    quizzes: QuizQuestion[];
  }) => void;
}

const OFFICIAL_PRESETS = [
  {
    label: 'NIST CSF 2.0 (OSCAL JSON)',
    title: 'NIST Cybersecurity Framework (CSF) 2.0',
    version: '2.0 OSCAL',
    publicationDate: '2024-02-26',
    url: 'https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/CSF/v2.0/json/NIST_CSF_v2.0_catalog.json',
  },
  {
    label: 'NIST AI RMF 1.0 (Official PDF)',
    title: 'NIST AI Risk Management Framework (AI RMF 1.0)',
    version: '1.0',
    publicationDate: '2023-01-26',
    url: 'https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf',
  },
  {
    label: 'NIST SP 800-53 Rev. 5 (OSCAL JSON)',
    title: 'NIST SP 800-53 Rev. 5 Security & Privacy Controls',
    version: 'Rev. 5 OSCAL',
    publicationDate: '2020-09-23',
    url: 'https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/SP800-53/rev5/json/NIST_SP-800-53_rev5_catalog.json',
  },
  {
    label: 'NIST SP 800-161 Rev. 1 (Official PDF)',
    title: 'NIST SP 800-161 Rev. 1 C-SCRM',
    version: 'Rev. 1 Update 1',
    publicationDate: '2024-11-01',
    url: 'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-161r1-upd1.pdf',
  },
];

export const IngestModal: React.FC<IngestModalProps> = ({
  open,
  onClose,
  existingNodes,
  existingDocuments = [],
  isOnline,
  initialTab = 'file',
  onIngestComplete,
}) => {
  const [tab, setTab] = useState<IngestTab>(initialTab);
  const [lens, setLens] = useState<StudyLens>('audit');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [ocrHandoffFile, setOcrHandoffFile] = useState<File | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [title, setTitle] = useState('');
  const [version, setVersion] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [officialUrl, setOfficialUrl] = useState('');
  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [parsedRecovery, setParsedRecovery] = useState<
    (ClientParsedDocument & { sourceUrl?: string }) | null
  >(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Minimised: the modal stays mounted (so a running OCR job keeps going) but is hidden,
  // and a small progress pill lets the user carry on elsewhere in the app and come back.
  const [minimized, setMinimized] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<OcrMiniProgress | null>(null);
  const [finishedWhileMinimized, setFinishedWhileMinimized] = useState(false);
  const wasBusyRef = useRef(false);

  React.useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError(null);
    } else {
      setMinimized(false);
      setFinishedWhileMinimized(false);
    }
  }, [open, initialTab]);

  const anyBusy = Boolean(busyStep) || ocrBusy;
  React.useEffect(() => {
    if (wasBusyRef.current && !anyBusy && minimized) setFinishedWhileMinimized(true);
    wasBusyRef.current = anyBusy;
  }, [anyBusy, minimized]);

  if (!open) return null;

  const restore = () => {
    setMinimized(false);
    setFinishedWhileMinimized(false);
  };

  const isModalBusy = Boolean(busyStep) || ocrBusy;

  const resetForm = () => {
    setSelectedFile(null);
    setOcrHandoffFile(null);
    setTitle('');
    setVersion('');
    setPastedText('');
    setOfficialUrl('');
    setError(null);
    setParsedRecovery(null);
    setBusyStep(null);
  };

  const saveLocallyFromParsed = async (
    parsed: ClientParsedDocument & { sourceUrl?: string }
  ) => {
    const result = await runOfflineDigestFirstDistillation({
      docTitle: parsed.title,
      versionStr: parsed.version,
      publicationDate: parsed.publicationDate,
      sourceUrl: parsed.sourceUrl,
      format: parsed.format,
      sha256: parsed.sha256,
      lens,
      sections: parsed.sections,
      existingNodes,
      otherDocuments: existingDocuments,
      onProgress: (msg) => setBusyStep(msg),
    });
    onIngestComplete(withExtraction(result, parsed.extraction));
    resetForm();
    onClose();
  };

  const handleImportFromOcr = async (
    parsed: ClientParsedDocument,
    mode: 'local' | 'ai'
  ) => {
    if (mode === 'local') {
      try {
        await saveLocallyFromParsed(parsed);
      } finally {
        setBusyStep(null);
      }
      return;
    }

    setBusyStep(
      `Running chapter-by-chapter Book Digest & distillation across ${parsed.sections.length} OCR-repaired pages...`
    );
    try {
      const artifacts = await runDigestFirstDistillation({
        docTitle: parsed.title,
        versionStr: parsed.version,
        publicationDate: parsed.publicationDate,
        format: parsed.format,
        sha256: parsed.sha256,
        charCount: parsed.charCount,
        lens,
        sections: parsed.sections,
        existingNodes,
        otherDocuments: existingDocuments,
        onProgress: (msg) => setBusyStep(msg),
      });

      onIngestComplete(withExtraction(artifacts, parsed.extraction));
      resetForm();
      onClose();
    } finally {
      setBusyStep(null);
    }
  };

  const runIngestion = async (mode: 'ai' | 'local') => {
    setError(null);
    let parsedForRecovery: (ClientParsedDocument & { sourceUrl?: string }) | null = null;
    try {
      let extractedTitle = title.trim();
      let extractedVersion = version.trim() || 'Local copy';
      let publicationDate = 'Imported';
      let sourceUrl: string | undefined;
      let format = 'txt';
      let sha256 = '';
      let charCount = 0;
      let sections: DocumentSection[] = [];
      let extraction: ExtractionManifest | undefined;

      if (tab === 'file') {
        if (!selectedFile) {
          setError('Choose a document file first (PDF, DOCX, Markdown, TXT, HTML, JSON, RTF, or CSV).');
          return;
        }

        // Parse ALL formats (including large 10+ MB PDFs & DOCX) locally in browser first
        // so uploads never hit server proxy size caps and work 100% offline.
        try {
          const localParsed = await parseFileInBrowser(
            selectedFile,
            { title: extractedTitle || undefined, version: version.trim() || undefined },
            (msg) => setBusyStep(msg)
          );
          extractedTitle = localParsed.title;
          extractedVersion = localParsed.version;
          publicationDate = localParsed.publicationDate;
          format = localParsed.format;
          sha256 = localParsed.sha256;
          charCount = localParsed.charCount;
          sections = localParsed.sections;
          extraction = localParsed.extraction;
        } catch (localErr) {
          const localMsg =
            localErr instanceof Error ? localErr.message : 'Local browser parsing failed.';
          const lowerLocal = localMsg.toLowerCase();
          const isUnparseableContent =
            lowerLocal.includes('no readable text layer') ||
            lowerLocal.includes('image-only') ||
            lowerLocal.includes('not appear to be a valid pdf') ||
            lowerLocal.includes('appears to be empty') ||
            lowerLocal.includes('contained no extractable text');
          const canFallbackToServer =
            mode === 'ai' &&
            !isUnparseableContent &&
            isOnline &&
            selectedFile.size <= 8 * 1024 * 1024;

          if (!canFallbackToServer) {
            throw new Error(localMsg);
          }

          setBusyStep(`Retrying ${selectedFile.name} with server parser...`);
          const formData = new FormData();
          formData.append('file', selectedFile);
          if (extractedTitle) formData.append('title', extractedTitle);
          if (version.trim()) formData.append('version', version.trim());

          const parseJson = await safeFetchJson<{
            title: string;
            version: string;
            publicationDate: string;
            format: string;
            sha256: string;
            charCount: number;
            sections: Array<Omit<DocumentSection, 'id'>>;
            extraction?: ExtractionManifest;
          }>('/api/ingest/file', {
            method: 'POST',
            body: formData,
          });

          extractedTitle = parseJson.title;
          extractedVersion = parseJson.version;
          publicationDate = parseJson.publicationDate;
          format = parseJson.format;
          sha256 = parseJson.sha256;
          charCount = parseJson.charCount;
          extraction = parseJson.extraction;
          sections = parseJson.sections.map((s, idx) => ({
            ...s,
            id: `sec-${Date.now()}-${idx + 1}`,
          }));
        }
      } else if (tab === 'paste') {
        const cleaned = pastedText.trim();
        if (cleaned.length < 40) {
          setError('Paste at least 40 characters of technical text, notes, or transcript.');
          return;
        }
        extractedTitle = extractedTitle || 'Pasted Technical Notes';
        sha256 = await computeSha256Hex(cleaned);
        format = 'md';
        charCount = cleaned.length;
        sections = splitIntoSections(cleaned, `tmp-${Date.now()}`);
      } else {
        if (!officialUrl.trim()) {
          setError('Select an official NIST preset or enter an allowlisted HTTPS document URL.');
          return;
        }
        if (!isOnline) {
          setError('Pulling an official NIST URL requires an active network connection.');
          return;
        }
        setBusyStep('Downloading official source and verifying SHA-256...');
        const urlJson = await safeFetchJson<{
          title: string;
          version: string;
          publicationDate: string;
          sourceUrl?: string;
          format: string;
          sha256: string;
          charCount: number;
          sections: Array<Omit<DocumentSection, 'id'>>;
          extraction?: ExtractionManifest;
        }>(
          '/api/ingest/url',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: officialUrl.trim(),
              title: extractedTitle || undefined,
              version: version.trim() || undefined,
            }),
          },
          { timeoutMs: 45_000, retries: 1 }
        );

        extractedTitle = urlJson.title;
        extractedVersion = urlJson.version;
        publicationDate = urlJson.publicationDate;
        sourceUrl = urlJson.sourceUrl;
        format = urlJson.format;
        sha256 = urlJson.sha256;
        charCount = urlJson.charCount;
        extraction = urlJson.extraction;
        sections = urlJson.sections.map((s, idx) => ({
          ...s,
          id: `sec-${Date.now()}-${idx + 1}`,
        }));
      }

      parsedForRecovery = {
        title: extractedTitle,
        version: extractedVersion,
        publicationDate,
        sourceUrl,
        format,
        sha256,
        charCount,
        sections,
        extraction,
      };
      setParsedRecovery(parsedForRecovery);

      if (mode === 'local') {
        await saveLocallyFromParsed(parsedForRecovery);
        return;
      }

      // Prioritize chapter-by-chapter Book Digest (Point, Core Ideas, Details, Actions, Watch Outs)
      // before deriving study graph, deep processing, commands, flashcards, and quizzes
      const artifacts = await runDigestFirstDistillation({
        docTitle: extractedTitle,
        versionStr: extractedVersion,
        publicationDate,
        sourceUrl,
        format,
        sha256,
        charCount,
        lens,
        sections,
        existingNodes,
        otherDocuments: existingDocuments,
        onProgress: (msg) => setBusyStep(msg),
      });

      onIngestComplete(withExtraction(artifacts, extraction));
      resetForm();
      onClose();
    } catch (err) {
      if (parsedForRecovery) {
        setParsedRecovery(parsedForRecovery);
      }
      setError(err instanceof Error ? err.message : 'Unexpected ingestion error.');
    } finally {
      setBusyStep(null);
    }
  };

  return (
    <>
    <div
      className={`fixed inset-0 z-50 items-center justify-center bg-black/55 p-4 overflow-y-auto ${
        minimized ? 'hidden' : 'flex'
      }`}
      onClick={() => (isModalBusy ? setMinimized(true) : onClose())}
    >
      <div
        className={`w-full ${
          tab === 'ocr' ? 'max-w-3xl' : 'max-w-2xl'
        } rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] shadow-2xl overflow-hidden my-auto transition-[max-width] duration-200`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Ingest &amp; Distill Documentation
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Pin source with SHA-256, repair unsearchable scanned PDFs with OCR, update the knowledge graph, and generate recall cards.
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Minimise ingest window"
            title="Minimise: keep this running and use the rest of the app"
          >
            <Minus className="w-4 h-4" />
            <span className="hidden sm:inline">Minimise</span>
          </button>
          <button
            type="button"
            disabled={isModalBusy}
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
            aria-label="Close ingest modal"
          >
            <X className="w-4 h-4" />
          </button>
          </div>
        </div>

        {/* Source mode selector */}
        <div className="px-6 pt-4 overflow-x-auto">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            {[
              { id: 'file' as const, label: 'Upload File', icon: FileUp },
              { id: 'ocr' as const, label: 'Fix / OCR PDF', icon: ScanText },
              { id: 'paste' as const, label: 'Paste Text', icon: ClipboardPaste },
              { id: 'official' as const, label: 'Official NIST URL', icon: Globe },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isModalBusy}
                  onClick={() => {
                    setTab(item.id);
                    setError(null);
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    tab === item.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {tab === 'ocr' && (
            <PdfOcrRepairPanel
              isOnline={isOnline}
              initialFile={ocrHandoffFile}
              onImportParsed={handleImportFromOcr}
              onBusyChange={setOcrBusy}
              onProgressChange={setOcrProgress}
            />
          )}
          {tab === 'file' && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) {
                  setSelectedFile(dropped);
                  setError(null);
                  setParsedRecovery(null);
                  setTitle(dropped.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
                }
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`cursor-pointer rounded-xl border border-dashed p-6 text-center transition-colors ${
                isDragging
                  ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20'
                  : 'border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600 bg-slate-50/50 dark:bg-slate-900/30'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.md,.markdown,.txt,.html,.htm,.json,.rtf,.csv,.yaml,.yml"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setSelectedFile(f);
                    setError(null);
                    setParsedRecovery(null);
                    setTitle(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
                  }
                  e.target.value = '';
                }}
              />
              <FileUp className="w-6 h-6 mx-auto text-slate-400" />
              {selectedFile ? (
                <div className="mt-2 space-y-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                      {selectedFile.size >= 1024 * 1024
                        ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
                        : `${(selectedFile.size / 1024).toFixed(1)} KB`}{' '}
                      · Local browser parsing · Click to replace
                    </p>
                  </div>
                  {selectedFile.name.toLowerCase().endsWith('.pdf') && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOcrHandoffFile(selectedFile);
                        setError(null);
                        setTab('ocr');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/40 px-2.5 py-1 text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                    >
                      <ScanText className="w-3.5 h-3.5" />
                      Scanned or garbled text? Fix &amp; OCR PDF first
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-2">
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    Drop a document here or click to browse
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    PDF, DOCX, NIST OSCAL JSON, Markdown, TXT, HTML, RTF, CSV · Parsed locally in browser
                  </p>
                </div>
              )}
            </div>
          )}

          {tab === 'paste' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Documentation, RFC Spec, or Lecture Transcript
              </label>
              <textarea
                rows={6}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Paste protocol specifications, NIST control excerpts, audit standards, or transcripts..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
            </div>
          )}

          {tab === 'official' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {OFFICIAL_PRESETS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => {
                      setOfficialUrl(preset.url);
                      setTitle(preset.title);
                      setVersion(preset.version);
                    }}
                    className={`text-left rounded-lg border px-3 py-2.5 transition-colors ${
                      officialUrl === preset.url
                        ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30 text-slate-900 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="text-xs font-medium">{preset.label}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                      {preset.publicationDate}
                    </div>
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Allowlisted Official HTTPS URL (NIST, OWASP, NCSC, BoE, FCA, IIA)
                </label>
                <input
                  type="url"
                  value={officialUrl}
                  onChange={(e) => setOfficialUrl(e.target.value)}
                  placeholder="https://nvlpubs.nist.gov/nistpubs/..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                />
              </div>
            </div>
          )}

          {tab !== 'ocr' && (
            <>
              {/* Metadata & Lens row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Document Title
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., NIST SP 800-63B Digital Identity"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Version / Release Tag (optional)
                  </label>
                  <input
                    type="text"
                    value={version}
                    onChange={(e) => setVersion(e.target.value)}
                    placeholder="e.g., Rev. 4 Draft"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                  />
                </div>
              </div>

              {/* Study Lens selector */}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Processing Lens (frames challenges, comparisons &amp; quiz depth)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(Object.keys(LENS_META) as StudyLens[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setLens(key)}
                      className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                        lens === key
                          ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-semibold whitespace-nowrap">{LENS_META[key].shortLabel}</div>
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {LENS_META[lens].focus}
                </p>
              </div>
            </>
          )}

          {tab !== 'ocr' && error && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200 space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {selectedFile &&
                (selectedFile.name.toLowerCase().endsWith('.pdf') ||
                  selectedFile.type === 'application/pdf') &&
                (error.toLowerCase().includes('no readable text layer') ||
                  error.toLowerCase().includes('image-only') ||
                  error.toLowerCase().includes('ocr')) &&
                !busyStep && (
                  <div className="pl-6 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOcrHandoffFile(selectedFile);
                        setError(null);
                        setTab('ocr');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <ScanText className="w-3.5 h-3.5" />
                      Fix &amp; OCR This PDF Now
                    </button>
                    <span className="text-[11px] text-red-700/85 dark:text-red-300/85">
                      Rebuilds a clean searchable PDF locally so you can download or import it directly.
                    </span>
                  </div>
                )}
              {parsedRecovery && !busyStep && (
                <div className="pl-6 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setError(null);
                      try {
                        await saveLocallyFromParsed(parsedRecovery);
                      } catch (e) {
                        setError(e instanceof Error ? e.message : 'Offline extraction failed.');
                      } finally {
                        setBusyStep(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-red-800 dark:text-red-200 hover:bg-red-100/60 dark:hover:bg-red-950/60"
                  >
                    <WifiOff className="w-3 h-3" />
                    Save {parsedRecovery.sections.length} Parsed Sections Offline Now
                  </button>
                  <span className="text-[11px] text-red-700/80 dark:text-red-300/80">
                    You can always re-distill with AI later inside the document workbench.
                  </span>
                </div>
              )}
            </div>
          )}

          {busyStep && (
            <div className="flex items-center gap-2.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/40 px-3.5 py-2.5 text-xs text-blue-900 dark:text-blue-200">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{busyStep}</span>
            </div>
          )}
        </div>

        {/* Footer actions (hidden on Fix / OCR PDF tab, which has its own Run/Download/Import actions) */}
        {tab !== 'ocr' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-6 py-4">
            <button
              type="button"
              disabled={!!busyStep}
              onClick={() => runIngestion('local')}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <WifiOff className="w-3.5 h-3.5" />
              Offline Local Extract (No AI)
            </button>

            <button
              type="button"
              disabled={!!busyStep || !isOnline}
              onClick={() => runIngestion('ai')}
              className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {busyStep ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Distill with AI &amp; Update Graph
            </button>
          </div>
        )}
      </div>
    </div>

    {minimized && (
      <button
        type="button"
        onClick={restore}
        aria-label="Restore ingest window"
        className="fixed right-4 bottom-4 z-50 flex items-center gap-2.5 rounded-full border border-blue-300 dark:border-blue-800 bg-white dark:bg-[#131922] px-4 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 shadow-2xl hover:bg-blue-50 dark:hover:bg-slate-800 max-w-[calc(100vw-2rem)]"
      >
        {anyBusy ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0 text-blue-600 dark:text-blue-400" />
        ) : finishedWhileMinimized ? (
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <ScanText className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
        )}
        <span className="truncate">
          {anyBusy && ocrProgress
            ? `OCR ${ocrProgress.completed}/${ocrProgress.total} (${ocrProgress.pct}%)${
                ocrProgress.etaMs && ocrProgress.etaMs > 0 ? ` · ~${Math.ceil(ocrProgress.etaMs / 60000)} min left` : ''
              }`
            : anyBusy
              ? busyStep || 'Working…'
              : finishedWhileMinimized
                ? 'Finished: tap to review'
                : 'Ingest & Distill'}
        </span>
        {anyBusy && ocrProgress && (
          <span className="hidden sm:block h-1.5 w-16 rounded-full bg-blue-100 dark:bg-slate-800 overflow-hidden shrink-0">
            <span className="block h-full bg-blue-600" style={{ width: `${Math.max(4, ocrProgress.pct)}%` }} />
          </span>
        )}
        <Maximize2 className="w-3.5 h-3.5 shrink-0 text-slate-400" />
      </button>
    )}
    </>
  );
};
