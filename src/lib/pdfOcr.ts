import {
  PDFDocument,
  StandardFonts,
  TextRenderingMode,
  rgb,
  setTextRenderingMode,
} from 'pdf-lib';
import type { DocumentSection } from '../types';
import { computeSha256Hex } from './db';
import { safeFetchJson } from './api';
import { isOcrNoiseLine, pickCleanSectionTitle, sanitizeExtractedText } from './textClean';

export type OcrEngineMode = 'local-wasm' | 'ai-vision';
export type TextLayerStrategy = 'smart' | 'replace-all';
export type PdfOutputMode = 'image-invisible-text' | 'text-only';

export interface OcrOptions {
  dpi: 120 | 150 | 200;
  jpegQuality: number; // 0.55 - 0.85
  strategy: TextLayerStrategy;
  outputMode: PdfOutputMode;
  engine: OcrEngineMode;
  language: string; // e.g. 'eng', 'fra', 'deu', 'spa'
  startPage?: number;
  endPage?: number;
}

export interface OcrTextLine {
  text: string;
  /** Bounding box in rendered image pixels (origin top-left) */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  confidence?: number;
}

export interface PageDiagnostic {
  pageNumber: number;
  existingCharCount: number;
  existingWordCount: number;
  noiseRatio: number;
  status: 'empty' | 'garbled' | 'clean';
  sampleText: string;
}

export interface PdfInspectionReport {
  fileName: string;
  fileSha256: string;
  fileSizeBytes: number;
  totalPages: number;
  pagesWithNoText: number;
  pagesWithGarbledText: number;
  pagesClean: number;
  pageDiagnostics: PageDiagnostic[];
  isImageInput: boolean;
}

export interface OcrSamplePreview {
  pageNumber: number;
  previewDataUrl: string;
  text: string;
  source: 'ocr' | 'kept-native';
  charCount: number;
  lowTextWarning: boolean;
}

export interface OcrProgressUpdate {
  currentPage: number;
  totalSelectedPages: number;
  completedCount: number;
  ocrPagesCount: number;
  keptNativeCount: number;
  lowTextPagesCount: number;
  elapsedMs: number;
  etaMs: number | null;
  phase: 'init' | 'processing' | 'building-pdf' | 'done';
  message: string;
}

export interface OcrRunReport {
  fileName: string;
  outputFileName: string;
  fileSha256: string;
  totalPages: number;
  processedPages: number;
  ocrPagesCount: number;
  keptNativeCount: number;
  lowTextPages: number[];
  outputSizeBytes: number;
  durationMs: number;
  cancelled: boolean;
  pdfBytes: Uint8Array;
  sections: DocumentSection[];
  samplePreviews: OcrSamplePreview[];
}

export interface OcrCheckpointPage {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  imageWidthPx: number;
  imageHeightPx: number;
  source: 'ocr' | 'kept-native';
  text: string;
  lines: OcrTextLine[];
  charCount: number;
  lowTextWarning: boolean;
  jpegBytes?: Uint8Array;
  previewDataUrl?: string;
}

export interface OcrCheckpoint {
  key: string;
  fileSha256: string;
  fileName: string;
  totalPages: number;
  optionsSig: string;
  updatedAt: number;
  pages: OcrCheckpointPage[];
}

// --- IndexedDB Checkpoint Store for Resumable Long-Book OCR (e.g. 261-page manuals) ---

const OCR_DB_NAME = 'framework-distiller-ocr-db';
const OCR_DB_VERSION = 1;
const OCR_STORE_NAME = 'checkpoints';

function openOcrDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OCR_DB_NAME, OCR_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OCR_STORE_NAME)) {
        db.createObjectStore(OCR_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function buildOptionsSignature(opts: OcrOptions): string {
  return `${opts.dpi}:${Math.round(opts.jpegQuality * 100)}:${opts.strategy}:${opts.outputMode}:${opts.engine}:${opts.language}:${opts.startPage ?? 1}-${opts.endPage ?? 'end'}`;
}

export async function loadOcrCheckpoint(fileSha256: string): Promise<OcrCheckpoint | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openOcrDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(OCR_STORE_NAME, 'readonly');
      const store = tx.objectStore(OCR_STORE_NAME);
      const req = store.get(fileSha256);
      req.onsuccess = () => resolve((req.result as OcrCheckpoint) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveOcrCheckpoint(checkpoint: OcrCheckpoint): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openOcrDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OCR_STORE_NAME, 'readwrite');
      const store = tx.objectStore(OCR_STORE_NAME);
      const req = store.put(checkpoint, checkpoint.fileSha256);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore quota errors gracefully so OCR never aborts on checkpoint write
  }
}

