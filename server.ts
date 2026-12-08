import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { activeProvider, activeProviderLabel, getCompatClient, readEnv } from './src/lib/ai/providers.ts';
import { speakWithOpenAI } from './src/lib/ai/openaiAdapter.ts';
import {
  pickCleanSectionTitle,
  pickSubstantiveSections,
  sanitizeExtractedText,
  stripRepeatingHeadersFooters,
} from './src/lib/textClean.ts';
import {
  CHAPTER_TYPE_TEMPLATES,
  condenseChapterNotesForSynthesis,
  fitArraysToBudget,
  fuzzyQuoteMatchesPages,
  isMostlySymbolsOrNonWords,
  scorePageTextQuality,
} from './src/lib/digestPipeline.ts';
import { pageManifest, sectionManifest } from './src/lib/extraction.ts';
import type { ExtractionManifest } from './src/types.ts';
import { OutboundFetchError, safeOutboundFetch } from './src/lib/safeFetch.ts';
import dns from 'node:dns';

/** All addresses a host name resolves to (empty in the Android build, which has no DNS API). */
async function resolvePublicHost(hostname: string): Promise<string[]> {
  if (!dns?.promises?.lookup) return [];
  const results = await dns.promises.lookup(hostname, { all: true });
  return results.map((r) => r.address);
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-4-hydrogen';
const FALLBACK_MODEL_NAME = 'gemini-3.1-flash-lite';
const TRANSCRIBE_MODEL_NAME = 'gemini-3.5-transcribe';
const TTS_MODEL_NAME = 'gemini-3.8-flash-lite-tts';

const ALLOWED_TTS_VOICES = new Set([
  'Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr',
  'Sulafat', 'Iapetus', 'Sadaltager', 'Aoede', 'Achernar', 'Gacrux', 'Leda',
]);
// ChatGPT read-aloud voices, sent by the reader as 'openai:<voice>'.
const OPENAI_TTS_VOICES = new Set([
  'marin', 'cedar', 'coral', 'sage', 'nova', 'onyx', 'fable', 'alloy', 'ash', 'ballad', 'echo', 'shimmer', 'verse',
]);

const TTS_STYLE_PROMPTS: Record<string, string> = {
  clear: 'Clear, natural, steady audiobook narrator with crisp articulation for technical and study reading',
  calm: 'Calm, measured, warm study narrator with gentle pacing',
  crisp: 'Crisp, attentive technical reader who pronounces acronyms and numbers distinctly',
  lecture: 'Engaging, articulate university instructor explaining key material clearly',
};

let cachedTtsAi: GoogleGenAI | null = null;

function getGenAIClient(): GoogleGenAI {
  // Claude / ChatGPT: a Gemini-shaped client, so every feature below works unchanged.
  const provider = activeProvider();
  if (provider !== 'gemini') {
    return getCompatClient(provider) as unknown as GoogleGenAI;
  }
  const apiKey = readEnv('GEMINI_API_KEY');
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getTtsGenAIClient(): GoogleGenAI {
  const apiKey = readEnv('GEMINI_API_KEY');
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets.'
    );
  }
  if (!cachedTtsAi) {
    // speechMetadata and speechConfig require v1beta (SDK 3.0+ defaults to v1).
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsAi;
}

const ALLOWED_OFFICIAL_HOSTS = new Set([
  'nist.gov',
  'www.nist.gov',
  'csrc.nist.gov',
  'nvlpubs.nist.gov',
  'owasp.org',
  'www.owasp.org',
  'ncsc.gov.uk',
  'www.ncsc.gov.uk',
  'bankofengland.co.uk',
  'www.bankofengland.co.uk',
  'fca.org.uk',
  'www.fca.org.uk',
  'theiia.org',
  'www.theiia.org',
  'raw.githubusercontent.com',
]);

function isAllowedOfficialUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_OFFICIAL_HOSTS.has(host)) return false;
    if (host === 'raw.githubusercontent.com' && !parsed.pathname.startsWith('/usnistgov/oscal-content/')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

interface ParsedSection {
  index: number;
  title: string;
  refLabel: string;
  content: string;
  pageNumber?: number;
  ocrPoor?: boolean;
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|li|tr|section|article)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripRtf(rtf: string): string {
  return rtf
    .replace(/\{\\[^{}]*\}/g, ' ')
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\[a-z]+-?\d* ?/gi, ' ')
    .replace(/[{}]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseOscalCatalogJson(raw: string): { title?: string; version?: string; sections: ParsedSection[] } | null {
  try {
    const parsed = JSON.parse(raw);
    const catalog = parsed?.catalog;
    if (!catalog || !Array.isArray(catalog.groups)) {
      return null;
    }
    const sections: ParsedSection[] = [];
    const title = typeof catalog.metadata?.title === 'string' ? catalog.metadata.title : undefined;
    const version = typeof catalog.metadata?.version === 'string' ? catalog.metadata.version : undefined;

    const extractParts = (parts: unknown[]): string => {
      if (!Array.isArray(parts)) return '';
      const out: string[] = [];
      for (const p of parts) {
        if (!p || typeof p !== 'object') continue;
        const part = p as { title?: string; prose?: string; parts?: unknown[] };
        if (part.prose) {
          out.push(part.title ? `${part.title}: ${part.prose}` : part.prose);
        }
        if (Array.isArray(part.parts)) {
          const nested = extractParts(part.parts);
          if (nested) out.push(nested);
        }
      }
      return out.join('\n');
    };

    const walkGroup = (group: { id?: string; title?: string; controls?: unknown[]; groups?: unknown[] }, prefix = '') => {
      const groupLabel = [prefix, group.title || group.id].filter(Boolean).join(' / ');
      const controls = Array.isArray(group.controls) ? group.controls : [];
      if (controls.length > 0) {
        const lines: string[] = [];
        for (const c of controls.slice(0, 35)) {
          const ctrl = c as { id?: string; title?: string; parts?: unknown[]; controls?: unknown[] };
          const idUpper = (ctrl.id || '').toUpperCase();
          const body = extractParts(ctrl.parts || []);
          lines.push(`${idUpper}${ctrl.title ? ` — ${ctrl.title}` : ''}\n${body}`.trim());
          if (Array.isArray(ctrl.controls)) {
            for (const sub of ctrl.controls.slice(0, 12)) {
              const sc = sub as { id?: string; title?: string; parts?: unknown[] };
              const subBody = extractParts(sc.parts || []);
              lines.push(`  • ${(sc.id || '').toUpperCase()}${sc.title ? ` (${sc.title})` : ''}: ${subBody}`.trim());
            }
          }
        }
        const content = lines.join('\n\n').trim();
        if (content) {
          sections.push({
            index: sections.length + 1,
            title: groupLabel.slice(0, 90) || `Group ${sections.length + 1}`,
            refLabel: (group.id || `Group ${sections.length + 1}`).toUpperCase(),
            content,
          });
        }
      }
      if (Array.isArray(group.groups)) {
        for (const subGroup of group.groups) {
          walkGroup(subGroup as { id?: string; title?: string; controls?: unknown[]; groups?: unknown[] }, groupLabel);
        }
      }
    };

    for (const g of catalog.groups) {
      walkGroup(g);
    }

    return sections.length > 0 ? { title, version, sections: sections.slice(0, 80) } : null;
  } catch {
    return null;
  }
}

function splitTextToSections(rawText: string): ParsedSection[] {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (!cleaned) {
    return [{ index: 1, title: 'Document Content', refLabel: 'Section 1', content: '' }];
  }
  const lines = cleaned.split('\n');
  const sections: ParsedSection[] = [];
  let currentTitle = 'Overview';
  let currentRef = 'Section 1';
  let buffer: string[] = [];

  const headingRegex = /^(#{1,4}\s+.+|Chapter\s+\d+[:.\s].+|Section\s+\d+[:.\s].+|Part\s+\d+[:.\s].+|Page\s+\d+.*|[A-Z]{2}\.[A-Z]{2}-\d+.*)$/i;

  const flush = () => {
    const content = buffer.join('\n').trim();
    if (content.length > 0) {
      const idx = sections.length + 1;
      sections.push({
        index: idx,
        title: currentTitle.replace(/^#+\s*/, '').trim().slice(0, 90),
        refLabel: currentRef,
        content,
      });
    }
    buffer = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (headingRegex.test(trimmed) && buffer.join('\n').trim().length > 100) {
      flush();
      currentTitle = trimmed.replace(/^#+\s*/, '').trim();
      currentRef = `Section ${sections.length + 1}`;
    } else if (headingRegex.test(trimmed) && sections.length === 0 && buffer.length === 0) {
      currentTitle = trimmed.replace(/^#+\s*/, '').trim();
      currentRef = 'Section 1';
    } else {
      buffer.push(line);
    }
  }
  flush();

  if (sections.length === 1 && cleaned.length > 2400) {
    const chunks: ParsedSection[] = [];
    const paras = cleaned.split(/\n{2,}/);
    let acc = '';
    let idx = 1;
    for (const para of paras) {
      if ((acc + '\n\n' + para).length > 1800 && acc.length > 350) {
        const firstLine = acc.trim().split(/[.!?\n]/)[0].slice(0, 56);
        chunks.push({
          index: idx,
          title: `Section ${idx}: ${firstLine}`,
          refLabel: `Section ${idx}`,
          content: acc.trim(),
        });
        idx += 1;
        acc = para;
      } else {
        acc = acc ? `${acc}\n\n${para}` : para;
      }
    }
    if (acc.trim()) {
      const firstLine = acc.trim().split(/[.!?\n]/)[0].slice(0, 56);
      chunks.push({
        index: idx,
        title: `Section ${idx}: ${firstLine}`,
        refLabel: `Section ${idx}`,
        content: acc.trim(),
      });
    }
    // No cap: every chunk is kept so nothing is silently dropped (P0 integrity).
    return chunks;
  }

  return sections;
}

async function parseBufferByFormat(
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<{
  format: string;
  detectedTitle?: string;
  detectedVersion?: string;
  sections: ParsedSection[];
  charCount: number;
  extraction?: ExtractionManifest;
}> {
  const ext = path.extname(filename).toLowerCase().replace('.', '');

  if (ext === 'pdf' || mimeType === 'application/pdf') {
    const headerSlice = buffer.subarray(0, 1024).toString('latin1');
    if (!headerSlice.includes('%PDF-')) {
      const asText = buffer.toString('utf-8').trim();
      const looksHtml = /^<(?:!doctype|html|head|body)\b/i.test(asText);
      const printableRatio =
        asText.length > 0
          ? (asText.match(/[\x20-\x7E\r\n\t]/g)?.length ?? 0) / asText.length
          : 0;
      if (!looksHtml && printableRatio >= 0.85 && asText.length >= 20) {
        const cleanedText = sanitizeExtractedText(asText) || asText;
        const sections = splitTextToSections(cleanedText);
        return { format: 'txt', sections, charCount: cleanedText.length };
      }
      throw new Error(
        'This file does not appear to be a valid PDF document (missing %PDF header). Verify the file opens locally or upload as TXT/Markdown.'
      );
    }

    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(text) ? text : [String(text || '')];
    const isShortPdf = pages.length <= 3;
    const sections: ParsedSection[] = [];
    const unreadablePages: number[] = [];
    pages.forEach((pageText, idx) => {
      const rawPage = String(pageText || '').replace(/\r\n/g, '\n').trim();
      let cleaned = sanitizeExtractedText(rawPage);
      let realWords = cleaned.match(/\b[a-zA-Z]{2,}\b/g) ?? [];
      if (isShortPdf && (cleaned.length < 16 || realWords.length < 2) && rawPage.length >= 12) {
        cleaned = rawPage.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
        realWords = cleaned.match(/\b[a-zA-Z]{2,}\b/g) ?? [];
      }
      const minChars = isShortPdf ? 12 : 24;
      const minWords = isShortPdf ? 2 : 3;
      if (cleaned.length >= minChars && realWords.length >= minWords) {
        const title = pickCleanSectionTitle(cleaned, `Page ${idx + 1}`);
        const quality = scorePageTextQuality(cleaned);
        sections.push({
          index: sections.length + 1,
          title,
          refLabel: `Page ${idx + 1}`,
          content: cleaned,
          pageNumber: idx + 1,
          ocrPoor: quality.ocrPoor,
        });
      } else {
        unreadablePages.push(idx + 1);
      }
    });
    if (sections.length === 0) {
      throw new Error('This PDF contains no readable text layer (it may be an image-only scan).');
    }
    const fallbackName = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    // Every readable page is kept (the old 600-page cap silently dropped the rest of long books).
    const cleanedSections = stripRepeatingHeadersFooters(sections, fallbackName);
    const charCount = cleanedSections.reduce((sum, s) => sum + s.content.length, 0);
    return {
      format: 'pdf',
      sections: cleanedSections,
      charCount,
      extraction: pageManifest(pages.length, cleanedSections, unreadablePages),
    };
  }

  if (ext === 'docx' || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const res = await mammoth.extractRawText({ buffer });
    const raw = res.value.trim();
    if (!raw) throw new Error('The DOCX file contained no extractable text.');
    const sections = splitTextToSections(raw);
    return { format: 'docx', sections, charCount: raw.length };
  }

  const rawUtf8 = buffer.toString('utf-8');

  if (ext === 'json' || mimeType === 'application/json') {
    const oscal = parseOscalCatalogJson(rawUtf8);
    if (oscal) {
      const charCount = oscal.sections.reduce((sum, s) => sum + s.content.length, 0);
      return {
        format: 'oscal-json',
        detectedTitle: oscal.title,
        detectedVersion: oscal.version,
        sections: oscal.sections,
        charCount,
      };
    }
    const pretty = JSON.stringify(JSON.parse(rawUtf8), null, 2);
    const sections = splitTextToSections(pretty);
    return { format: 'json', sections, charCount: pretty.length };
  }

  if (ext === 'html' || ext === 'htm' || mimeType === 'text/html') {
    const stripped = stripHtml(rawUtf8);
    const sections = splitTextToSections(stripped);
    return { format: 'html', sections, charCount: stripped.length };
  }

  if (ext === 'rtf' || mimeType === 'application/rtf') {
    const stripped = stripRtf(rawUtf8);
    const sections = splitTextToSections(stripped);
    return { format: 'rtf', sections, charCount: stripped.length };
  }

  // Markdown, TXT, CSV, YAML, LOG, etc.
  const sections = splitTextToSections(rawUtf8);
  return {
    format: ext || 'txt',
    sections,
    charCount: rawUtf8.length,
  };
}

/**
 * Evenly sample across sections to build a bounded, representative source corpus
 * (inspired by FrameworkDistiller's bounded evidence sampling).
 */
function buildSampledCorpus(
  sections: Array<{ refLabel: string; title: string; content: string }>,
  maxChars = 24000,
  docTitle?: string
): { excerpt: string; sampledCount: number; totalCount: number; sampledChars: number } {
  if (!sections.length) {
    return { excerpt: '', sampledCount: 0, totalCount: 0, sampledChars: 0 };
  }
  const sanitized = sections
    .map((sec) => ({
      refLabel: sec.refLabel,
      title: sanitizeExtractedText(sec.title) || sec.refLabel,
      content: sanitizeExtractedText(sec.content),
    }))
    .filter((sec) => sec.content.length > 20);
  const deheadered = stripRepeatingHeadersFooters(
    sanitized.length > 0 ? sanitized : sections,
    docTitle
  );
  const candidates = pickSubstantiveSections(deheadered, docTitle);
  const totalCount = candidates.length;
  // Pick up to 16 evenly distributed substantive sections so beginning, middle, and end are covered
  const maxSections = Math.min(totalCount, 16);
  const picked: typeof candidates = [];
  if (totalCount <= maxSections) {
    picked.push(...candidates);
  } else {
    for (let i = 0; i < maxSections; i++) {
      const idx = Math.round((i * (totalCount - 1)) / (maxSections - 1));
      picked.push(candidates[idx]);
    }
  }

  const perSectionCap = Math.max(600, Math.floor(maxChars / picked.length));
  const parts: string[] = [];
  let totalChars = 0;

  for (const sec of picked) {
    const body = sec.content.slice(0, perSectionCap);
    const block = `[${sec.refLabel} | ${sec.title}]\n${body}`;
    if (totalChars + block.length > maxChars && parts.length > 0) break;
    parts.push(block);
    totalChars += block.length;
  }

  return {
    excerpt: parts.join('\n\n---\n\n'),
    sampledCount: parts.length,
    totalCount,
    sampledChars: totalChars,
  };
}

const LENS_INSTRUCTIONS: Record<string, string> = {
  general:
    'General Study lens: focus on core conceptual architecture, meaningful cross-links, clear analogies, and practical mental models.',
  audit:
    'IT Audit / GRC lens: emphasize control objectives, governance accountability, audit evidence / IPE requirements, regulatory crosswalks, and common auditee traps.',
  blue:
    'Security Ops / Blue Team lens: emphasize telemetry signals, adversary TTP mitigation, detection logic, containment workflows, and incident response trade-offs.',
  builder:
    'Engineering / Builder lens: emphasize protocol state machines, cryptographic primitives, implementation dependencies, configuration hardening, and failure modes.',
};

function isTransientUpstreamError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('500') ||
    lower.includes('internal') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed')
  );
}

/**
 * Calls Gemini with ThinkingLevel.LOW for fast, gateway-safe turnaround, automatic short retry
 * on transient 503/500 spikes, and automatic fallback to gemini-3.1-flash-lite if gemini-4-hydrogen
 * is temporarily under high demand.
 */
async function generateContentResilient(
  ai: GoogleGenAI,
  params: {
    contents: unknown;
    config?: Record<string, unknown>;
    primaryModel?: string;
    fallbackModel?: string;
  }
) {
  const primary = params.primaryModel || MODEL_NAME;
  const fallback = params.fallbackModel ?? FALLBACK_MODEL_NAME;
  const baseConfig = params.config ?? {};
  const attempts: Array<{ model: string; delayMs: number }> = [
    { model: primary, delayMs: 0 },
    { model: primary, delayMs: 900 },
  ];
  if (fallback && fallback !== primary) {
    attempts.push({ model: fallback, delayMs: 400 });
  }

  let lastErr: unknown;
  for (const step of attempts) {
    if (step.delayMs > 0) {
      await new Promise((r) => setTimeout(r, step.delayMs));
    }
    try {
      const mergedConfig: Record<string, unknown> = {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        ...baseConfig,
      };
      return await ai.models.generateContent({
        model: step.model,
        contents: params.contents as Parameters<typeof ai.models.generateContent>[0]['contents'],
        config: mergedConfig as Parameters<typeof ai.models.generateContent>[0]['config'],
      });
    } catch (err) {
      lastErr = err;
      if (!isTransientUpstreamError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('GEMINI_API_KEY')) {
    return {
      status: 403,
      message: `${activeProviderLabel()} API key is missing or invalid. Check your key in the AI provider settings.`,
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: `${activeProviderLabel()} API quota limit reached. Please retry shortly or check your API billing.`,
    };
  }
  if (raw.includes('UNAVAILABLE') || raw.includes('503') || raw.toLowerCase().includes('high demand')) {
    return {
      status: 503,
      message: `${activeProviderLabel()} is experiencing a brief high-demand spike (503). Please retry in a few seconds or save immediately with Offline Local Extract.`,
    };
  }
  if (raw.toLowerCase().includes('not appear to be a valid pdf') || raw.toLowerCase().includes('no readable text layer')) {
    return { status: 400, message: raw };
  }
  // Unwrap nested JSON error payloads if present
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string } };
    if (parsed?.error?.message) {
      const code = typeof parsed.error.code === 'number' && parsed.error.code >= 400 ? parsed.error.code : 500;
      return { status: code, message: parsed.error.message };
    }
  } catch {
    // plain text error message
  }
  return { status: 500, message: raw || 'Unexpected server error during processing.' };
}

function safeParseJson<T = Record<string, unknown>>(raw: string, fallbackLabel = 'AI response'): T {
  let cleaned = (raw || '').trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error(`Invalid JSON structure returned in ${fallbackLabel}. Please retry.`);
  }
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB max for server fallback
  });

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, model: MODEL_NAME });
  });

  // 1. Multi-format file upload ingestion
  app.post('/api/ingest/file', upload.single('file'), async (req: Request, res: Response) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: 'No file uploaded.' });
      }
      const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
      const parsed = await parseBufferByFormat(file.buffer, file.originalname, file.mimetype);
      const fallbackTitle = file.originalname.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const title =
        (typeof req.body?.title === 'string' && req.body.title.trim()) ||
        parsed.detectedTitle ||
        fallbackTitle ||
        'Imported Document';

      return res.json({
        title,
        version:
          (typeof req.body?.version === 'string' && req.body.version.trim()) ||
          parsed.detectedVersion ||
          'Local copy',
        publicationDate:
          (typeof req.body?.publicationDate === 'string' && req.body.publicationDate.trim()) ||
          'Local import',
        format: parsed.format,
        sha256,
        charCount: parsed.charCount,
        sections: parsed.sections,
        extraction: parsed.extraction ?? sectionManifest(parsed.sections.length),
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 2. Official allowlisted URL pull (NIST, OWASP, NCSC, BoE, FCA, IIA)
  app.post('/api/ingest/url', async (req: Request, res: Response) => {
    try {
      const { url, title, version, publicationDate } = req.body ?? {};
      if (typeof url !== 'string' || !isAllowedOfficialUrl(url)) {
        return res.status(400).json({
          error:
            'URL must be HTTPS on an approved official standards host (NIST, NIST OSCAL GitHub, OWASP, NCSC, Bank of England, FCA, or IIA).',
        });
      }

      // Every redirect hop is checked against the allowlist and for private addresses
      // before it is requested, not only the final URL after the fact.
      let fetched: Awaited<ReturnType<typeof safeOutboundFetch>>;
      try {
        fetched = await safeOutboundFetch(url, {
          allowUrl: (u) => isAllowedOfficialUrl(u.href),
          notAllowedMessage: 'Redirected outside approved official standards hosts. Import aborted.',
          resolveHost: resolvePublicHost,
          timeoutMs: 25000,
          maxBytes: 25 * 1024 * 1024,
          headers: { 'User-Agent': 'FrameworkDistiller/2.0' },
        });
      } catch (err) {
        if (err instanceof OutboundFetchError) return res.status(400).json({ error: err.message });
        throw err;
      }

      if (!fetched.ok) {
        return res.status(400).json({
          error: `Official source returned HTTP ${fetched.status}. Verify the direct document URL.`,
        });
      }

      const finalUrl = fetched.finalUrl;
      const buffer = Buffer.from(fetched.body);
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const contentType = fetched.contentType;
      const urlFilename = path.basename(new URL(finalUrl).pathname) || 'official-document';
      const parsed = await parseBufferByFormat(buffer, urlFilename, contentType.split(';')[0].trim());

      return res.json({
        title: (typeof title === 'string' && title.trim()) || parsed.detectedTitle || urlFilename,
        version: (typeof version === 'string' && version.trim()) || parsed.detectedVersion || 'Official release',
        publicationDate: (typeof publicationDate === 'string' && publicationDate.trim()) || 'Published',
        sourceUrl: finalUrl,
        format: parsed.format,
        sha256,
        charCount: parsed.charCount,
        sections: parsed.sections,
        extraction: parsed.extraction ?? sectionManifest(parsed.sections.length),
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // RSS / Atom security feeds: fetched here so the page is not blocked by cross-site rules.
  app.post('/api/feed', async (req: Request, res: Response) => {
    try {
      const { url } = req.body ?? {};
      // Refuses local/private addresses on every hop so the feed box cannot be used to
      // probe this PC or the home network.
      const fetched = await safeOutboundFetch(String(url ?? ''), {
        resolveHost: resolvePublicHost,
        timeoutMs: 20000,
        maxBytes: 5 * 1024 * 1024,
        headers: {
          'User-Agent': 'FrameworkDistiller/1.0 (RSS reader)',
          Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, */*',
        },
      });
      if (!fetched.ok) {
        return res.status(502).json({ error: `Feed returned HTTP ${fetched.status}.` });
      }
      // 1.0.7: CISA KEV and NVD answer in JSON.
      const bodyText = Buffer.from(fetched.body).toString('utf8');
      const isJson = bodyText.trimStart().startsWith('{');
      res.setHeader('Content-Type', isJson ? 'application/json; charset=utf-8' : 'text/xml; charset=utf-8');
      return res.send(bodyText);
    } catch (err) {
      if (err instanceof OutboundFetchError) {
        const status = err.code === 'bad_url' || err.code === 'blocked_host' ? 400 : err.code === 'too_large' ? 413 : 502;
        return res.status(status).json({ error: err.message });
      }
      return res.status(502).json({ error: 'Could not reach this feed.' });
    }
  });

  // Article page behind a feed item, for its TL;DR (1.0.4). Same guarded path as feeds.
  app.post('/api/article', async (req: Request, res: Response) => {
    try {
      const { url } = req.body ?? {};
      const fetched = await safeOutboundFetch(String(url ?? ''), {
        resolveHost: resolvePublicHost,
        timeoutMs: 20000,
        maxBytes: 5 * 1024 * 1024,
        headers: {
          'User-Agent': 'FrameworkDistiller/1.0 (RSS reader)',
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        },
      });
      if (!fetched.ok) {
        return res.status(502).json({ error: `The article returned HTTP ${fetched.status}.` });
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(Buffer.from(fetched.body).toString('utf8'));
    } catch (err) {
      if (err instanceof OutboundFetchError) {
        const status = err.code === 'bad_url' || err.code === 'blocked_host' ? 400 : err.code === 'too_large' ? 413 : 502;
        return res.status(status).json({ error: err.message });
      }
      return res.status(502).json({ error: 'Could not reach this article.' });
    }
  });

  // TL;DR of one feed article, written only from the text sent (1.0.4).
  app.post('/api/feed/tldr', async (req: Request, res: Response) => {
    try {
      const title = String(req.body?.title ?? '').slice(0, 300);
      const text = String(req.body?.text ?? '').slice(0, 24000);
      if (text.trim().length < 80) {
        return res.status(400).json({ error: 'Not enough article text for a TL;DR.' });
      }
      const ai = getGenAIClient();
      const response = await generateContentResilient(ai, {
        contents: `Title: ${title}

--- ARTICLE TEXT ---
${text}
--- END ARTICLE TEXT ---`,
        config: {
          systemInstruction:
            'Write a TL;DR of this security news article in exactly 3 short lines (each under 30 words): what happened, who or what is affected, and what to do or watch. Use only facts stated in the article text. Keep product names, version numbers and CVE IDs exactly as written. If the text does not say what to do, say what is known so far instead. No markdown.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: { lines: { type: Type.ARRAY, items: { type: Type.STRING } } },
            required: ['lines'],
          },
        },
      });
      const parsed = safeParseJson<{ lines?: unknown }>(response.text ?? '{}', 'TL;DR response');
      const lines = Array.isArray(parsed.lines)
        ? parsed.lines.filter((l): l is string => typeof l === 'string' && l.trim().length > 0).slice(0, 4)
        : [];
      if (lines.length === 0) return res.status(502).json({ error: 'The AI returned no TL;DR.' });
      return res.json({ lines });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // Remediation for one CVE, written only from the official facts sent (1.1.1).
  // Links are not asked for: the app keeps NVD/CISA's own references.
  app.post('/api/cve/solution', async (req: Request, res: Response) => {
    try {
      const facts = req.body?.facts;
      const cveId = String(facts?.cveId ?? '');
      if (!/^CVE-\d{4}-\d{4,}$/.test(cveId)) {
        return res.status(400).json({ error: 'A CVE ID is required.' });
      }
      const ai = getGenAIClient();
      const response = await generateContentResilient(ai, {
        contents: `--- CVE RECORD ---\n${JSON.stringify(facts).slice(0, 16000)}\n--- END CVE RECORD ---`,
        config: {
          systemInstruction:
            'You help a security engineer fix one vulnerability. Using the CVE record given, write: summary (2 sentences: what it is and the risk), actions (3-7 concrete remediation steps in priority order; if CISA has a required action, it comes first), fixed_versions (from the affected-version data only; empty if not stated), workarounds (temporary mitigations if patching must wait; only well-established ones for this kind of weakness), detection (2-4 ways to check whether it was exploited or whether a system is exposed). Never invent version numbers, product names or URLs; say "check the vendor advisory" when the record does not say. Keep the CVE ID and product names exactly as written. Plain text, no markdown.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              actions: { type: Type.ARRAY, items: { type: Type.STRING } },
              fixed_versions: { type: Type.ARRAY, items: { type: Type.STRING } },
              workarounds: { type: Type.ARRAY, items: { type: Type.STRING } },
              detection: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['summary', 'actions'],
          },
        },
      });
      const parsed = safeParseJson<Record<string, unknown>>(response.text ?? '{}', 'CVE solution response');
      if (!Array.isArray(parsed.actions) || parsed.actions.length === 0) {
        return res.status(502).json({ error: 'The AI returned no steps.' });
      }
      return res.json(parsed);
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 3. Server-side Gemini Distillation (Digest-First: prioritizes chapter-synthesized Point, Core Ideas, Details, Actions, Watch Outs)
  app.post('/api/distill', async (req: Request, res: Response) => {
    try {
      const {
        title,
        lens = 'general',
        sections = [],
        existingNodeLabels = [],
        digest = null,
      } = req.body ?? {};
      if (!title || (!digest && (!Array.isArray(sections) || sections.length === 0))) {
        return res
          .status(400)
          .json({ error: 'Document title and extracted sections or Book Digest are required.' });
      }

      const ai = getGenAIClient();
      const hasPrebuiltDigest =
        digest &&
        typeof digest === 'object' &&
        digest.point &&
        Array.isArray(digest.core_ideas) &&
        digest.core_ideas.length > 0;

      const lensGuide = LENS_INSTRUCTIONS[String(lens)] || LENS_INSTRUCTIONS.general;
      const existingList = Array.isArray(existingNodeLabels)
        ? existingNodeLabels.slice(0, 60).join(', ')
        : '';

      // Compact command/section context (kept concise when a verified chapter-synthesized Digest is already provided)
      const corpus =
        Array.isArray(sections) && sections.length > 0
          ? buildSampledCorpus(sections, hasPrebuiltDigest ? 10000 : 28000, String(title))
          : { excerpt: '', sampledCount: 0, totalCount: 0, sampledChars: 0 };

      let prompt: string;
      if (hasPrebuiltDigest) {
        const digestPayload = {
          book_type: digest.book_type,
          audience: digest.audience,
          purpose: digest.purpose,
          point: digest.point,
          tldr: digest.tldr,
          summary: digest.summary,
          key_insights: Array.isArray(digest.key_insights) ? digest.key_insights.slice(0, 12) : [],
          core_ideas: Array.isArray(digest.core_ideas) ? digest.core_ideas.slice(0, 14) : [],
          details: Array.isArray(digest.details) ? digest.details.slice(0, 18) : [],
          do: Array.isArray(digest.do) ? digest.do.slice(0, 12) : [],
          watch_out: Array.isArray(digest.watch_out) ? digest.watch_out.slice(0, 10) : [],
          chapter_map: Array.isArray(digest.chapter_map) ? digest.chapter_map.slice(0, 24) : [],
        };

        prompt = `You are generating the deep-processing study layer (Knowledge Graph, Vertical Translation, Comparisons, Analogies, Hands-On Commands, Flashcards, and Quizzes) from a verified chapter-by-chapter Book Digest built per the Book Digest v2 spec.

Document Title: ${title}
Active Study Lens: ${lensGuide}
Existing Knowledge Graph Concepts (link to exact matching names where genuinely relevant so the learner's global knowledge graph grows organically):
${existingList || '(None yet)'}

CRITICAL ALIGNMENT RULES:
1. The chapter-synthesized Book Digest below (Point, Core Ideas, Essential Details, Actions/Do, Watch Outs, Chapter Map, TL;DR, Summary, Key Insights) is the PRIMARY authoritative context — it was already written from full chapters as distinct units of context and verified against cited pages.
2. NEVER revert to extractive sentence-picking, cover-page echoes, running headers, or TOC fragments. Write every field in clear, synthesized practitioner language aligned directly with the Digest.
3. Mirror the Digest's verified Point, Core Ideas, Actions, Watch Outs, and Chapter Map cleanly into tldr, summary, chapters, keyPoints (marking Watch Outs as importance: "trap" and top Core Ideas as "core"), and keyOutcomes, preserving exact page citations ("Page N").
4. Use the Digest's verbatim details[].exact values (event IDs, control IDs, thresholds, protocols, commands) and the optional source excerpts below to populate accurate Hands-On Commands, Flashcards, and Quiz Questions.
5. Hands-On Commands: extract literal CLI commands/queries faithfully with origin "extracted", or provide 2–4 realistic lab/audit verification commands (origin "lab-verification") tied directly to the Digest's Actions and Essential Details.

--- BEGIN VERIFIED CHAPTER-SYNTHESIZED BOOK DIGEST ---
${JSON.stringify(digestPayload, null, 2).slice(0, 42000)}
--- END VERIFIED BOOK DIGEST ---
${corpus.excerpt ? `\n--- OPTIONAL SOURCE EXCERPTS (FOR LITERAL COMMAND/SYNTAX CHECKING ONLY) ---\n${corpus.excerpt}\n--- END EXCERPTS ---` : ''}`;
      } else {
        // Group standalone sections explicitly into distinct chapter units with [[p.N]] markers
        const chapterBlocks = (sections as Array<{ refLabel?: string; title?: string; content?: string }>)
          .slice(0, 24)
          .map((s, idx) => {
            const label = s.refLabel || `Page ${idx + 1}`;
            const heading = s.title || `Unit ${idx + 1}`;
            const body = String(s.content || '').slice(0, 2200);
            return `=== CHAPTER UNIT ${idx + 1}: ${heading} [${label}] ===\n${body}`;
          })
          .join('\n\n')
          .slice(0, 32000);

        prompt = `Analyze the following document by reading each CHAPTER UNIT as a distinct unit of context, then synthesize a cohesive Digest-aligned study package (Point, Core Ideas, Essential Details, Actions, Watch Outs, Chapter Breakdown, Knowledge Graph, Flashcards, and Quizzes).

Document Title: ${title}
Active Study Lens: ${lensGuide}
Existing Knowledge Graph Concepts (link to exact matching names where genuinely relevant):
${existingList || '(None yet)'}

Source Coverage: ${corpus.sampledCount} of ${corpus.totalCount} sections (${corpus.sampledChars} chars).
STRICT ANTI-EXTRACTIVE SYNTHESIS RULES (Book Digest Build Spec):
- Process each chapter unit independently first, then synthesize across all chapters in your own clear, plain, specific words—the way an expert writes notes after reading the whole book.
- NEVER copy-paste raw sentences from the text, never echo the document title, agency banners, running page headers, preface stories, or TOC lines into tldr, summary, chapters, or keyPoints.
- Copy exact numbers, event IDs, control IDs, commands, thresholds, and named steps verbatim ONLY as concrete supporting facts inside your synthesized notes.
- Map the book's central Point into summary & tldr.oneLiner, Core Ideas into core keyPoints, Watch Outs / pitfalls into trap keyPoints, and Actions into keyOutcomes & tldr.bottomLineAction.
- Hands-On Commands: extract literal CLI commands faithfully with origin "extracted", or provide 2 to 4 realistic lab/audit verification commands (origin "lab-verification") tied to the document's controls.

--- BEGIN CHAPTER UNITS ---
${chapterBlocks || corpus.excerpt}
--- END CHAPTER UNITS ---`;
      }

      const response = await generateContentResilient(ai, {
        contents: prompt,
        config: {
          systemInstruction:
            'You are a world-class cybersecurity educator and technical book distiller following the Book Digest v2 specification. Synthesize whole-chapter context in your own clear, specific words—never pick random sentences, never repeat bare headings or preface anecdotes, and preserve exact technical parameters (IDs, thresholds, commands, controls) with accurate page references.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              shortCode: {
                type: Type.STRING,
                description: 'Compact 4-16 char label like "NIST CSF 2.0" or "TLS 1.3".',
              },
              category: {
                type: Type.STRING,
                description: 'Short category like "NIST Standard", "Network Protocol", "Audit Policy".',
              },
              tldr: {
                type: Type.OBJECT,
                description: 'Ultra-condensed 30-second TL;DR brief for rapid review.',
                properties: {
                  oneLiner: {
                    type: Type.STRING,
                    description: 'Single sharp sentence capturing the entire document core thesis.',
                  },
                  keyBullets: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: 'Exactly 3 ultra-concise high-signal bullets (under 18 words each).',
                  },
                  bottomLineAction: {
                    type: Type.STRING,
                    description: 'One concrete action a cybersecurity practitioner or auditor should execute first.',
                  },
                },
                required: ['oneLiner', 'keyBullets', 'bottomLineAction'],
              },
              hook: {
                type: Type.STRING,
                description:
                  'A sharp 2-3 sentence document hook explaining why this document matters in real-world cybersecurity/engineering, what breaks when ignored, and the mental angle to read it through.',
              },
              summary: {
                type: Type.STRING,
                description: 'Concise 2-4 sentence executive & architectural summary.',
              },
              visualTakeaways: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '4 crisp high-signal visual bullet takeaways.',
              },
              chapters: {
                type: Type.ARRAY,
                description: '3 to 6 structured chapter/section breakdowns covering the document arc.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    refLabel: { type: Type.STRING },
                    coreIdea: { type: Type.STRING },
                    keyTakeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['title', 'refLabel', 'coreIdea', 'keyTakeaways'],
                },
              },
              keyOutcomes: {
                type: Type.ARRAY,
                description: '4 to 5 concrete, measurable mastery outcomes the reader should attain after studying this document.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    statement: { type: Type.STRING, description: 'Action-oriented outcome starting with an active verb (e.g., Architect, Audit, Contrast, Diagnose).' },
                    verificationPrompt: { type: Type.STRING, description: 'Short self-test question proving attainment without notes.' },
                    sourceRef: { type: Type.STRING },
                  },
                  required: ['statement', 'verificationPrompt', 'sourceRef'],
                },
              },
              commands: {
                type: Type.ARRAY,
                description:
                  'Hands-on CLI commands, scripts, or queries extracted verbatim from the source (origin: "extracted") or practical lab verification commands tied to the document controls (origin: "lab-verification").',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING, description: 'Short task title describing what the command accomplishes.' },
                    command: { type: Type.STRING, description: 'Copy-ready CLI command or query with safe placeholders like <target-host>.' },
                    shell: { type: Type.STRING, description: 'Shell or tool label such as bash, powershell, openssl, tshark, jq, sql, osquery, or cli.' },
                    context: { type: Type.STRING, description: 'Operational context: why and when a practitioner runs this command during an audit, SOC triage, or lab.' },
                    expectedOutput: { type: Type.STRING, description: 'What signal, artifact, or output confirms compliance or exposes a finding.' },
                    sourceRef: { type: Type.STRING },
                    origin: { type: Type.STRING, enum: ['extracted', 'lab-verification'] },
                    caution: { type: Type.STRING, description: 'Optional safety/authorization reminder or lab caveat.' },
                  },
                  required: ['title', 'command', 'shell', 'context', 'expectedOutput', 'sourceRef', 'origin'],
                },
              },
              keyPoints: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    detail: { type: Type.STRING },
                    sourceRef: { type: Type.STRING },
                    importance: {
                      type: Type.STRING,
                      enum: ['core', 'supporting', 'trap'],
                    },
                  },
                  required: ['title', 'detail', 'sourceRef', 'importance'],
                },
              },
              deepProcessing: {
                type: Type.OBJECT,
                properties: {
                  bigPictureSchema: {
                    type: Type.STRING,
                    description: 'How this entire document fits into the larger cybersecurity/engineering ecosystem.',
                  },
                  verticalTranslation: {
                    type: Type.OBJECT,
                    description: 'Translate the document across the 4-layer cybersecurity stack plus original teaching extraction.',
                    properties: {
                      cisaAssurance: {
                        type: Type.STRING,
                        description: 'CISA Governance, Controls & Assurance: how to prove controls operate effectively and audit traps.',
                      },
                      cisspArchitecture: {
                        type: Type.STRING,
                        description: 'CISSP Architecture, Risk & Strategy: how systems should be designed and risk prioritized.',
                      },
                      cysaDetection: {
                        type: Type.STRING,
                        description: 'CySA+ Detection, Triage & Threat Intel: signals, correlation, and analytic logic.',
                      },
                      btl2Telemetry: {
                        type: Type.STRING,
                        description: 'BTL2 Telemetry, DFIR & Adversary Tech: concrete host/network artifacts and attacker mechanics.',
                      },
                      teacherExtraction: {
                        type: Type.STRING,
                        description: 'Author/Teacher Extraction: one crisp 2-minute mental model or diagram concept for training students.',
                      },
                    },
                    required: [
                      'cisaAssurance',
                      'cisspArchitecture',
                      'cysaDetection',
                      'btl2Telemetry',
                      'teacherExtraction',
                    ],
                  },
                  comparisons: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        conceptA: { type: Type.STRING },
                        conceptB: { type: Type.STRING },
                        similarity: { type: Type.STRING },
                        criticalDifference: { type: Type.STRING },
                        whenToApply: { type: Type.STRING },
                      },
                      required: ['conceptA', 'conceptB', 'similarity', 'criticalDifference', 'whenToApply'],
                    },
                  },
                  analogies: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        concept: { type: Type.STRING },
                        analogy: { type: Type.STRING },
                        breakdownLimit: { type: Type.STRING },
                      },
                      required: ['concept', 'analogy', 'breakdownLimit'],
                    },
                  },
                  challenges: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        prompt: { type: Type.STRING },
                        targetSchemaLinks: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                        sourceRef: { type: Type.STRING },
                      },
                      required: ['prompt', 'targetSchemaLinks', 'sourceRef'],
                    },
                  },
                },
                required: ['bigPictureSchema', 'verticalTranslation', 'comparisons', 'analogies', 'challenges'],
              },
              mindMapNodes: {
                type: Type.ARRAY,
                description: '6 to 10 structured concept nodes extracted from this document.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    key: { type: Type.STRING, description: 'Short slug id unique within this response' },
                    label: { type: Type.STRING, description: 'Concise 2-4 word node label' },
                    type: {
                      type: Type.STRING,
                      enum: ['framework', 'domain', 'control', 'protocol', 'principle', 'threat'],
                    },
                    sourceRef: { type: Type.STRING },
                    summary: { type: Type.STRING },
                  },
                  required: ['key', 'label', 'type', 'sourceRef', 'summary'],
                },
              },
              mindMapEdges: {
                type: Type.ARRAY,
                description: 'Edges between mindMapNodes keys, plus optional cross-links to existing graph concept labels.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sourceKey: { type: Type.STRING },
                    targetKeyOrExistingLabel: { type: Type.STRING },
                    relation: {
                      type: Type.STRING,
                      enum: ['part_of', 'implements', 'mitigates', 'depends_on', 'contrasts_with', 'maps_to'],
                    },
                    note: { type: Type.STRING },
                  },
                  required: ['sourceKey', 'targetKeyOrExistingLabel', 'relation'],
                },
              },
              flashcards: {
                type: Type.ARRAY,
                description: '6 to 8 multi-level active recall cards mixing isolated, integrated, and scenario levels.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    level: { type: Type.STRING, enum: ['isolated', 'integrated', 'scenario'] },
                    front: { type: Type.STRING },
                    back: { type: Type.STRING },
                    schemaLink: { type: Type.STRING },
                    sourceRef: { type: Type.STRING },
                    sourceExcerpt: { type: Type.STRING },
                  },
                  required: ['level', 'front', 'back', 'schemaLink', 'sourceRef', 'sourceExcerpt'],
                },
              },
              quizQuestions: {
                type: Type.ARRAY,
                description: '5 automated quiz questions with 4 options each.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    level: { type: Type.STRING, enum: ['isolated', 'integrated', 'scenario'] },
                    question: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctIndex: { type: Type.INTEGER },
                    explanation: { type: Type.STRING },
                    schemaTakeaway: { type: Type.STRING },
                    sourceRef: { type: Type.STRING },
                  },
                  required: [
                    'level',
                    'question',
                    'options',
                    'correctIndex',
                    'explanation',
                    'schemaTakeaway',
                    'sourceRef',
                  ],
                },
              },
            },
            required: [
              'shortCode',
              'category',
              'tldr',
              'hook',
              'summary',
              'visualTakeaways',
              'chapters',
              'keyOutcomes',
              'commands',
              'keyPoints',
              'deepProcessing',
              'mindMapNodes',
              'mindMapEdges',
              'flashcards',
              'quizQuestions',
            ],
          },
        },
      });

      const rawJson = (response.text ?? '').trim();
      if (!rawJson) {
        return res.status(502).json({ error: 'Gemini returned an empty distillation response.' });
      }
      const distilled = safeParseJson(rawJson, 'distillation response');
      return res.json({
        distilled,
        coverage: {
          sampledCount: corpus.sampledCount,
          totalCount: corpus.totalCount,
          sampledChars: corpus.sampledChars,
        },
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 4. Evaluate open-ended Deep Processing answer (Isolated vs. Integrated Radar + Growth Mindset + Self-Reg)
  app.post('/api/evaluate-answer', async (req: Request, res: Response) => {
    try {
      const { documentTitle, challengePrompt, targetSchemaLinks = [], userAnswer, sourceContext = '' } =
        req.body ?? {};
      if (!userAnswer || !challengePrompt) {
        return res.status(400).json({ error: 'Challenge prompt and your written answer are required.' });
      }

      const ai = getGenAIClient();
      const response = await generateContentResilient(ai, {
        contents: `Document: ${documentTitle || 'Study Document'}
Deep Processing Challenge: ${challengePrompt}
Expected Schema Connections: ${Array.isArray(targetSchemaLinks) ? targetSchemaLinks.join(', ') : ''}
Pinned Source Context: ${String(sourceContext).slice(0, 4500)}

Learner's Written Response:
${userAnswer}`,
        config: {
          systemInstruction:
            'You are an expert learning coach applying the 5 Dimensions of Learning (Deep Processing, Self-Regulation, Growth Mindset, Retrieval, Self-Management). Diagnose whether the learner response reflects isolated memorization, transitional understanding, or integrated schema thinking. Be honest, concrete, and encouraging without fluff.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              processingDepth: {
                type: Type.STRING,
                enum: ['isolated', 'transitional', 'integrated'],
              },
              strengths: {
                type: Type.STRING,
                description: 'Specific concepts or links the learner integrated accurately.',
              },
              gaps: {
                type: Type.STRING,
                description: 'Specific missing comparisons, mechanisms, or nuances from the source.',
              },
              growthReframe: {
                type: Type.STRING,
                description: 'Reframe any error or gap as a high-value First Mistake schema update.',
              },
              nextAdjustment: {
                type: Type.STRING,
                description: 'One concrete Self-Regulation technique adjustment for their next study pass.',
              },
            },
            required: ['processingDepth', 'strengths', 'gaps', 'growthReframe', 'nextAdjustment'],
          },
        },
      });

      const parsed = safeParseJson(response.text ?? '{}', 'evaluation response');
      return res.json({ evaluation: { ...parsed, evaluatedAt: Date.now() } });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 5. Ask your own question over pinned document source
  app.post('/api/ask', async (req: Request, res: Response) => {
    try {
      const { title, question, lens = 'general', sections = [] } = req.body ?? {};
      if (!question || !Array.isArray(sections) || sections.length === 0) {
        return res.status(400).json({ error: 'Question and document sections are required.' });
      }

      // Prioritize sections matching query keywords + even sample
      const terms = String(question)
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4)
        .slice(0, 10);

      const scored = sections.map((sec: { refLabel: string; title: string; content: string }) => {
        const hay = `${sec.title} ${sec.content}`.toLowerCase();
        const score = terms.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
        return { sec, score };
      });
      scored.sort((a, b) => b.score - a.score);
      const topSections = scored.slice(0, 10).map((s) => s.sec);
      const corpus = buildSampledCorpus(topSections, 16000, String(title || ''));
      const lensGuide = LENS_INSTRUCTIONS[String(lens)] || LENS_INSTRUCTIONS.general;

      const ai = getGenAIClient();
      const response = await generateContentResilient(ai, {
        contents: `Document: ${title}
Lens: ${lensGuide}
User Question: ${question}

--- PINNED SOURCE EXCERPTS ---
${corpus.excerpt}
--- END EXCERPTS ---`,
        config: {
          systemInstruction:
            'Answer the user question strictly grounded in the pinned source excerpts. Always explicitly explain how the answer connects to the broader schema. List the exact section/page references used in citations. If the excerpt does not cover part of the question, state that transparently.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: { type: Type.STRING },
              citations: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['answer', 'citations'],
          },
        },
      });

      const parsed = safeParseJson(response.text ?? '{}', 'source Q&A response');
      return res.json(parsed);
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 6. Generate extra targeted flashcards or quizzes on demand
  app.post('/api/generate-more', async (req: Request, res: Response) => {
    try {
      const { mode, title, lens = 'general', sections = [], existingPrompts = [] } = req.body ?? {};
      if (!['flashcards', 'quizzes'].includes(mode) || !Array.isArray(sections) || !sections.length) {
        return res.status(400).json({ error: 'Valid mode (flashcards|quizzes) and sections required.' });
      }

      const ai = getGenAIClient();
      const corpus = buildSampledCorpus(sections, 18000, String(title || ''));
      const lensGuide = LENS_INSTRUCTIONS[String(lens)] || LENS_INSTRUCTIONS.general;
      const avoidList = Array.isArray(existingPrompts) ? existingPrompts.slice(0, 20).join('\n- ') : '';

      if (mode === 'flashcards') {
        const response = await generateContentResilient(ai, {
          contents: `Generate 5 NEW multi-level active recall flashcards for "${title}" under ${lensGuide}.
Avoid duplicating these existing fronts:
- ${avoidList || '(none)'}

Source:
${corpus.excerpt}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                flashcards: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      level: { type: Type.STRING, enum: ['isolated', 'integrated', 'scenario'] },
                      front: { type: Type.STRING },
                      back: { type: Type.STRING },
                      schemaLink: { type: Type.STRING },
                      sourceRef: { type: Type.STRING },
                      sourceExcerpt: { type: Type.STRING },
                    },
                    required: ['level', 'front', 'back', 'schemaLink', 'sourceRef', 'sourceExcerpt'],
                  },
                },
              },
              required: ['flashcards'],
            },
          },
        });
        return res.json(safeParseJson(response.text ?? '{"flashcards":[]}', 'flashcards response'));
      } else {
        const response = await generateContentResilient(ai, {
          contents: `Generate 5 NEW scenario-rich quiz questions for "${title}" under ${lensGuide}.
Avoid duplicating these existing questions:
- ${avoidList || '(none)'}

Source:
${corpus.excerpt}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                quizQuestions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      level: { type: Type.STRING, enum: ['isolated', 'integrated', 'scenario'] },
                      question: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                      correctIndex: { type: Type.INTEGER },
                      explanation: { type: Type.STRING },
                      schemaTakeaway: { type: Type.STRING },
                      sourceRef: { type: Type.STRING },
                    },
                    required: [
                      'level',
                      'question',
                      'options',
                      'correctIndex',
                      'explanation',
                      'schemaTakeaway',
                      'sourceRef',
                    ],
                  },
                },
              },
              required: ['quizQuestions'],
            },
          },
        });
        return res.json(safeParseJson(response.text ?? '{"quizQuestions":[]}', 'quizzes response'));
      }
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 7. Transcribe & Summarize 3-minute Feynman Voice Explanation
  app.post('/api/feynman-transcribe', upload.single('audio'), async (req: Request, res: Response) => {
    try {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        return res.status(400).json({ error: 'No audio recording was received. Record your explanation and try again.' });
      }

      const topic =
        typeof req.body?.topic === 'string' && req.body.topic.trim()
          ? req.body.topic.trim()
          : 'Cybersecurity Concept';
      const documentTitle =
        typeof req.body?.documentTitle === 'string' && req.body.documentTitle.trim()
          ? req.body.documentTitle.trim()
          : '';
      const durationSeconds = Math.max(1, Math.min(300, Number(req.body?.durationSeconds) || 0));

      // Normalize browser MediaRecorder MIME types (strip codec parameters like ";codecs=opus")
      const rawMime = (file.mimetype || 'audio/webm').split(';')[0].trim().toLowerCase();
      const mimeType = rawMime.startsWith('audio/') ? rawMime : 'audio/webm';

      const ai = getGenAIClient();

      // Step 1: High-accuracy transcription with dedicated Gemini transcription model
      const transcribeRes = await ai.models.generateContent({
        model: TRANSCRIBE_MODEL_NAME,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: file.buffer.toString('base64'),
              },
            },
            {
              text: `Transcribe this spoken Feynman explanation accurately. Preserve cybersecurity terminology, protocols, acronyms, and framework references (e.g., NIST CSF, SP 800-53, SP 800-207, TLS 1.3, CISA, CISSP, CySA+, BTL2). Topic context: ${topic}${documentTitle ? ` (${documentTitle})` : ''}.`,
            },
          ],
        },
      });

      const transcript = (transcribeRes.text ?? '').trim();
      if (!transcript) {
        return res.status(422).json({
          error: 'No speech was detected in the recording. Check your microphone input and try again.',
        });
      }

      // Step 2: Structured Feynman synthesis & review summary using Gemini
      const summaryRes = await generateContentResilient(ai, {
        contents: `Topic: ${topic}
${documentTitle ? `Linked Source Document: ${documentTitle}\n` : ''}Recording Duration: ${durationSeconds} seconds

Learner's Spoken Feynman Transcript:
---
${transcript.slice(0, 16000)}
---

Produce a clear, honest text summary for later review. Capture what the learner explained clearly, pinpoint where jargon replaced mechanism or where schema links were thin, extract any analogy they used (or note none), and provide one sharp follow-up prompt for their next retrieval review.`,
        config: {
          systemInstruction:
            'You are an expert cybersecurity mastery coach evaluating a closed-book 3-minute Feynman voice explanation. Ground every observation strictly in the transcript provided. Do not invent facts the learner did not say; instead flag missing depth as clarity gaps.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description: 'Concise 2-4 sentence text summary of the explanation for quick future review.',
              },
              keyConceptsCovered: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 to 5 concrete concepts or relationships the learner articulated accurately.',
              },
              clarityGaps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '1 to 3 places where the explanation hesitated, used jargon without mechanism, or could connect deeper across governance/architecture/telemetry.',
              },
              analogyHighlight: {
                type: Type.STRING,
                description: 'Strongest teaching analogy or mental model used by the learner, or a suggested 1-sentence analogy if none was stated.',
              },
              nextReviewPrompt: {
                type: Type.STRING,
                description: 'One closed-book follow-up question to test this topic on the next spaced retrieval cycle.',
              },
            },
            required: ['summary', 'keyConceptsCovered', 'clarityGaps', 'analogyHighlight', 'nextReviewPrompt'],
          },
        },
      });

      const parsed = safeParseJson<{
        summary?: string;
        keyConceptsCovered?: string[];
        clarityGaps?: string[];
        analogyHighlight?: string;
        nextReviewPrompt?: string;
      }>(summaryRes.text ?? '{}', 'Feynman summary response');

      return res.json({
        transcript,
        summary: parsed.summary || 'Transcribed Feynman explanation saved for review.',
        keyConceptsCovered: Array.isArray(parsed.keyConceptsCovered) ? parsed.keyConceptsCovered : [],
        clarityGaps: Array.isArray(parsed.clarityGaps) ? parsed.clarityGaps : [],
        analogyHighlight: parsed.analogyHighlight || '',
        nextReviewPrompt:
          parsed.nextReviewPrompt ||
          `Without notes, explain how ${topic} connects across governance controls and host/network telemetry.`,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 8. Safe Lab Command Simulator & Flag Breakdown (zero OS execution; grounded Gemini simulation)
  app.post('/api/ide-simulate', async (req: Request, res: Response) => {
    try {
      const { shell, code, documentTitle = '', virtualCwd = '' } = req.body ?? {};
      const allowedShells = new Set(['python', 'bash', 'powershell', 'cmd']);
      const normalizedShell = typeof shell === 'string' ? shell.trim().toLowerCase() : '';
      if (!allowedShells.has(normalizedShell)) {
        return res.status(400).json({ error: 'Shell must be one of: python, bash, powershell, cmd.' });
      }
      if (typeof code !== 'string' || !code.trim()) {
        return res.status(400).json({ error: 'Command or script input is required.' });
      }
      if (code.length > 8000) {
        return res.status(400).json({ error: 'Command input exceeds the 8,000 character sandbox limit.' });
      }

      const safeTitle = typeof documentTitle === 'string' ? documentTitle.slice(0, 180) : '';
      const safeCwd = typeof virtualCwd === 'string' ? virtualCwd.slice(0, 180) : '';

      const ai = getGenAIClient();
      const response = await generateContentResilient(ai, {
        contents: `Shell Runtime: ${normalizedShell}
Working Directory: ${safeCwd || (normalizedShell === 'bash' || normalizedShell === 'python' ? '/opt/lab' : 'C:\\Users\\Analyst\\Desktop')}
${safeTitle ? `Study Document Context: ${safeTitle}\n` : ''}
Command / Script to Simulate in Isolated Authorized Lab:
\`\`\`${normalizedShell}
${code.trim()}
\`\`\`

Simulate the realistic terminal output (stdout, stderr, exitCode) as if executed inside a safe, isolated corporate lab subnet (10.10.20.0/24, hosts web01.corp.lab, dc01.corp.lab, WIN-WS04). If the syntax has an error or missing required flag, show the real error in stderr with a non-zero exitCode. Also break down every key command/flag token and add a brief defensive/audit operational note.`,
        config: {
          systemInstruction:
            'You are a cybersecurity lab sandbox simulator for an authorized educational workbench. Produce realistic, technically accurate CLI output using synthetic RFC 1918 / RFC 5737 lab addresses only. Never output real credentials or exploit payloads against real external targets. Always explain CLI flags clearly so the learner masters the underlying protocol or OS mechanism.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              stdout: {
                type: Type.STRING,
                description: 'Realistic simulated standard output text (plain monospace text, no markdown fences).',
              },
              stderr: {
                type: Type.STRING,
                description: 'Realistic standard error or warning text if applicable, otherwise empty string.',
              },
              exitCode: {
                type: Type.INTEGER,
                description: 'Process exit code (0 for normal completion, non-zero for syntax/runtime errors).',
              },
              flagBreakdown: {
                type: Type.ARRAY,
                description: 'Breakdown of the main command, subcommands, and CLI flags.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    token: { type: Type.STRING },
                    meaning: { type: Type.STRING },
                  },
                  required: ['token', 'meaning'],
                },
              },
              securityNotes: {
                type: Type.STRING,
                description: 'Concise operational note on what telemetry, audit evidence, or system state this command reveals.',
              },
            },
            required: ['stdout', 'stderr', 'exitCode', 'flagBreakdown', 'securityNotes'],
          },
        },
      });

      const parsed = safeParseJson<{
        stdout?: string;
        stderr?: string;
        exitCode?: number;
        flagBreakdown?: Array<{ token: string; meaning: string }>;
        securityNotes?: string;
      }>(response.text ?? '{}', 'IDE lab simulation response');

      return res.json({
        stdout: typeof parsed.stdout === 'string' ? parsed.stdout : '',
        stderr: typeof parsed.stderr === 'string' ? parsed.stderr : '',
        exitCode: typeof parsed.exitCode === 'number' ? parsed.exitCode : 0,
        flagBreakdown: Array.isArray(parsed.flagBreakdown) ? parsed.flagBreakdown : [],
        securityNotes: typeof parsed.securityNotes === 'string' ? parsed.securityNotes : '',
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 9. Optional High-Accuracy Single-Page Vision OCR (for dense code/tables/scanned manuals)
  const ocrPageUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024 },
  });

  app.post('/api/ocr-page', ocrPageUpload.single('image'), async (req: Request, res: Response) => {
    try {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        return res.status(400).json({ error: 'Page image upload is required.' });
      }
      const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
      const mimeType = (file.mimetype || '').split(';')[0].trim().toLowerCase();
      if (!allowedMimes.has(mimeType)) {
        return res.status(400).json({ error: 'Image must be JPEG, PNG, or WebP.' });
      }

      const ai = getGenAIClient();
      const response = await generateContentResilient(ai, {
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: file.buffer.toString('base64'),
              },
            },
            {
              text: 'Transcribe ALL visible text on this scanned document page accurately from top to bottom. Preserve exact CLI commands, flags, IP addresses, tables, headings, and punctuation. Do not invent text that is not visible; if the page is blank or decorative art with no readable text, return empty text.',
            },
          ],
        },
        config: {
          systemInstruction:
            'You are a high-precision technical document OCR engine for cybersecurity and engineering books. Return clean JSON with the full transcribed text and ordered line items with approximate normalized vertical position yNorm (0.0 at top to 1.0 at bottom).',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              text: {
                type: Type.STRING,
                description: 'Full page text preserving reading order and newlines.',
              },
              lines: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    yNorm: {
                      type: Type.NUMBER,
                      description: 'Normalized vertical coordinate from 0.0 (top) to 1.0 (bottom).',
                    },
                  },
                  required: ['text', 'yNorm'],
                },
              },
            },
            required: ['text', 'lines'],
          },
        },
      });

      const parsed = safeParseJson<{
        text?: string;
        lines?: Array<{ text: string; yNorm?: number }>;
      }>(response.text ?? '{}', 'OCR page response');

      return res.json({
        text: typeof parsed.text === 'string' ? parsed.text : '',
        lines: Array.isArray(parsed.lines) ? parsed.lines : [],
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 9. Natural Neural Read-Aloud Speech Synthesis (Gemini 3.8 Flash Lite TTS -> audio/wav)
  app.post('/api/tts', async (req: Request, res: Response) => {
    try {
      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const rawVoice = typeof req.body?.voiceName === 'string' ? req.body.voiceName.trim() : 'Kore';
      const rawStyle = typeof req.body?.style === 'string' ? req.body.style.trim() : 'clear';

      if (!rawText) {
        return res.status(400).json({ error: 'Text is required for speech synthesis.' });
      }
      if (rawText.length > 1400) {
        return res.status(400).json({ error: 'Text chunk exceeds 1,400 character limit.' });
      }

      const styleDescription = TTS_STYLE_PROMPTS[rawStyle] ?? TTS_STYLE_PROMPTS.clear;

      // ChatGPT voices use the OpenAI key, whatever the main AI provider is.
      if (rawVoice.startsWith('openai:')) {
        const openaiVoice = rawVoice.slice(7);
        if (!OPENAI_TTS_VOICES.has(openaiVoice)) {
          return res.status(400).json({ error: 'Unknown ChatGPT voice.' });
        }
        if (!readEnv('OPENAI_API_KEY')) {
          return res.status(403).json({
            error: 'ChatGPT voices need a ChatGPT API key. Add one in the AI provider settings, or pick another voice.',
          });
        }
        try {
          const mp3 = Buffer.from(
            await speakWithOpenAI(rawText, openaiVoice, styleDescription, readEnv('OPENAI_API_KEY'))
          );
          res.setHeader('Content-Type', 'audio/mpeg');
          res.setHeader('Content-Length', String(mp3.length));
          res.setHeader('Cache-Control', 'private, max-age=3600');
          return res.status(200).send(mp3);
        } catch (err) {
          const raw = err instanceof Error ? err.message : String(err);
          if (raw.includes('API_KEY_INVALID')) {
            return res.status(403).json({ error: 'ChatGPT API key was rejected. Check it in the AI provider settings.' });
          }
          const { status, message } = formatApiError(err);
          return res.status(status).json({ error: raw.startsWith('ChatGPT') ? raw : message });
        }
      }

      const voiceName = ALLOWED_TTS_VOICES.has(rawVoice) ? rawVoice : 'Kore';
      if (!readEnv('GEMINI_API_KEY')) {
        return res.status(403).json({
          error: 'Studio voices like Kore need a Gemini API key. Add one in the AI provider settings, or pick a ChatGPT or device voice.',
        });
      }

      const ttsAi = getTtsGenAIClient();
      const response = await ttsAi.models.generateContent({
        model: TTS_MODEL_NAME,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: rawText,
                speechMetadata: {
                  style: styleDescription,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        return res.status(502).json({ error: 'Speech engine returned empty audio.' });
      }

      const wavBuffer = Buffer.from(base64Audio, 'base64');
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', String(wavBuffer.length));
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return res.status(200).send(wavBuffer);
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 10. Book Digest v2 — Stage 0: Classify Book & Chapters (Prompt A)
  app.post('/api/digest/classify', async (req: Request, res: Response) => {
    try {
      const { title, totalPages = 1, firstPagesText = '', headingOutline = '' } = req.body ?? {};
      if (!firstPagesText || typeof firstPagesText !== 'string') {
        return res.status(400).json({ error: 'First pages text with [[p.N]] markers is required.' });
      }

      const ai = getGenAIClient();
      const prompt = `You are classifying a book so it can be distilled correctly.
Input: the table of contents and the first 10 pages, with [[p.N]] page markers, plus a page-heading map covering all ${totalPages} pages.
Return JSON: {"book_type": one of ["reference","practitioner","standard","tutorial","argument","mixed"],
"audience": string, "purpose": string,
"chapters": [{"title": string, "start_page": int, "end_page": int, "type": same enum minus "mixed", "pages_estimated": boolean}]}
Use only the input. If a chapter's page range is unclear, estimate from headings and set "pages_estimated": true.
Book Title: ${String(title || 'Untitled Book')}
Total Pages: ${Number(totalPages) || 1}

--- FIRST PAGES & TOC (WITH [[p.N]] MARKERS) ---
${firstPagesText.slice(0, 32000)}

--- FULL BOOK HEADING INDEX ---
${String(headingOutline || '').slice(0, 14000)}`;

      const response = await generateContentResilient(ai, {
        contents: prompt,
        config: {
          systemInstruction:
            'Classify books accurately for structured distillation. Use exact PDF page numbers from the [[p.N]] markers. Cover the substantive body chapters (skip pure cover/copyright/blank pages when listing chapters).',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              book_type: {
                type: Type.STRING,
                enum: ['reference', 'practitioner', 'standard', 'tutorial', 'argument', 'mixed'],
              },
              audience: { type: Type.STRING },
              purpose: { type: Type.STRING },
              chapters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    start_page: { type: Type.INTEGER },
                    end_page: { type: Type.INTEGER },
                    type: {
                      type: Type.STRING,
                      enum: ['reference', 'practitioner', 'standard', 'tutorial', 'argument'],
                    },
                    pages_estimated: { type: Type.BOOLEAN },
                  },
                  required: ['title', 'start_page', 'end_page', 'type'],
                },
              },
            },
            required: ['book_type', 'audience', 'purpose', 'chapters'],
          },
        },
      });

      const parsed = safeParseJson<Record<string, unknown>>(
        response.text ?? '{}',
        'Stage 0 book classification'
      );
      return res.json({ ...parsed, modelUsed: MODEL_NAME });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 11. Book Digest v2 — Stage 1: Full-Chapter Notes (Prompt B)
  app.post('/api/digest/chapter-notes', async (req: Request, res: Response) => {
    try {
      const {
        bookTitle = '',
        bookType = 'practitioner',
        chapterTitle = 'Chapter',
        chapterType = 'practitioner',
        templateLine,
        chapterText = '',
        validPages = [],
      } = req.body ?? {};

      if (!chapterText || typeof chapterText !== 'string') {
        return res.status(400).json({ error: 'Chapter text with [[p.N]] markers is required.' });
      }

      const resolvedTemplate =
        typeof templateLine === 'string' && templateLine.trim()
          ? templateLine.trim()
          : CHAPTER_TYPE_TEMPLATES[
              (chapterType as keyof typeof CHAPTER_TYPE_TEMPLATES) || 'practitioner'
            ] || CHAPTER_TYPE_TEMPLATES.practitioner;

      const ai = getGenAIClient();
      const prompt = `You are reading one chapter of a ${bookType} book ("${bookTitle}") in full, to take notes for a reader who will never read it.
The text has [[p.N]] markers. Every item you return must cite the page(s) it comes from.

Return JSON: {"chapter": string, "items": [ {
  "kind": one of ["idea","detail","action","trap","example"],
  "text": string,            // your own words, plain and specific
  "why": string,             // for ideas and actions: why the book says it matters
  "exact": string|null,      // numbers, commands, IDs, names, copied exactly as printed
  "quote": string,           // up to 25 words copied verbatim from the cited page, for checking
  "pages": [int],
  "importance": 1|2|3,       // 3 = the chapter's value depends on it; 1 = useful but minor
  "depends_on": [int]        // indexes of items this one builds on
} ] }

Use the item shape for a ${chapterType} chapter: ${resolvedTemplate}.
Rules:
- Treat this chapter as a complete, self-contained unit of context. Use only this chapter's text; if something is not in the text, leave it out.
- Synthesize "text" and "why" in your OWN plain, specific words after reading the whole chapter—NEVER do extractive sentence-picking or copy-paste prose sentences verbatim into "text".
- Copy exact numbers, thresholds, commands, event IDs, control IDs, syntax, and named steps verbatim ONLY into "exact", and copy a short <=25-word verification snippet into "quote".
- Keep one example per idea at most, and only if it shows something the idea alone does not.
- Skip preface/author anecdotes, table-of-contents lines, running headers, footers, page numbers, and repeated wording.
- No filler and no meta-commentary ("this chapter discusses…").

Chapter Title: ${chapterTitle}

--- BEGIN CHAPTER TEXT ---
${chapterText.slice(0, 78000)}
--- END CHAPTER TEXT ---`;

      const response = await generateContentResilient(ai, {
        contents: prompt,
        config: {
          systemInstruction:
            'You are a rigorous technical reader synthesizing high-signal chapter notes from a full chapter unit. Rewrite ideas, actions, and pitfalls in your own clear, specific words (avoid extractive sentence copying), cite exact [[p.N]] page numbers, copy technical identifiers/commands/numbers verbatim into `exact`, and include a verbatim verification `quote` from the cited page.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              chapter: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    kind: {
                      type: Type.STRING,
                      enum: ['idea', 'detail', 'action', 'trap', 'example'],
                    },
                    text: { type: Type.STRING },
                    why: { type: Type.STRING },
                    exact: { type: Type.STRING, nullable: true },
                    quote: { type: Type.STRING },
                    pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                    importance: { type: Type.INTEGER },
                    depends_on: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                  },
                  required: ['kind', 'text', 'why', 'quote', 'pages', 'importance'],
                },
              },
            },
            required: ['chapter', 'items'],
          },
        },
      });

      const parsed = safeParseJson<{
        chapter?: string;
        items?: Array<{
          kind: 'idea' | 'detail' | 'action' | 'trap' | 'example';
          text: string;
          why: string;
          exact?: string | null;
          quote: string;
          pages: number[];
          importance: number;
          depends_on?: number[];
        }>;
      }>(response.text ?? '{}', 'Stage 1 chapter notes');

      // Immediate deterministic Stage 3 pre-check on chapter notes (valid pages, fuzzy quote match, drop symbol noise)
      const validSet = new Set<number>(
        Array.isArray(validPages) ? validPages.map((p: unknown) => Math.floor(Number(p))) : []
      );
      // Parse page slices from [[p.N]] markers for fuzzy quote matching
      const pageSlices = new Map<number, string>();
      const markerRegex = /\[\[p\.(\d+)\]\]\s*([\s\S]*?)(?=\[\[p\.\d+\]\]|$)/g;
      let match: RegExpExecArray | null;
      while ((match = markerRegex.exec(chapterText)) !== null) {
        const pNum = parseInt(match[1], 10);
        pageSlices.set(pNum, (pageSlices.get(pNum) || '') + ' ' + match[2]);
      }

      let droppedCount = 0;
      const verifiedItems = [];
      for (const item of parsed.items || []) {
        const cleanedPages = (item.pages || [])
          .map((p) => Math.floor(Number(p)))
          .filter((p) => Number.isFinite(p) && (validSet.size === 0 || validSet.has(p)));
        const uniquePages = [...new Set(cleanedPages)].sort((a, b) => a - b);

        if (uniquePages.length === 0 || isMostlySymbolsOrNonWords(item.text || '')) {
          droppedCount += 1;
          continue;
        }

        // Verify verbatim quote against cited page(s) using OCR-tolerant fuzzy matcher
        const citedTexts = uniquePages.map((p) => pageSlices.get(p) || '').filter(Boolean);
        // A note with no quote, or citing pages this request never contained, cannot be
        // checked, so it is dropped (an empty quote used to skip the check entirely).
        if (!item.quote || !item.quote.trim() || citedTexts.length === 0) {
          droppedCount += 1;
          continue;
        }
        if (!fuzzyQuoteMatchesPages(item.quote, citedTexts)) {
          // If quote didn't match the cited page, check if it actually belongs to another page in the chapter
          let relocatedPage: number | null = null;
          for (const [pNum, pTxt] of pageSlices.entries()) {
            if (fuzzyQuoteMatchesPages(item.quote, [pTxt])) {
              relocatedPage = pNum;
              break;
            }
          }
          if (relocatedPage !== null) {
            uniquePages.splice(0, uniquePages.length, relocatedPage);
          } else {
            // Quote doesn't appear on cited page — drop ungrounded note
            droppedCount += 1;
            continue;
          }
        }

        const imp = item.importance === 3 ? 3 : item.importance === 1 ? 1 : 2;
        verifiedItems.push({
          kind: item.kind || 'idea',
          text: (item.text || '').replace(/\s+/g, ' ').trim(),
          why: (item.why || '').replace(/\s+/g, ' ').trim(),
          exact:
            typeof item.exact === 'string' && item.exact.trim().length > 0
              ? item.exact.trim()
              : null,
          quote: (item.quote || '').replace(/\s+/g, ' ').trim().slice(0, 220),
          pages: uniquePages,
          importance: imp as 1 | 2 | 3,
          depends_on: Array.isArray(item.depends_on) ? item.depends_on : [],
        });
      }

      return res.json({
        chapter: parsed.chapter || chapterTitle,
        items: verifiedItems,
        droppedCount,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 12. Book Digest v2 — Stage 2: Whole-Book Synthesis (Prompt C)
  app.post('/api/digest/synthesize', async (req: Request, res: Response) => {
    try {
      const {
        bookTitle = 'Book',
        bookType = 'practitioner',
        audience = '',
        purpose = '',
        targetWords = 1200,
        chapters = [],
        chapterNotes = [],
        fullBookText,
        coverageMisses,
      } = req.body ?? {};

      if (!Array.isArray(chapterNotes) || chapterNotes.length === 0) {
        return res.status(400).json({ error: 'Chapter notes JSON is required for synthesis.' });
      }

      const missesBlock =
        Array.isArray(coverageMisses) && coverageMisses.length > 0
          ? `\n\n--- COVERAGE GAPS TO INCLUDE (from Stage 4 check; integrate these verified facts into the appropriate digest sections with their exact page numbers) ---\n${JSON.stringify(coverageMisses, null, 2)}`
          : '';

      const fullTextBlock =
        typeof fullBookText === 'string' && fullBookText.trim().length > 0
          ? `\n\n--- FULL BOOK TEXT (WITH [[p.N]] PAGE MARKERS) ---\n${fullBookText.slice(0, 420000)}`
          : '';

      // Never cut the notes JSON mid-way (later chapters used to vanish): condense evenly
      // so every chapter keeps its most important notes. The client already does this; this
      // is the guard for other callers.
      const condensedNotes = condenseChapterNotesForSynthesis(chapterNotes, 180_000);

      const ai = getGenAIClient();
      const prompt = `You are writing the Digest of a ${bookType} book ("${bookTitle}") for a busy reader. After reading it, they should know
what they would have taken from the whole book.
Audience: ${audience || 'Busy technical practitioners and learners'}
Book Purpose: ${purpose || 'Practical mastery of the book'}
Input: all chapter notes (JSON) and, if provided, the full text with [[p.N]] markers.

Rank items by:
(1) support: how much of the book rests on it, how often the book returns to it, how many items depend on it;
(2) cost of missing it: a reader who skipped it would act wrongly or miss a key fact.

Return JSON: {
 "point": {"text": string, "pages": [int]},
 "core_ideas": [ {"claim": string, "reasoning": string, "pages": [int], "depth": "brief"|"core"} ],
 "details": [ {"text": string, "exact": string|null, "pages": [int], "depth": "core"|"full"} ],
 "do": [ {"action": string, "when": string, "pages": [int], "depth": "core"|"full"} ],
 "watch_out": [ {"text": string, "pages": [int], "depth": "core"|"full"} ],
 "chapter_map": [ {"chapter": string, "pages": [int,int], "line": string} ],
 "beyond_the_book": [ {"text": string} ]
}
Rules:
- "point" is ONE crisp paragraph stating what the book is for, who it is for, and its central argument/purpose.
- Return 5 to 12 "core_ideas" ordered by rank. Exactly 5 core ideas get depth "brief"; the remaining get depth "core".
- Each core idea has a one-sentence "claim" in the book's own terms, then 2–4 sentences of "reasoning" on why the book says it is true or matters.
- Copy exact numbers, thresholds, commands, syntax, event IDs, control IDs, field names, and named steps verbatim into "details[].exact". Never round or rephrase them.
- "do" lists recommended actions in the order the book gives them; each explicitly says "when" it applies.
- "watch_out" lists mistakes the book warns about and cases where its advice changes.
- "chapter_map" has one crisp line per chapter: what it holds and why a reader would go there.
- Merge items that say the same thing. Keep the most specific wording and all their pages.
- Every item keeps at least one page from the notes. Never invent a page.
- Total length of the full digest: about ${Number(targetWords) || 1200} words.
- Anything not supported by the notes or text goes ONLY in "beyond_the_book" (never mixed into the sections above).

--- CHAPTER LIST ---
${JSON.stringify(chapters)}

--- ALL CHAPTER NOTES (JSON) ---
${JSON.stringify(condensedNotes.notes)}${missesBlock}${fullTextBlock}`;

      const response = await generateContentResilient(ai, {
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          systemInstruction:
            'You are synthesizing a deeply accurate, book-type-aware Book Digest from whole-chapter notes. Write clear, substantive notes the way an expert practitioner writes after reading the whole book—never pick random sentences, never invent pages, never mix outside commentary into the book-grounded sections.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              point: {
                type: Type.OBJECT,
                properties: {
                  text: { type: Type.STRING },
                  pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                },
                required: ['text', 'pages'],
              },
              core_ideas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    claim: { type: Type.STRING },
                    reasoning: { type: Type.STRING },
                    pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                    depth: { type: Type.STRING, enum: ['brief', 'core'] },
                  },
                  required: ['claim', 'reasoning', 'pages', 'depth'],
                },
              },
              details: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    exact: { type: Type.STRING, nullable: true },
                    pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                    depth: { type: Type.STRING, enum: ['core', 'full'] },
                  },
                  required: ['text', 'pages', 'depth'],
                },
              },
              do: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    action: { type: Type.STRING },
                    when: { type: Type.STRING },
                    pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                    depth: { type: Type.STRING, enum: ['core', 'full'] },
                  },
                  required: ['action', 'when', 'pages', 'depth'],
                },
              },
              watch_out: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                    depth: { type: Type.STRING, enum: ['core', 'full'] },
                  },
                  required: ['text', 'pages', 'depth'],
                },
              },
              chapter_map: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    chapter: { type: Type.STRING },
                    pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                    line: { type: Type.STRING },
                  },
                  required: ['chapter', 'pages', 'line'],
                },
              },
              beyond_the_book: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                  },
                  required: ['text'],
                },
              },
            },
            required: [
              'point',
              'core_ideas',
              'details',
              'do',
              'watch_out',
              'chapter_map',
              'beyond_the_book',
            ],
          },
        },
      });

      const parsed = safeParseJson<Record<string, unknown>>(
        response.text ?? '{}',
        'Stage 2 book synthesis'
      );
      return res.json({ digest: parsed, modelUsed: MODEL_NAME });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 13. Book Digest v2 — Stage 3: Verify Digest Items Against Cited Pages (Prompt D)
  app.post('/api/digest/verify', async (req: Request, res: Response) => {
    try {
      const { items = [] } = req.body ?? {};
      if (!Array.isArray(items) || items.length === 0) {
        return res.json({ results: [] });
      }

      const ai = getGenAIClient();
      const batch = items.slice(0, 10) as Array<{
        id: string;
        fields?: Record<string, string>;
        itemText?: string;
        exact?: string | null;
        pages: number[];
        pageContext: string;
      }>;

      // Every reader-facing field of the item is checked, and a correction must restate all
      // of them, so a fix can never leave the old claim, value or condition in another field.
      const fieldsOf = (it: (typeof batch)[number]): Record<string, string> => {
        if (it.fields && typeof it.fields === 'object' && Object.keys(it.fields).length > 0) return it.fields;
        const legacy: Record<string, string> = { text: String(it.itemText || '') };
        if (it.exact) legacy.exact = String(it.exact);
        return legacy;
      };

      const blocks = batch
        .map((it, idx) => {
          const fields = fieldsOf(it);
          const fieldLines = Object.entries(fields)
            .map(([k, v]) => `  ${k}: ${String(v)}`)
            .join('\n');
          return `### ITEM ${idx + 1} (id: "${it.id}")
Fields:
${fieldLines}
Field names: ${JSON.stringify(
            Object.keys(fields)
          )}
Cited pages: ${JSON.stringify(it.pages)}
Page text:
${String(it.pageContext || '').slice(0, 16_500)}`;
        })
        .join('\n\n---\n\n');

      const prompt = `For EACH item below you get the page text (with [[p.N]] markers) and every field of one digest item.
Check EVERY field against the page text: claims, explanations, numbers, units, thresholds, durations, commands, IDs,
versions, names, conditions ("when"), negations, and any advice on why or how to apply it.
Return JSON: {"results": [{"id": string, "verdict": "supported"|"partly"|"not_supported", "fixed_fields": [{"name": string, "value": string}]}]}
- "supported": every field is supported by the page. fixed_fields = [].
- "partly" or "not_supported": if a corrected version of the WHOLE item is fully supported by the page, return it in
  fixed_fields with one entry for EVERY field name listed for that item (same names), each rewritten so that no field
  contradicts or goes beyond the page. If the page cannot support a corrected item, return fixed_fields = [].
Allow only for minor OCR spacing differences; a changed number, unit, identifier or negation is NOT a spacing difference.

${blocks}`;

      const response = await generateContentResilient(ai, {
        contents: prompt,
        config: {
          systemInstruction:
            'You are a strict fact-checker verifying book digest items against their exact cited pages. Check every field of every item. Corrections must restate every field of the item so nothing wrong is left behind.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              results: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    verdict: {
                      type: Type.STRING,
                      enum: ['supported', 'partly', 'not_supported'],
                    },
                    fixed_fields: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: { name: { type: Type.STRING }, value: { type: Type.STRING } },
                        required: ['name', 'value'],
                      },
                    },
                  },
                  required: ['id', 'verdict'],
                },
              },
            },
            required: ['results'],
          },
        },
      });

      const parsed = safeParseJson<{
        results?: Array<{
          id: string;
          verdict: 'supported' | 'partly' | 'not_supported';
          fixed_fields?: Array<{ name: string; value: string }>;
        }>;
      }>(response.text ?? '{}', 'Stage 3 verification');

      const results = (parsed.results || []).map((r) => {
        const fixed: Record<string, string> = {};
        for (const f of r.fixed_fields || []) if (f && typeof f.name === 'string') fixed[f.name] = String(f.value ?? '');
        return { id: r.id, verdict: r.verdict, fixedFields: Object.keys(fixed).length > 0 ? fixed : null };
      });
      return res.json({ results });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 14. Book Digest v2 — Stage 4: Chapter Coverage Audit (Prompt E)
  app.post('/api/digest/coverage', async (req: Request, res: Response) => {
    try {
      const { bookTitle = '', chapterTitle = '', chapterText = '', digestJson } = req.body ?? {};
      if (!chapterText || !digestJson) {
        return res.status(400).json({ error: 'Chapter text and digest JSON are required.' });
      }

      const ai = getGenAIClient();
      const prompt = `Book: "${bookTitle}" — Chapter: "${chapterTitle}"

Step 1. From this chapter's full text (with [[p.N]] markers), write 5–8 high-value questions that a reader of the chapter should be able to answer. Each question has its answer_from_book and exact integer page number.
Step 2. Using ONLY the digest JSON provided below (do not use outside knowledge), check whether the digest answers each question accurately and set "digest_answers_it": true or false.

Return JSON: {"questions": [{"question": string, "answer_from_book": string, "page": int, "digest_answers_it": boolean}]}

--- CHAPTER FULL TEXT ---
${String(chapterText).slice(0, 48000)}

--- DIGEST JSON TO TEST ---
${JSON.stringify(digestJson).slice(0, 40000)}`;

      const response = await generateContentResilient(ai, {
        contents: prompt,
        config: {
          systemInstruction:
            'You are an objective comprehension evaluator. Generate practical, core questions from the chapter text (skip trivial dates/foreword trivia), then judge strictly whether the digest alone answers each question.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    answer_from_book: { type: Type.STRING },
                    page: { type: Type.INTEGER },
                    digest_answers_it: { type: Type.BOOLEAN },
                  },
                  required: ['question', 'answer_from_book', 'page', 'digest_answers_it'],
                },
              },
            },
            required: ['questions'],
          },
        },
      });

      const parsed = safeParseJson<{
        questions?: Array<{
          question: string;
          answer_from_book: string;
          page: number;
          digest_answers_it: boolean;
        }>;
      }>(response.text ?? '{}', 'Stage 4 coverage check');

      return res.json({ questions: parsed.questions || [] });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 15. Book Digest v2 — Across Books Linker (Section 8: "Also in: Book X, p.N" + 1-line difference)
  app.post('/api/digest/cross-links', async (req: Request, res: Response) => {
    try {
      const { currentBookTitle = '', coreIdeas = [], otherBooks = [] } = req.body ?? {};
      if (!Array.isArray(coreIdeas) || !Array.isArray(otherBooks) || otherBooks.length === 0) {
        return res.json({ links: [] });
      }

      const ai = getGenAIClient();
      const prompt = `Compare the core ideas of "${currentBookTitle}" against the core ideas of other books in the reader's library.
Only create a link when two books genuinely cover the same concept, control, mechanism, or decision.
For each match, return the exact bookId, bookTitle, exact page integer from the other book, and ONE concise sentence explaining how the other book's angle or detail differs.
Return at most 8 high-signal links. If there are no strong overlaps, return an empty array.

Current Book Core Ideas:
${JSON.stringify(coreIdeas)}

Other Books in Library:
${JSON.stringify(otherBooks)}`;

      const response = await generateContentResilient(ai, {
        contents: prompt,
        config: {
          systemInstruction:
            'Keep each book separate. Only link genuinely shared concepts between books, using exact bookId and page numbers from the input.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              links: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    coreIdeaId: { type: Type.STRING },
                    bookId: { type: Type.STRING },
                    bookTitle: { type: Type.STRING },
                    page: { type: Type.INTEGER },
                    difference: { type: Type.STRING },
                  },
                  required: ['coreIdeaId', 'bookId', 'bookTitle', 'page', 'difference'],
                },
              },
            },
            required: ['links'],
          },
        },
      });

      const parsed = safeParseJson<{
        links?: Array<{
          coreIdeaId: string;
          bookId: string;
          bookTitle: string;
          page: number;
          difference: string;
        }>;
      }>(response.text ?? '{}', 'Cross-book links');

      const validOtherIds = new Set(otherBooks.map((b: { bookId: string }) => b.bookId));
      const safeLinks = (parsed.links || []).filter(
        (l) => validOtherIds.has(l.bookId) && l.difference?.trim()
      );
      return res.json({ links: safeLinks });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 16. Book Digest Addendum — TL;DR (30s), Summary (5m, 300-500 words), & Key Insights (10m, 7-12)
  // Built strictly from Stage 2 Digest JSON (never picked straight out of raw text).
  app.post('/api/digest/brief-pack', async (req: Request, res: Response) => {
    try {
      const { bookTitle = '', digestJson, fullBookText } = req.body ?? {};
      if (!digestJson || typeof digestJson !== 'object') {
        return res.status(400).json({ error: 'Stage 2 digest JSON is required.' });
      }

      const ai = getGenAIClient();
      // Whole entries are dropped from the end of the lowest-priority lists if needed;
      // the JSON is never cut part-way through an item.
      const digestStr = JSON.stringify(
        fitArraysToBudget(digestJson ?? {}, ['watch_out', 'do', 'details', 'core_ideas', 'chapter_map'], 65_000).value
      );
      const fullTextSlice =
        typeof fullBookText === 'string' && fullBookText.trim().length > 0
          ? `\n\n--- FULL BOOK TEXT FOR EXACT PAGE VERIFICATION (WITH [[p.N]] MARKERS) ---\n${fullBookText.slice(0, 260000)}`
          : '';

      const tldrPrompt = `Using only the book digest JSON provided for "${bookTitle}", write a TL;DR for a busy reader.
Return JSON: {"lines": [{"text": string, "pages": [int]}], "start_with": {"text": string, "pages": [int]}}
- "lines" MUST contain exactly 4 lines:
  - Line 1: what the book gives the reader in one sentence (who it's for, what you'll be able to do).
  - Lines 2–4: the three most important takeaways. Each one is a concrete fact or action, NOT a topic label.
- "start_with": the single thing to do or read first, with its exact page(s).
- No book title, author, foreword, acknowledgements or table-of-contents content.
- No topic labels ("covers logging") — state what the book actually says.
- Keep numbers, IDs and commands exactly as in the digest. Every line cites pages from the digest.

--- STAGE 2 BOOK DIGEST JSON ---
${digestStr}${fullTextSlice}`;

      const summaryPrompt = `Using only the book digest JSON provided for "${bookTitle}", write a one-page summary (300–500 words).
Return JSON: {
  "purpose": {"text": string, "pages": [int]},
  "approach": [{"part": string, "text": string, "pages": [int]}],
  "after_reading": string,
  "limits": [{"text": string, "beyond_the_book": boolean, "pages": [int]}],
  "chapter_summaries": [{"chapter": string, "summary": string}]
}
- "purpose": 2–3 sentences on purpose and intended reader.
- "approach": the main argument or method, part by part, in the book's own order. One short concrete paragraph per major part. Keep specific names, numbers, IDs, commands, and steps.
- "after_reading": 2–3 sentences on what the reader can concretely do after reading.
- "limits": what the book doesn't cover or where it's dated. Mark any limit NOT explicitly stated in the book as "beyond_the_book": true. For a limit the book states itself, give the page(s) where it says so in "pages"; for a beyond-the-book limit, "pages" is [].
- "chapter_summaries": optional 3–5 sentence summary per chapter from chapter_map so readers can expand any chapter in the chapter map.
- Follow the book's own order. Your own words, specific and concrete. Stay between 300 and 500 words for purpose + approach + after_reading + limits.
- No sentences lifted from the foreword or introduction unless they state the book's purpose.

--- STAGE 2 BOOK DIGEST JSON ---
${digestStr}${fullTextSlice}`;

      const insightsPrompt = `Using only the book digest JSON provided for "${bookTitle}", choose 7–12 key insights.
Return JSON: {"insights": [{"insight": string, "why_it_matters": string, "apply_it": string, "pages": [int], "rank": int}]}
Each insight has four parts:
- "insight": one sentence, specific and non-obvious.
- "why_it_matters": the consequence of knowing or missing it (1–2 sentences).
- "apply_it": what to do with it and when (1 concrete sentence).
- "pages": exact integer page numbers from the digest.
Before including an insight, run the 3-part insight test on it:
(1) A reader who only skimmed the table of contents would NOT already know it.
(2) It changes what the reader would do or decide.
(3) It is specific enough to check against the cited page.
Drop any candidate that fails. No two insights may say the same thing. Rank 1..N by how much of the book depends on it.

--- STAGE 2 BOOK DIGEST JSON ---
${digestStr}${fullTextSlice}`;

      const [tldrRes, summaryRes, insightsRes] = await Promise.all([
        generateContentResilient(ai, {
          contents: tldrPrompt,
          config: {
            systemInstruction:
              'Write an ultra-sharp 30-second TL;DR from the verified Stage 2 Book Digest. Every line must be a concrete fact or action with exact numbers/IDs/commands preserved and exact page numbers cited.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                lines: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      text: { type: Type.STRING },
                      pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                    },
                    required: ['text', 'pages'],
                  },
                },
                start_with: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                  },
                  required: ['text', 'pages'],
                },
              },
              required: ['lines', 'start_with'],
            },
          },
        }),
        generateContentResilient(ai, {
          contents: summaryPrompt,
          config: {
            systemInstruction:
              'Write a crisp, concrete one-page summary (300–500 words) in the book’s own sequence from the verified Stage 2 Book Digest. Keep real numbers, event IDs, commands, and named steps.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                purpose: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                  },
                  required: ['text', 'pages'],
                },
                approach: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      part: { type: Type.STRING },
                      text: { type: Type.STRING },
                      pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                    },
                    required: ['part', 'text', 'pages'],
                  },
                },
                after_reading: { type: Type.STRING },
                limits: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      text: { type: Type.STRING },
                      beyond_the_book: { type: Type.BOOLEAN },
                      pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                    },
                    required: ['text', 'beyond_the_book'],
                  },
                },
                chapter_summaries: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      chapter: { type: Type.STRING },
                      summary: { type: Type.STRING },
                    },
                    required: ['chapter', 'summary'],
                  },
                },
              },
              required: ['purpose', 'approach', 'after_reading', 'limits'],
            },
          },
        }),
        generateContentResilient(ai, {
          contents: insightsPrompt,
          config: {
            systemInstruction:
              'Select 7–12 non-obvious, decision-changing, page-verifiable key insights strictly from the Stage 2 Book Digest. Never output obvious platitudes or TOC restatements.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                insights: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      insight: { type: Type.STRING },
                      why_it_matters: { type: Type.STRING },
                      apply_it: { type: Type.STRING },
                      pages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                      rank: { type: Type.INTEGER },
                    },
                    required: ['insight', 'why_it_matters', 'apply_it', 'pages', 'rank'],
                  },
                },
              },
              required: ['insights'],
            },
          },
        }),
      ]);

      const tldr = safeParseJson<Record<string, unknown>>(tldrRes.text ?? '{}', 'Addendum TL;DR');
      const summary = safeParseJson<Record<string, unknown>>(
        summaryRes.text ?? '{}',
        'Addendum Summary'
      );
      const insightsObj = safeParseJson<{ insights?: unknown[] }>(
        insightsRes.text ?? '{}',
        'Addendum Key Insights'
      );

      return res.json({
        tldr,
        summary,
        key_insights: Array.isArray(insightsObj.insights) ? insightsObj.insights : [],
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // Always return JSON for unmatched /api/* endpoints (never fall through to SPA index.html)
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Express JSON error handler for /api/* (catches Multer errors, payload limit errors, malformed JSON)
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const e = err as { code?: string; status?: number; statusCode?: number; type?: string; message?: string };
    if (e?.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'File exceeds the 50 MB server upload limit.' });
      return;
    }
    if (e?.type === 'entity.too.large' || e?.status === 413 || e?.statusCode === 413) {
      res.status(413).json({ error: 'Request payload is too large. Retry to use compact section sampling.' });
      return;
    }
    const status = typeof e?.status === 'number' ? e.status : typeof e?.statusCode === 'number' ? e.statusCode : 500;
    res.status(status).json({ error: e?.message || 'Unexpected API server error.' });
  });

  const httpServer = http.createServer(app);
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.requestTimeout = 180_000;

  // Mount Vite in dev, or serve static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !disableHmr,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  // HOST lets the desktop build bind to 127.0.0.1 only; AI Studio keeps 0.0.0.0.
  const HOST = process.env.HOST || '0.0.0.0';
  httpServer.listen(PORT, HOST, () => {
    console.log(`Framework Distiller server running at http://${HOST}:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
