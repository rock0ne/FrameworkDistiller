import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  Loader2,
  Play,
  RotateCcw,
  ScanText,
  Sparkles,
  Square,
  WifiOff,
} from 'lucide-react';
import type { ClientParsedDocument } from '../lib/clientParser';
import {
  buildOptionsSignature,
  clearOcrCheckpoint,
  inspectFilesForOcr,
  loadOcrCheckpoint,
  runPdfOcrPipeline,
} from '../lib/pdfOcr';
import type {
  OcrCheckpoint,
  OcrEngineMode,
  OcrOptions,
  OcrProgressUpdate,
  OcrRunReport,
  PdfInspectionReport,
  PdfOutputMode,
  TextLayerStrategy,
} from '../lib/pdfOcr';

interface PdfOcrRepairPanelProps {
  isOnline: boolean;
  initialFile?: File | null;
  onImportParsed: (parsed: ClientParsedDocument, mode: 'local' | 'ai') => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
  /** Live OCR progress for the minimised progress pill (null when no run is in progress). */
  onProgressChange?: (p: OcrMiniProgress | null) => void;
}

export interface OcrMiniProgress {
  completed: number;
  total: number;
  pct: number;
  etaMs: number | null;
}

function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export const PdfOcrRepairPanel: React.FC<PdfOcrRepairPanelProps> = ({
  isOnline,
  initialFile,
  onImportParsed,
  onBusyChange,
  onProgressChange,
}) => {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [inspecting, setInspecting] = useState(false);
  const [inspection, setInspection] = useState<PdfInspectionReport | null>(null);
  const [checkpoint, setCheckpoint] = useState<OcrCheckpoint | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // OCR settings exposed per handoff specification
  const [engine, setEngine] = useState<OcrEngineMode>('local-wasm');
  const [strategy, setStrategy] = useState<TextLayerStrategy>('smart');
  const [outputMode, setOutputMode] = useState<PdfOutputMode>('image-invisible-text');
  const [dpi, setDpi] = useState<120 | 150 | 200>(150);
  const [jpegQuality, setJpegQuality] = useState<number>(0.7);
  const [language, setLanguage] = useState<string>('eng');
  const [startPage, setStartPage] = useState<number>(1);
  const [endPage, setEndPage] = useState<number>(1);

  // Run state
  const [running, setRunning] = useState(false);
  const [importingMode, setImportingMode] = useState<'local' | 'ai' | null>(null);
  const [progress, setProgress] = useState<OcrProgressUpdate | null>(null);
  const [report, setReport] = useState<OcrRunReport | null>(null);
  const [selectedSampleIdx, setSelectedSampleIdx] = useState<number>(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastInitialFileRef = useRef<File | null>(null);

  useEffect(() => {
    onBusyChange?.(running || inspecting || importingMode !== null);
  }, [running, inspecting, importingMode, onBusyChange]);

  useEffect(() => {
    if (!onProgressChange) return;
    if (!running || !progress) {
      onProgressChange(null);
      return;
    }
    const total = progress.totalSelectedPages;
    onProgressChange({
      completed: progress.completedCount,
      total,
      pct: total > 0 ? Math.min(100, Math.round((progress.completedCount / total) * 100)) : 0,
      etaMs: progress.etaMs,
    });
  }, [running, progress, onProgressChange]);

  const handleFilesChosen = async (fileList: File[]) => {
    if (!fileList.length) return;
    setSelectedFiles(fileList);
    setInspection(null);
    setCheckpoint(null);
    setReport(null);
    setProgress(null);
    setError(null);
    setInspecting(true);

    try {
      const diag = await inspectFilesForOcr(fileList);
      setInspection(diag);
      setStartPage(1);
      setEndPage(diag.totalPages);

      // Default strategy: if all pages are empty/garbled, smart and replace-all behave identically;
      // if broken OCR layer is detected on >40% of pages, default to Smart Replace.
      setStrategy(
        diag.pagesClean === 0 && !diag.isImageInput ? 'replace-all' : 'smart'
      );

      // Check for an interrupted IndexedDB checkpoint for this exact file
      const saved = await loadOcrCheckpoint(diag.fileSha256);
      if (saved && saved.pages.length > 0 && saved.pages.length < diag.totalPages) {
        setCheckpoint(saved);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not inspect this document.');
    } finally {
      setInspecting(false);
    }
  };

  // Auto-load file handed off from the Upload File tab when a scanned/broken PDF is detected
  useEffect(() => {
    if (initialFile && initialFile !== lastInitialFileRef.current) {
      lastInitialFileRef.current = initialFile;
      void handleFilesChosen([initialFile]);
    }
  }, [initialFile]);

  const currentOptions: OcrOptions = {
    dpi,
    jpegQuality,
    strategy,
    outputMode,
    engine: engine === 'ai-vision' && !isOnline ? 'local-wasm' : engine,
    language,
    startPage,
    endPage,
  };

  const checkpointMatchesOptions =
    checkpoint !== null &&
    inspection !== null &&
    checkpoint.fileSha256 === inspection.fileSha256 &&
    checkpoint.optionsSig === buildOptionsSignature(currentOptions);

  const handleStartOcr = async (useResume: boolean) => {
    if (!inspection || !selectedFiles.length || running) return;
    setError(null);
    setReport(null);
    setSelectedSampleIdx(0);
    setRunning(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (!useResume && checkpoint) {
        await clearOcrCheckpoint(inspection.fileSha256);
        setCheckpoint(null);
      }

      const result = await runPdfOcrPipeline({
        files: selectedFiles,
        inspection,
        options: currentOptions,
        resumeFromCheckpoint: useResume ? checkpoint : null,
        onProgress: (u) => setProgress(u),
        signal: controller.signal,
      });

      setReport(result);
      if (result.cancelled) {
        const latestCp = await loadOcrCheckpoint(inspection.fileSha256);
        setCheckpoint(latestCp);
      } else {
        setCheckpoint(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OCR processing failed.');
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleDownloadPdf = () => {
    if (!report || report.pdfBytes.byteLength === 0) return;
    const copy = new Uint8Array(report.pdfBytes.byteLength);
    copy.set(report.pdfBytes);
    const blob = new Blob([copy.buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = report.outputFileName;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDirectImport = async (mode: 'local' | 'ai') => {
    if (!report || report.sections.length === 0 || importingMode) return;
    setError(null);
    setImportingMode(mode);
    try {
      const cleanTitle = report.fileName
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      const parsed: ClientParsedDocument = {
        title: cleanTitle || 'OCR Repaired Document',
        version: 'OCR Searchable',
        publicationDate: 'Local OCR',
        format: 'pdf',
        sha256: report.fileSha256,
        charCount: report.sections.reduce((sum, s) => sum + s.content.length, 0),
        sections: report.sections,
      };
      await onImportParsed(parsed, mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import OCR document into library.');
    } finally {
      setImportingMode(null);
    }
  };

  const pct =
    progress && progress.totalSelectedPages > 0
      ? Math.min(100, Math.round((progress.completedCount / progress.totalSelectedPages) * 100))
      : 0;

  const activeSample = report?.samplePreviews[selectedSampleIdx] ?? null;

  return (
    <div className="space-y-4">
      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!running) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (running) return;
          const dropped = Array.from(e.dataTransfer.files || []);
          if (dropped.length) void handleFilesChosen(dropped);
        }}
        onClick={() => !running && fileInputRef.current?.click()}
        className={`cursor-pointer rounded-xl border border-dashed p-5 text-center transition-colors ${
          running ? 'opacity-60 pointer-events-none' : ''
        } ${
          isDragging
            ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20'
            : 'border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600 bg-slate-50/50 dark:bg-slate-900/30'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp"
          className="hidden"
          onChange={(e) => {
            const list = Array.from(e.target.files || []);
            if (list.length) void handleFilesChosen(list);
            e.target.value = '';
          }}
        />
        <ScanText className="w-6 h-6 mx-auto text-blue-600 dark:text-blue-400" />
        {inspection ? (
          <div className="mt-2">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {inspection.fileName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {inspection.totalPages} {inspection.totalPages === 1 ? 'page' : 'pages'} ·{' '}
              {formatBytes(inspection.fileSizeBytes)} · Click to choose another file
            </p>
          </div>
        ) : (
          <div className="mt-2">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Drop a scanned/unsearchable PDF or scanned page images
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Fixes PDFs with missing or garbled OCR layers locally in your browser — never overwrites your original file
            </p>
          </div>
        )}
      </div>

      {inspecting && (
        <div className="flex items-center gap-2.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/40 px-3.5 py-2.5 text-xs text-blue-900 dark:text-blue-200">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>Auditing every page for missing or garbled text layers...</span>
        </div>
      )}

      {/* Searchability Audit Report */}
      {inspection && !inspecting && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Pre-Flight Searchability Audit
            </span>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {inspection.pagesWithNoText} empty · {inspection.pagesWithGarbledText} garbled ·{' '}
              {inspection.pagesClean} readable
            </span>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {inspection.isImageInput
              ? `Ready to OCR ${inspection.totalPages} scanned image(s) and bundle them into a searchable PDF.`
              : inspection.pagesWithNoText === inspection.totalPages
                ? `No text layer detected across all ${inspection.totalPages} pages (full scan). Full OCR is required to make this document searchable.`
                : inspection.pagesWithGarbledText > 0 || inspection.pagesWithNoText > 0
                  ? `Detected ${inspection.pagesWithNoText} pages with no text and ${inspection.pagesWithGarbledText} pages with garbled OCR noise. Smart Replace will rebuild broken pages and preserve ${inspection.pagesClean} clean pages.`
                  : `All ${inspection.totalPages} pages already contain readable text. Use "Replace All Pages" only if you want to regenerate the text layer from scratch.`}
          </p>

          {checkpoint && !running && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-xs">
              <span className="text-blue-700 dark:text-blue-300 font-medium tabular-nums">
                Saved checkpoint found: {checkpoint.pages.length} of {checkpoint.totalPages} pages already completed.
              </span>
              <div className="flex items-center gap-2">
                {checkpointMatchesOptions && (
                  <button
                    type="button"
                    onClick={() => handleStartOcr(true)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                  >
                    <Play className="w-3 h-3" />
                    Resume from Page {checkpoint.pages.length + 1}
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await clearOcrCheckpoint(inspection.fileSha256);
                    setCheckpoint(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  Discard
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* OCR Settings Panel */}
      {inspection && !inspecting && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4">
          {/* OCR Engine */}
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              OCR Engine
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={running}
                onClick={() => setEngine('local-wasm')}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  engine === 'local-wasm'
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                Local Browser (Private)
              </button>
              <button
                type="button"
                disabled={running || !isOnline}
                onClick={() => setEngine('ai-vision')}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                  engine === 'ai-vision'
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                AI Vision (Code/Tables)
              </button>
            </div>
          </div>

          {/* Text Layer Replacement */}
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Existing Text Layer
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={running}
                onClick={() => setStrategy('smart')}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  strategy === 'smart'
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                Smart (Broken Only)
              </button>
              <button
                type="button"
                disabled={running}
                onClick={() => setStrategy('replace-all')}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  strategy === 'replace-all'
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                Replace All Pages
              </button>
            </div>
          </div>

          {/* Output PDF Format */}
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Output PDF Format
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={running}
                onClick={() => setOutputMode('image-invisible-text')}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  outputMode === 'image-invisible-text'
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                Images + Invisible Text
              </button>
              <button
                type="button"
                disabled={running}
                onClick={() => setOutputMode('text-only')}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  outputMode === 'text-only'
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                Text-Only (Compact)
              </button>
            </div>
          </div>

          {/* DPI & JPEG Quality */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Scan DPI
              </label>
              <select
                disabled={running}
                value={dpi}
                onChange={(e) => setDpi(Number(e.target.value) as 120 | 150 | 200)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono"
              >
                <option value={120}>120 DPI (Compact)</option>
                <option value={150}>150 DPI (Balanced)</option>
                <option value={200}>200 DPI (High)</option>
              </select>
            </div>

            {outputMode === 'image-invisible-text' ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  JPEG Quality
                </label>
                <select
                  disabled={running}
                  value={jpegQuality}
                  onChange={(e) => setJpegQuality(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono"
                >
                  <option value={0.6}>60% (Smallest)</option>
                  <option value={0.7}>70% (Recommended)</option>
                  <option value={0.8}>80% (Sharpest)</option>
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  OCR Language
                </label>
                <select
                  disabled={running || engine === 'ai-vision'}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="eng">English (eng)</option>
                  <option value="fra">French (fra)</option>
                  <option value="deu">German (deu)</option>
                  <option value="spa">Spanish (spa)</option>
                </select>
              </div>
            )}
          </div>

          {/* Page Range (Great for testing 1-5 pages on a 261-page book) */}
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-medium text-slate-700 dark:text-slate-300">Page Range:</span>
              <input
                type="number"
                min={1}
                max={inspection.totalPages}
                disabled={running}
                value={startPage}
                onChange={(e) =>
                  setStartPage(Math.max(1, Math.min(inspection.totalPages, Number(e.target.value) || 1)))
                }
                className="w-16 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
              <span>to</span>
              <input
                type="number"
                min={startPage}
                max={inspection.totalPages}
                disabled={running}
                value={endPage}
                onChange={(e) =>
                  setEndPage(
                    Math.max(startPage, Math.min(inspection.totalPages, Number(e.target.value) || inspection.totalPages))
                  )
                }
                className="w-16 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
              {inspection.totalPages > 10 && (
                <button
                  type="button"
                  disabled={running}
                  onClick={() => {
                    setStartPage(1);
                    setEndPage(Math.min(5, inspection.totalPages));
                  }}
                  className="text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                >
                  Test first 5 pages
                </button>
              )}
              {(startPage !== 1 || endPage !== inspection.totalPages) && (
                <button
                  type="button"
                  disabled={running}
                  onClick={() => {
                    setStartPage(1);
                    setEndPage(inspection.totalPages);
                  }}
                  className="text-slate-500 hover:underline whitespace-nowrap"
                >
                  All ({inspection.totalPages})
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {running ? (
                <button
                  type="button"
                  onClick={handleCancel}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5" />
                  Pause &amp; Save Progress
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleStartOcr(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  {report ? 'Re-Run OCR' : `Fix & OCR (${endPage - startPage + 1} ${endPage - startPage === 0 ? 'page' : 'pages'})`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Live Progress */}
      {running && progress && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-medium text-blue-900 dark:text-blue-200">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>{progress.message}</span>
            </div>
            <span className="font-mono tabular-nums text-blue-800 dark:text-blue-300">
              {progress.completedCount}/{progress.totalSelectedPages} ({pct}%)
            </span>
          </div>

          <div className="h-2 w-full rounded-full bg-blue-200/70 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-200"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
            <span>
              OCR&apos;d: {progress.ocrPagesCount} · Kept native: {progress.keptNativeCount} · Low-text warnings:{' '}
              {progress.lowTextPagesCount}
            </span>
            <span>
              Elapsed: {formatDuration(progress.elapsedMs)}
              {progress.etaMs !== null && progress.etaMs > 0
                ? ` · Est. remaining: ${formatDuration(progress.etaMs)}`
                : ''}
            </span>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Completion Report + Sample Visual Compare + Direct Import */}
      {report && !running && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                {report.cancelled ? 'Paused OCR Partial Output Ready' : 'Searchable PDF Built & Verified'}
              </span>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {formatBytes(report.outputSizeBytes)} · {formatDuration(report.durationMs)}
            </span>
          </div>

          {/* Report Summary Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-slate-100 dark:border-slate-800/80 p-2.5">
              <div className="text-slate-500 dark:text-slate-400">Pages Processed</div>
              <div className="mt-0.5 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {report.processedPages}
              </div>
            </div>
            <div className="rounded-lg border border-slate-100 dark:border-slate-800/80 p-2.5">
              <div className="text-slate-500 dark:text-slate-400">OCR Rebuilt</div>
              <div className="mt-0.5 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {report.ocrPagesCount}
              </div>
            </div>
            <div className="rounded-lg border border-slate-100 dark:border-slate-800/80 p-2.5">
              <div className="text-slate-500 dark:text-slate-400">Low-Text Pages</div>
              <div className="mt-0.5 text-base font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {report.lowTextPages.length}
              </div>
            </div>
            <div className="rounded-lg border border-slate-100 dark:border-slate-800/80 p-2.5">
              <div className="text-slate-500 dark:text-slate-400">Extractable Sections</div>
              <div className="mt-0.5 text-base font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {report.sections.length}
              </div>
            </div>
          </div>

          {report.lowTextPages.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>{report.lowTextPages.length} page(s) had under 20 characters</strong> (often chapter dividers, cover art, or diagram-only pages):{' '}
                <span className="font-mono">
                  {report.lowTextPages
                    .slice(0, 18)
                    .map((p) => `p.${p}`)
                    .join(', ')}
                  {report.lowTextPages.length > 18 ? ` (+${report.lowTextPages.length - 18} more)` : ''}
                </span>
                .
              </div>
            </div>
          )}

          {/* Side-by-Side Visual Accuracy Check (Sample Pages) */}
          {report.samplePreviews.length > 0 && activeSample && (
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <Eye className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Accuracy Spot-Check (Image vs. Extracted Text)</span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {report.samplePreviews.map((s, idx) => (
                    <button
                      key={s.pageNumber}
                      type="button"
                      onClick={() => setSelectedSampleIdx(idx)}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono tabular-nums transition-colors ${
                        idx === selectedSampleIdx
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      p.{s.pageNumber}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B0F14] p-2 flex items-center justify-center max-h-60 overflow-hidden">
                  <img
                    src={activeSample.previewDataUrl}
                    alt={`Scanned page ${activeSample.pageNumber} visual preview`}
                    className="max-h-56 w-auto object-contain rounded"
                  />
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F14] p-3 max-h-60 overflow-y-auto space-y-1.5">
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    Page {activeSample.pageNumber} ·{' '}
                    {activeSample.source === 'ocr' ? 'OCR Rebuilt' : 'Kept Native'} ·{' '}
                    {activeSample.charCount} chars
                  </div>
                  <pre className="text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                    {activeSample.text || '(No readable text detected on this page)'}
                  </pre>
                </div>
              </div>
            </div>
          )}

          {/* Output Actions: Download Fixed PDF OR Import Directly to Library */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={report.pdfBytes.byteLength === 0}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download Fixed PDF ({formatBytes(report.outputSizeBytes)})
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={report.sections.length === 0 || importingMode !== null}
                onClick={() => handleDirectImport('local')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
              >
                {importingMode === 'local' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5" />
                )}
                Import Offline
              </button>
              <button
                type="button"
                disabled={report.sections.length === 0 || !isOnline || importingMode !== null}
                onClick={() => handleDirectImport('ai')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
              >
                {importingMode === 'ai' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                Import &amp; Distill with AI
              </button>
            </div>
          </div>
        </div>
      )}

      {!inspection && !inspecting && (
        <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 p-3.5 text-xs text-slate-600 dark:text-slate-400 space-y-1">
          <p className="font-medium text-slate-800 dark:text-slate-200">
            How Fix / OCR PDF works:
          </p>
          <p>
            1. Audits every page to spot missing text layers (like full scans) or broken scanner OCR noise.
          </p>
          <p>
            2. Renders broken pages locally and embeds a clean invisible text layer (PDF render mode 3) into a brand-new searchable PDF — or builds a compact text-only PDF.
          </p>
          <p>
            3. Saves progress per page so large 100–300 page books can pause and resume cleanly, then lets you download the fixed PDF or import it straight into your study library.
          </p>
        </div>
      )}
    </div>
  );
};