export async function clearOcrCheckpoint(fileSha256: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openOcrDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OCR_STORE_NAME, 'readwrite');
      const store = tx.objectStore(OCR_STORE_NAME);
      const req = store.delete(fileSha256);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore cleanup failures
  }
}

// --- Text Quality & Garbled-Layer Detection (catches scanner noise like "j :E'- 9 rz1") ---

export function evaluatePageTextQuality(rawPageText: string): {
  existingCharCount: number;
  existingWordCount: number;
  noiseRatio: number;
  status: 'empty' | 'garbled' | 'clean';
  cleanedText: string;
} {
  const raw = String(rawPageText || '').replace(/\r\n/g, '\n').trim();
  const nonWsChars = raw.replace(/\s+/g, '');
  if (nonWsChars.length < 18) {
    return {
      existingCharCount: nonWsChars.length,
      existingWordCount: 0,
      noiseRatio: 1,
      status: 'empty',
      cleanedText: '',
    };
  }

  const rawLines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const noisyLines = rawLines.filter((l) => isOcrNoiseLine(l)).length;
  const noiseRatio = rawLines.length > 0 ? noisyLines / rawLines.length : 1;

  const cleanedText = sanitizeExtractedText(raw);
  const realWords = cleanedText.match(/\b[a-zA-Z]{3,}\b/g) ?? [];
  const rawTokens = raw.split(/\s+/).filter(Boolean);
  const weirdTokens = rawTokens.filter((tok) => {
    if (/^[a-zA-Z0-9.,:;!?'"()[\]\-/_]+$/.test(tok)) return false;
    return true;
  }).length;
  const weirdTokenRatio = rawTokens.length > 0 ? weirdTokens / rawTokens.length : 0;

  // Garbled if >38% of lines look like OCR noise, or very few real words survive cleanup,
  // or a high proportion of corrupted symbol tokens appear.
  const isGarbled =
    noiseRatio >= 0.38 ||
    weirdTokenRatio >= 0.25 ||
    realWords.length < 6 ||
    cleanedText.length < Math.min(30, raw.length * 0.35);

  return {
    existingCharCount: nonWsChars.length,
    existingWordCount: realWords.length,
    noiseRatio: Number(noiseRatio.toFixed(2)),
    status: isGarbled ? 'garbled' : 'clean',
    cleanedText,
  };
}

/**
 * Sanitizes text to WinAnsi (ASCII + basic Latin-1) so StandardFonts.Helvetica in pdf-lib
 * never throws encoding errors on smart quotes, dashes, arrows, or non-Latin glyphs.
 */
function toWinAnsiSafe(input: string): string {
  return input
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u00B7\u25CF\u25AA]/g, '*')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2194/g, '<->')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

async function computeFileArrayBufferSha256(buf: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const sample = new TextDecoder('utf-8', { fatal: false }).decode(buf.slice(0, 65536));
  return computeSha256Hex(`${buf.byteLength}:${sample}`);
}

export function isImageFile(file: File): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return (
    file.type.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'].includes(ext)
  );
}

/**
 * Fast pre-flight searchability audit of a PDF (or set of scanned images).
 * Identifies empty pages vs. garbled existing OCR layers vs. clean searchable pages.
 */
export async function inspectFilesForOcr(files: File[]): Promise<PdfInspectionReport> {
  if (!files.length) {
    throw new Error('Select a PDF or one or more scanned document images first.');
  }

  const first = files[0];
  const allImages = files.every(isImageFile);
  if (allImages) {
    const totalSize = files.reduce((s, f) => s + f.size, 0);
    const sig = files.map((f) => `${f.name}:${f.size}:${f.lastModified}`).join('|');
    const sha = await computeSha256Hex(sig);
    const diagnostics: PageDiagnostic[] = files.map((f, idx) => ({
      pageNumber: idx + 1,
      existingCharCount: 0,
      existingWordCount: 0,
      noiseRatio: 1,
      status: 'empty',
      sampleText: f.name,
    }));
    return {
      fileName: files.length === 1 ? first.name : `${first.name.replace(/\.[^.]+$/, '')} (+${files.length - 1} pages)`,
      fileSha256: sha,
      fileSizeBytes: totalSize,
      totalPages: files.length,
      pagesWithNoText: files.length,
      pagesWithGarbledText: 0,
      pagesClean: 0,
      pageDiagnostics: diagnostics,
      isImageInput: true,
    };
  }

  const arrayBuffer = await first.arrayBuffer();
  const headerStr = new TextDecoder('latin1').decode(
    new Uint8Array(arrayBuffer.slice(0, Math.min(1024, arrayBuffer.byteLength)))
  );
  if (!headerStr.includes('%PDF-')) {
    throw new Error(
      'This file does not have a valid %PDF header. Select a PDF or scanned image file (PNG, JPG, WebP).'
    );
  }

  const sha256 = await computeFileArrayBufferSha256(arrayBuffer);
  const { getDocumentProxy, extractText } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(arrayBuffer));

  try {
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(text) ? text : [String(text || '')];
    const diagnostics: PageDiagnostic[] = [];
    let pagesWithNoText = 0;
    let pagesWithGarbledText = 0;
    let pagesClean = 0;

    pages.forEach((pageText, idx) => {
      const q = evaluatePageTextQuality(String(pageText || ''));
      if (q.status === 'empty') pagesWithNoText += 1;
      else if (q.status === 'garbled') pagesWithGarbledText += 1;
      else pagesClean += 1;

      diagnostics.push({
        pageNumber: idx + 1,
        existingCharCount: q.existingCharCount,
        existingWordCount: q.existingWordCount,
        noiseRatio: q.noiseRatio,
        status: q.status,
        sampleText: String(pageText || '').trim().slice(0, 140),
      });
    });

    return {
      fileName: first.name,
      fileSha256: sha256,
      fileSizeBytes: first.size,
      totalPages: pages.length,
      pagesWithNoText,
      pagesWithGarbledText,
      pagesClean,
      pageDiagnostics: diagnostics,
      isImageInput: false,
    };
  } finally {
    const destroyable = pdf as unknown as { destroy?: () => Promise<void> | void };
    if (typeof destroyable.destroy === 'function') {
      try {
        await destroyable.destroy();
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

// --- Canvas Rendering Helpers ---

async function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob> {
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error(`Failed to encode canvas as ${mimeType}.`));
      },
      mimeType,
      quality
    );
  });
}

async function renderImageFileToCanvas(
  file: File,
  maxDimension = 2200
): Promise<{
  canvas: HTMLCanvasElement;
  widthPt: number;
  heightPt: number;
  imageWidthPx: number;
  imageHeightPx: number;
}> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not decode image: ${file.name}`));
      el.src = url;
    });

    let w = img.naturalWidth || 1200;
    let h = img.naturalHeight || 1600;
    if (Math.max(w, h) > maxDimension) {
      const ratio = maxDimension / Math.max(w, h);
      w = Math.round(w * ratio);
      h = Math.round(h * ratio);
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser 2D canvas context unavailable.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    // Map image to standard US Letter width (612 pt) preserving aspect ratio
    const widthPt = 612;
    const heightPt = Math.max(200, Math.round((h / w) * widthPt));
    return { canvas, widthPt, heightPt, imageWidthPx: w, imageHeightPx: h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// --- OCR Recognition Engines (Local Browser WASM + Optional Gemini Vision) ---

interface TesseractLikeBlock {
  paragraphs?: Array<{
    lines?: Array<{
      text?: string;
      confidence?: number;
      bbox?: { x0: number; y0: number; x1: number; y1: number };
    }>;
  }>;
}

function extractLinesFromTesseractResult(
  data: { text?: string; blocks?: TesseractLikeBlock[] | null },
  imgWidth: number,
  imgHeight: number
): { text: string; lines: OcrTextLine[] } {
  const lines: OcrTextLine[] = [];

  if (Array.isArray(data.blocks)) {
    for (const block of data.blocks) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          const cleaned = (line.text || '').replace(/\s+/g, ' ').trim();
          if (!cleaned) continue;
          const b = line.bbox;
          if (b && b.x1 > b.x0 && b.y1 > b.y0) {
            lines.push({
              text: cleaned,
              x0: b.x0,
              y0: b.y0,
              x1: b.x1,
              y1: b.y1,
              confidence: line.confidence,
            });
          }
        }
      }
    }
  }

  const rawText = (data.text || '').replace(/\r\n/g, '\n').trim();
  if (lines.length === 0 && rawText) {
    const rawLines = rawText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const step = imgHeight / Math.max(rawLines.length + 2, 12);
    rawLines.forEach((lineText, idx) => {
      const y0 = Math.round(step * (idx + 1));
      lines.push({
        text: lineText,
        x0: Math.round(imgWidth * 0.06),
        y0,
        x1: Math.round(imgWidth * 0.94),
        y1: Math.round(y0 + step * 0.8),
      });
    });
  }

  const combinedText =
    rawText ||
    lines
      .map((l) => l.text)
      .join('\n')
      .trim();

  return { text: combinedText, lines };
}

async function runAiVisionOcrOnBlob(
  jpegBlob: Blob,
  pageNumber: number,
  imgWidth: number,
  imgHeight: number
): Promise<{ text: string; lines: OcrTextLine[] }> {
  const formData = new FormData();
  formData.append('image', jpegBlob, `page-${pageNumber}.jpg`);
  formData.append('pageNumber', String(pageNumber));

  const res = await safeFetchJson<{
    text?: string;
    lines?: Array<{ text: string; yNorm?: number }>;
  }>(
    '/api/ocr-page',
    {
      method: 'POST',
      body: formData,
    },
    { timeoutMs: 45_000, retries: 1 }
  );

  const rawText = (res.text || '').replace(/\r\n/g, '\n').trim();
  const apiLines = Array.isArray(res.lines) ? res.lines : [];
  const lines: OcrTextLine[] = [];

  if (apiLines.length > 0) {
    const defaultLineHeight = Math.max(18, Math.round(imgHeight / Math.max(apiLines.length + 6, 36)));
    apiLines.forEach((item, idx) => {
      const t = (item.text || '').trim();
      if (!t) return;
      const yNorm =
        typeof item.yNorm === 'number' && item.yNorm >= 0 && item.yNorm <= 1
          ? item.yNorm
          : (idx + 1) / (apiLines.length + 2);
      const y0 = Math.max(0, Math.round(yNorm * imgHeight));
      lines.push({
        text: t,
        x0: Math.round(imgWidth * 0.06),
        y0,
        x1: Math.round(imgWidth * 0.94),
        y1: Math.min(imgHeight, y0 + defaultLineHeight),
      });
    });
  } else if (rawText) {
    const split = rawText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const step = imgHeight / Math.max(split.length + 2, 20);
    split.forEach((t, idx) => {
      const y0 = Math.round(step * (idx + 1));
      lines.push({
        text: t,
        x0: Math.round(imgWidth * 0.06),
        y0,
        x1: Math.round(imgWidth * 0.94),
        y1: Math.round(y0 + step * 0.8),
      });
    });
  }

  return {
    text: rawText || lines.map((l) => l.text).join('\n'),
    lines,
  };
}

// --- New Searchable PDF Assembly (pdf-lib, invisible text layer render_mode=3 OR text-only) ---

function wrapTextToWidth(
  text: string,
  font: { widthOfTextAtSize: (t: string, size: number) => number },
  fontSize: number,
  maxWidth: number
): string[] {
  const safe = toWinAnsiSafe(text);
  if (!safe) return [];
  const words = safe.split(/\s+/);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth || !line) {
      line = candidate;
    } else {
      out.push(line);
      line = w;
    }
  }
  if (line) out.push(line);
  return out;
}

async function assembleSearchablePdf(
  pages: OcrCheckpointPage[],
  outputMode: PdfOutputMode,
  title: string
): Promise<Uint8Array> {
  const outPdf = await PDFDocument.create();
  outPdf.setTitle(toWinAnsiSafe(title) || 'Searchable Document');
  outPdf.setProducer('Framework Distiller Local OCR Studio');
  outPdf.setCreator('Framework Distiller');

  const helvFont = await outPdf.embedFont(StandardFonts.Helvetica);

  for (const p of pages) {
    const widthPt = Math.max(100, p.widthPt || 612);
    const heightPt = Math.max(100, p.heightPt || 792);
    const newPage = outPdf.addPage([widthPt, heightPt]);

    if (outputMode === 'image-invisible-text' && p.jpegBytes && p.jpegBytes.byteLength > 0) {
      const jpgImage = await outPdf.embedJpg(p.jpegBytes);
      newPage.drawImage(jpgImage, {
        x: 0,
        y: 0,
        width: widthPt,
        height: heightPt,
      });

      // Invisible text layer (PDF render_mode=3): searchable & selectable, visually transparent
      newPage.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));

      const scaleX = widthPt / Math.max(1, p.imageWidthPx);
      const scaleY = heightPt / Math.max(1, p.imageHeightPx);

      for (const line of p.lines) {
        const safeText = toWinAnsiSafe(line.text);
        if (!safeText) continue;
        const boxHeightPt = Math.max(5, (line.y1 - line.y0) * scaleY);
        const fontSize = Math.max(5, Math.min(64, boxHeightPt * 0.8));
        const xPt = Math.max(2, Math.min(widthPt - 10, line.x0 * scaleX));
        // Baseline sits ~20% up from the bottom of the OCR bounding box (PDF bottom-left origin)
        const baselineY = Math.max(
          2,
          Math.min(heightPt - fontSize, heightPt - line.y1 * scaleY + boxHeightPt * 0.2)
        );
        try {
          newPage.drawText(safeText, {
            x: xPt,
            y: baselineY,
            size: fontSize,
            font: helvFont,
            color: rgb(0, 0, 0),
          });
        } catch {
          // Skip any unencodable glyph sequence without aborting the PDF build
        }
      }

      newPage.pushOperators(setTextRenderingMode(TextRenderingMode.Fill));
    } else {
      // Compact Text-Only Searchable PDF (clean readable layout, tiny file size)
      const margin = 44;
      const maxWidth = Math.max(120, widthPt - margin * 2);
      const fontSize = 10.5;
      const lineHeight = 14.5;
      let cursorY = heightPt - margin;

      const header = toWinAnsiSafe(`Page ${p.pageNumber}`);
      newPage.drawText(header, {
        x: margin,
        y: cursorY,
        size: 9,
        font: helvFont,
        color: rgb(0.45, 0.45, 0.5),
      });
      cursorY -= 20;

      const rawParagraphs = (p.text || '').split('\n');
      for (const rawLine of rawParagraphs) {
        if (!rawLine.trim()) {
          cursorY -= lineHeight * 0.6;
          if (cursorY < margin) break;
          continue;
        }
        const wrapped = wrapTextToWidth(rawLine, helvFont, fontSize, maxWidth);
        for (const wLine of wrapped) {
          if (cursorY < margin) break;
          try {
            newPage.drawText(wLine, {
              x: margin,
              y: cursorY,
              size: fontSize,
              font: helvFont,
              color: rgb(0.1, 0.12, 0.16),
            });
          } catch {
            // ignore unencodable glyphs
          }
          cursorY -= lineHeight;
        }
        if (cursorY < margin) break;
      }
    }
  }

  return await outPdf.save({ useObjectStreams: true });
}

function buildSamplePageIndices(start: number, end: number): Set<number> {
  const count = end - start + 1;
  const picks = new Set<number>();
  if (count <= 5) {
    for (let p = start; p <= end; p++) picks.add(p);
    return picks;
  }
  for (let i = 0; i < 5; i++) {
    picks.add(start + Math.round((i * (count - 1)) / 4));
  }
  return picks;
}

/**
 * Full OCR + Searchable PDF Rebuild Pipeline:
 * - Renders each PDF page (or scanned image) to canvas at configured DPI
 * - Smart mode keeps clean native text fast and OCRs empty/garbled pages; Replace-All mode OCRs every page
 * - Saves IndexedDB resume checkpoints after every page so long books can pause/cancel and resume cleanly
 * - Outputs a brand-new searchable PDF (never overwrites original) + ready-to-import DocumentSection[]
 */
export async function runPdfOcrPipeline(params: {
  files: File[];
  inspection: PdfInspectionReport;
  options: OcrOptions;
  resumeFromCheckpoint?: OcrCheckpoint | null;
  onProgress?: (update: OcrProgressUpdate) => void;
  signal?: AbortSignal;
}): Promise<OcrRunReport> {
  const { files, inspection, options, resumeFromCheckpoint, onProgress, signal } = params;
  const startedAt = performance.now();

  const totalPages = inspection.totalPages;
  const startPage = Math.max(1, Math.min(totalPages, options.startPage ?? 1));
  const endPage = Math.max(startPage, Math.min(totalPages, options.endPage ?? totalPages));
  const selectedTotal = endPage - startPage + 1;
  const optionsSig = buildOptionsSignature(options);

  const completedMap = new Map<number, OcrCheckpointPage>();
  if (
    resumeFromCheckpoint &&
    resumeFromCheckpoint.fileSha256 === inspection.fileSha256 &&
    resumeFromCheckpoint.optionsSig === optionsSig
  ) {
    for (const p of resumeFromCheckpoint.pages) {
      if (p.pageNumber >= startPage && p.pageNumber <= endPage) {
        completedMap.set(p.pageNumber, p);
      }
    }
  }

  const sampleIndices = buildSamplePageIndices(startPage, endPage);
  let ocrPagesCount = 0;
  let keptNativeCount = 0;
  let lowTextPagesCount = 0;

  for (const p of completedMap.values()) {
    if (p.source === 'ocr') ocrPagesCount += 1;
    else keptNativeCount += 1;
    if (p.lowTextWarning) lowTextPagesCount += 1;
  }

  onProgress?.({
    currentPage: startPage,
    totalSelectedPages: selectedTotal,
    completedCount: completedMap.size,
    ocrPagesCount,
    keptNativeCount,
    lowTextPagesCount,
    elapsedMs: 0,
    etaMs: null,
    phase: 'init',
    message:
      options.engine === 'local-wasm'
        ? `Initializing local in-browser OCR engine (${options.language})...`
        : 'Initializing PDF renderer and AI Vision OCR...',
  });

  type TesseractWorkerLike = {
    recognize: (
      img: Blob | HTMLCanvasElement,
      opts?: Record<string, unknown>,
      output?: Record<string, boolean>
    ) => Promise<{ data: { text?: string; blocks?: TesseractLikeBlock[] | null } }>;
    terminate: () => Promise<unknown>;
  };

  type PdfProxyLike = {
    getPage: (n: number) => Promise<{
      getViewport: (opts: { scale: number }) => { width: number; height: number };
      render: (opts: {
        canvasContext: CanvasRenderingContext2D;
        viewport: { width: number; height: number };
      }) => { promise: Promise<void> };
      getTextContent: () => Promise<{
        items: Array<{ str?: string; transform?: number[]; height?: number; width?: number }>;
      }>;
      cleanup?: () => void;
    }>;
    destroy?: () => Promise<void> | void;
  };

  // Lazily initialize Tesseract Web Worker only when local-wasm is selected and at least one page needs OCR
  let tesseractWorker: TesseractWorkerLike | null = null;

  const ensureTesseractWorker = async (): Promise<TesseractWorkerLike> => {
    if (tesseractWorker) return tesseractWorker;
    const Tesseract = await import('tesseract.js');
    const createWorker =
      Tesseract.createWorker ??
      (Tesseract as unknown as { default?: { createWorker?: typeof Tesseract.createWorker } })
        .default?.createWorker;
    if (!createWorker) {
      throw new Error('Local browser OCR worker could not be loaded.');
    }
    const worker = await createWorker(options.language || 'eng');
    const typedWorker = worker as unknown as TesseractWorkerLike;
    tesseractWorker = typedWorker;
    return typedWorker;
  };

  // Load PDF proxy if PDF input
  let pdfProxy: PdfProxyLike | null = null;

  if (!inspection.isImageInput) {
    const { getDocumentProxy, registerImageDecoders } = await import('unpdf');
    registerImageDecoders();
    const arrBuf = await files[0].arrayBuffer();
    pdfProxy = (await getDocumentProxy(new Uint8Array(arrBuf))) as unknown as PdfProxyLike;
  }

  let cancelled = false;
  let newlyProcessed = 0;
  const newlyStartedAt = performance.now();

  try {
    for (let pageNum = startPage; pageNum <= endPage; pageNum++) {
      if (signal?.aborted) {
        cancelled = true;
        break;
      }

      if (completedMap.has(pageNum)) {
        continue;
      }

      const diag = inspection.pageDiagnostics[pageNum - 1];
      const shouldKeepNative =
        !inspection.isImageInput &&
        options.strategy === 'smart' &&
        diag?.status === 'clean';

      const elapsedMs = Math.round(performance.now() - startedAt);
      const remaining = endPage - pageNum + 1;
      const avgPerPage = newlyProcessed > 0 ? (performance.now() - newlyStartedAt) / newlyProcessed : null;
      const etaMs = avgPerPage !== null ? Math.round(avgPerPage * remaining) : null;

      onProgress?.({
        currentPage: pageNum,
        totalSelectedPages: selectedTotal,
        completedCount: completedMap.size,
        ocrPagesCount,
        keptNativeCount,
        lowTextPagesCount,
        elapsedMs,
        etaMs,
        phase: 'processing',
        message: shouldKeepNative
          ? `Page ${pageNum} of ${endPage}: Keeping clean existing text layer...`
          : `Page ${pageNum} of ${endPage}: Rendering at ${options.dpi} DPI & running OCR...`,
      });

      let widthPt = 612;
      let heightPt = 792;
      let imageWidthPx = 1200;
      let imageHeightPx = 1600;
      let jpegBytes: Uint8Array | undefined;
      let previewDataUrl: string | undefined;
      let pageText = '';
      let pageLines: OcrTextLine[] = [];

      if (inspection.isImageInput) {
        const imgFile = files[pageNum - 1];
        const rendered = await renderImageFileToCanvas(imgFile, options.dpi >= 200 ? 2400 : 1800);
        widthPt = rendered.widthPt;
        heightPt = rendered.heightPt;
        imageWidthPx = rendered.imageWidthPx;
        imageHeightPx = rendered.imageHeightPx;

        const jpegBlob = await canvasToBlob(rendered.canvas, 'image/jpeg', options.jpegQuality);
        if (options.outputMode === 'image-invisible-text') {
          jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
        }
        if (sampleIndices.has(pageNum)) {
          previewDataUrl = rendered.canvas.toDataURL('image/jpeg', 0.65);
        }

        if (options.engine === 'ai-vision') {
          const res = await runAiVisionOcrOnBlob(jpegBlob, pageNum, imageWidthPx, imageHeightPx);
          pageText = res.text;
          pageLines = res.lines;
        } else {
          const worker = await ensureTesseractWorker();
          const pngBlob = await canvasToBlob(rendered.canvas, 'image/png');
          const res = await worker.recognize(pngBlob, {}, { blocks: true, text: true });
          const extracted = extractLinesFromTesseractResult(res.data, imageWidthPx, imageHeightPx);
          pageText = extracted.text;
          pageLines = extracted.lines;
        }
      } else {
        const pdfPage = await pdfProxy!.getPage(pageNum);
        const baseViewport = pdfPage.getViewport({ scale: 1 });
        widthPt = baseViewport.width;
        heightPt = baseViewport.height;

        const needsRender =
          !shouldKeepNative ||
          options.outputMode === 'image-invisible-text' ||
          sampleIndices.has(pageNum);

        let canvas: HTMLCanvasElement | null = null;
        let jpegBlob: Blob | null = null;

        if (needsRender) {
          const scale = options.dpi / 72;
          const viewport = pdfPage.getViewport({ scale });
          imageWidthPx = Math.max(1, Math.round(viewport.width));
          imageHeightPx = Math.max(1, Math.round(viewport.height));

          canvas = document.createElement('canvas');
          canvas.width = imageWidthPx;
          canvas.height = imageHeightPx;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Browser 2D canvas context unavailable.');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, imageWidthPx, imageHeightPx);
          await pdfPage.render({ canvasContext: ctx, viewport }).promise;

          jpegBlob = await canvasToBlob(canvas, 'image/jpeg', options.jpegQuality);
          if (options.outputMode === 'image-invisible-text') {
            jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
          }
          if (sampleIndices.has(pageNum)) {
            previewDataUrl = canvas.toDataURL('image/jpeg', 0.65);
          }
        }

        if (shouldKeepNative) {
          const textContent = await pdfPage.getTextContent();
          const nativePieces: string[] = [];
          const scaleX = imageWidthPx / Math.max(1, widthPt);
          const scaleY = imageHeightPx / Math.max(1, heightPt);
          for (const item of textContent.items || []) {
            const str = (item.str || '').trim();
            if (!str) continue;
            nativePieces.push(str);
            const tr = item.transform || [12, 0, 0, 12, 36, heightPt - 48];
            const fontH = Math.max(8, Math.abs(item.height || tr[3] || 11));
            const xPt = tr[4] || 0;
            const yPt = tr[5] || 0;
            const y1Px = Math.max(0, (heightPt - yPt) * scaleY);
            const y0Px = Math.max(0, y1Px - fontH * scaleY);
            pageLines.push({
              text: str,
              x0: Math.max(0, xPt * scaleX),
              y0: y0Px,
              x1: Math.min(imageWidthPx, (xPt + Math.max(12, item.width || str.length * 6)) * scaleX),
              y1: Math.min(imageHeightPx, y1Px),
            });
          }
          pageText = sanitizeExtractedText(nativePieces.join(' '));
        } else if (options.engine === 'ai-vision' && jpegBlob) {
          const res = await runAiVisionOcrOnBlob(jpegBlob, pageNum, imageWidthPx, imageHeightPx);
          pageText = res.text;
          pageLines = res.lines;
        } else if (canvas) {
          const worker = await ensureTesseractWorker();
          const pngBlob = await canvasToBlob(canvas, 'image/png');
          const res = await worker.recognize(pngBlob, {}, { blocks: true, text: true });
          const extracted = extractLinesFromTesseractResult(res.data, imageWidthPx, imageHeightPx);
          pageText = extracted.text;
          pageLines = extracted.lines;
        }

        if (typeof pdfPage.cleanup === 'function') {
          try {
            pdfPage.cleanup();
          } catch {
            // ignore cleanup errors
          }
        }
      }

      const cleanedFinalText = sanitizeExtractedText(pageText) || pageText.trim();
      const charCount = cleanedFinalText.replace(/\s+/g, '').length;
      const lowTextWarning = charCount < 20;

      const pageResult: OcrCheckpointPage = {
        pageNumber: pageNum,
        widthPt,
        heightPt,
        imageWidthPx,
        imageHeightPx,
        source: shouldKeepNative ? 'kept-native' : 'ocr',
        text: cleanedFinalText,
        lines: pageLines,
        charCount,
        lowTextWarning,
        jpegBytes,
        previewDataUrl,
      };

      completedMap.set(pageNum, pageResult);
      newlyProcessed += 1;
      if (pageResult.source === 'ocr') ocrPagesCount += 1;
      else keptNativeCount += 1;
      if (lowTextWarning) lowTextPagesCount += 1;

      // Persist checkpoint after each page so user can resume if cancelled or browser closes
      await saveOcrCheckpoint({
        key: inspection.fileSha256,
        fileSha256: inspection.fileSha256,
        fileName: inspection.fileName,
        totalPages,
        optionsSig,
        updatedAt: Date.now(),
        pages: Array.from(completedMap.values()).sort((a, b) => a.pageNumber - b.pageNumber),
      });
    }
  } finally {
    if (tesseractWorker) {
      try {
        await tesseractWorker.terminate();
      } catch {
        // ignore termination errors
      }
    }
    if (pdfProxy && typeof pdfProxy.destroy === 'function') {
      try {
        await pdfProxy.destroy();
      } catch {
        // ignore cleanup errors
      }
    }
  }

  const orderedPages = Array.from(completedMap.values()).sort(
    (a, b) => a.pageNumber - b.pageNumber
  );

  onProgress?.({
    currentPage: endPage,
    totalSelectedPages: selectedTotal,
    completedCount: orderedPages.length,
    ocrPagesCount,
    keptNativeCount,
    lowTextPagesCount,
    elapsedMs: Math.round(performance.now() - startedAt),
    etaMs: 0,
    phase: 'building-pdf',
    message: `Assembling new searchable PDF (${orderedPages.length} pages)...`,
  });

  const baseName = inspection.fileName.replace(/\.[^.]+$/, '').replace(/\s+/g, '_');
  const outputFileName = `${baseName}_searchable.pdf`;
  const pdfBytes =
    orderedPages.length > 0
      ? await assembleSearchablePdf(orderedPages, options.outputMode, baseName)
      : new Uint8Array();

  // Clear checkpoint once full requested range finishes cleanly
  if (!cancelled && orderedPages.length >= selectedTotal) {
    await clearOcrCheckpoint(inspection.fileSha256);
  }

  const secPrefix = `ocr-sec-${Date.now()}`;
  const sections: DocumentSection[] = [];
  for (const p of orderedPages) {
    if (p.text.length >= 12) {
      sections.push({
        id: `${secPrefix}-${sections.length + 1}`,
        index: sections.length + 1,
        title: pickCleanSectionTitle(p.text, `Page ${p.pageNumber}`),
        refLabel: `Page ${p.pageNumber}`,
        content: p.text,
      });
    }
  }

  const samplePreviews: OcrSamplePreview[] = orderedPages
    .filter((p) => Boolean(p.previewDataUrl))
    .slice(0, 5)
    .map((p) => ({
      pageNumber: p.pageNumber,
      previewDataUrl: p.previewDataUrl!,
      text: p.text,
      source: p.source,
      charCount: p.charCount,
      lowTextWarning: p.lowTextWarning,
    }));

  const lowTextPages = orderedPages.filter((p) => p.lowTextWarning).map((p) => p.pageNumber);
  const durationMs = Math.round(performance.now() - startedAt);

  onProgress?.({
    currentPage: endPage,
    totalSelectedPages: selectedTotal,
    completedCount: orderedPages.length,
    ocrPagesCount,
    keptNativeCount,
    lowTextPagesCount,
    elapsedMs: durationMs,
    etaMs: 0,
    phase: 'done',
    message: cancelled
      ? `Paused after ${orderedPages.length} pages. Progress saved for resume.`
      : `Completed ${orderedPages.length} searchable pages.`,
  });

  return {
    fileName: inspection.fileName,
    outputFileName,
    fileSha256: inspection.fileSha256,
    totalPages,
    processedPages: orderedPages.length,
    ocrPagesCount,
    keptNativeCount,
    lowTextPages,
    outputSizeBytes: pdfBytes.byteLength,
    durationMs,
    cancelled,
    pdfBytes,
    sections,
    samplePreviews,
  };
}
