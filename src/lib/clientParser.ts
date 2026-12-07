import type { DocumentSection, ExtractionManifest } from '../types';
import { computeSha256Hex, sha256HexOfBytes } from './db';
import { pageManifest } from './extraction';
import { splitIntoSections } from './localExtract';
import {
  pickCleanSectionTitle,
  sanitizeExtractedText,
  stripRepeatingHeadersFooters,
} from './textClean';
import { scorePageTextQuality } from './digestPipeline';

export interface ClientParsedDocument {
  title: string;
  version: string;
  publicationDate: string;
  format: string;
  sha256: string;
  charCount: number;
  sections: DocumentSection[];
  /** What was kept from the file; PDFs list pages with no readable text. */
  extraction?: ExtractionManifest;
}

async function computeArrayBufferSha256(buffer: ArrayBuffer): Promise<string> {
  // Real SHA-256 of the whole file: Web Crypto when available, otherwise a pure-JS SHA-256
  // (the old fallback hashed only a sample and labelled it SHA-256).
  return sha256HexOfBytes(new Uint8Array(buffer));
}

function stripHtmlClient(html: string): string {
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

function stripRtfClient(rtf: string): string {
  return rtf
    .replace(/\{\\[^{}]*\}/g, ' ')
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\[a-z]+-?\d* ?/gi, ' ')
    .replace(/[{}]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseOscalCatalogClient(
  raw: string,
  docIdPrefix: string
): { title?: string; version?: string; sections: DocumentSection[] } | null {
  try {
    const parsed = JSON.parse(raw);
    const catalog = parsed?.catalog;
    if (!catalog || !Array.isArray(catalog.groups)) {
      return null;
    }

    const sections: DocumentSection[] = [];
    const title = typeof catalog.metadata?.title === 'string' ? catalog.metadata.title : undefined;
    const version =
      typeof catalog.metadata?.version === 'string' ? catalog.metadata.version : undefined;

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

    const walkGroup = (
      group: { id?: string; title?: string; controls?: unknown[]; groups?: unknown[] },
      prefix = ''
    ) => {
      const groupLabel = [prefix, group.title || group.id].filter(Boolean).join(' / ');
      const controls = Array.isArray(group.controls) ? group.controls : [];
      if (controls.length > 0) {
        const lines: string[] = [];
        for (const c of controls.slice(0, 35)) {
          const ctrl = c as {
            id?: string;
            title?: string;
            parts?: unknown[];
            controls?: unknown[];
          };
          const idUpper = (ctrl.id || '').toUpperCase();
          const body = extractParts(ctrl.parts || []);
          lines.push(`${idUpper}${ctrl.title ? ` — ${ctrl.title}` : ''}\n${body}`.trim());
          if (Array.isArray(ctrl.controls)) {
            for (const sub of ctrl.controls.slice(0, 12)) {
              const sc = sub as { id?: string; title?: string; parts?: unknown[] };
              const subBody = extractParts(sc.parts || []);
              lines.push(
                `  • ${(sc.id || '').toUpperCase()}${sc.title ? ` (${sc.title})` : ''}: ${subBody}`.trim()
              );
            }
          }
        }
        const content = lines.join('\n\n').trim();
        if (content) {
          const idx = sections.length + 1;
          sections.push({
            id: `${docIdPrefix}-sec-${idx}`,
            index: idx,
            title: groupLabel.slice(0, 90) || `Group ${idx}`,
            refLabel: (group.id || `Group ${idx}`).toUpperCase(),
            content,
          });
        }
      }
      if (Array.isArray(group.groups)) {
        for (const subGroup of group.groups) {
          walkGroup(
            subGroup as { id?: string; title?: string; controls?: unknown[]; groups?: unknown[] },
            groupLabel
          );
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

/**
 * Parses PDF, DOCX, NIST OSCAL JSON, HTML, RTF, Markdown, TXT, CSV, and YAML directly in the browser.
 * Eliminates HTTP upload size caps (e.g., 10 MB+ PDFs like RTFM or NIST manuals) and works 100% offline.
 */
export async function parseFileInBrowser(
  file: File,
  overrides: { title?: string; version?: string } = {},
  onStatus?: (msg: string) => void
): Promise<ClientParsedDocument> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'txt';
  const fallbackTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const docIdPrefix = `sec-${Date.now()}`;

  onStatus?.(`Reading ${file.name} locally & computing SHA-256 pin...`);
  const arrayBuffer = await file.arrayBuffer();
  const sha256 = await computeArrayBufferSha256(arrayBuffer);

  // 1. PDF — parsed directly in browser via lazy-loaded unpdf (zero server upload!)
  if (ext === 'pdf' || file.type === 'application/pdf') {
    const headerBytes = new Uint8Array(arrayBuffer.slice(0, Math.min(1024, arrayBuffer.byteLength)));
    const headerStr = new TextDecoder('latin1').decode(headerBytes);
    if (!headerStr.includes('%PDF-')) {
      // Handle tiny plain-text / markdown files accidentally saved with a .pdf extension
      const asText = new TextDecoder('utf-8', { fatal: false }).decode(arrayBuffer).trim();
      const looksHtml = /^<(?:!doctype|html|head|body)\b/i.test(asText);
      const printableRatio =
        asText.length > 0
          ? (asText.match(/[\x20-\x7E\r\n\t]/g)?.length ?? 0) / asText.length
          : 0;
      if (!looksHtml && printableRatio >= 0.85 && asText.length >= 20) {
        const cleanedText = sanitizeExtractedText(asText) || asText;
        const sections = splitIntoSections(cleanedText, docIdPrefix);
        return {
          title: overrides.title?.trim() || fallbackTitle || 'Imported Document',
          version: overrides.version?.trim() || 'Local copy',
          publicationDate: 'Local import',
          format: 'txt',
          sha256,
          charCount: cleanedText.length,
          sections,
        };
      }
      throw new Error(
        'This file does not appear to be a valid PDF document (missing %PDF header). Verify it opens in a PDF viewer or paste the text directly.'
      );
    }

    onStatus?.(
      `Extracting PDF pages locally in browser (${
        file.size >= 1024 * 1024
          ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
          : `${(file.size / 1024).toFixed(1)} KB`
      })...`
    );
    const { getDocumentProxy, extractText } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(arrayBuffer));
    try {
      const { text } = await extractText(pdf, { mergePages: false });
      const pages = Array.isArray(text) ? text : [String(text || '')];
      const isShortPdf = pages.length <= 3;
      const sections: DocumentSection[] = [];
      const unreadablePages: number[] = [];

      pages.forEach((pageText, idx) => {
        const rawPage = String(pageText || '').replace(/\r\n/g, '\n').trim();
        let cleaned = sanitizeExtractedText(rawPage);
        let realWords = cleaned.match(/\b[a-zA-Z]{2,}\b/g) ?? [];

        // On compact 1-3 page technical reference sheets / tables, keep minimally cleaned raw text
        // if aggressive OCR line filtering stripped short table labels or protocol acronyms.
        if (isShortPdf && (cleaned.length < 16 || realWords.length < 2) && rawPage.length >= 12) {
          cleaned = rawPage
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
            .replace(/[ \t]{2,}/g, ' ')
            .trim();
          realWords = cleaned.match(/\b[a-zA-Z]{2,}\b/g) ?? [];
        }

        const minChars = isShortPdf ? 12 : 24;
        const minWords = isShortPdf ? 2 : 3;
        if (cleaned.length >= minChars && realWords.length >= minWords) {
          const title = pickCleanSectionTitle(cleaned, `Page ${idx + 1}`);
          const quality = scorePageTextQuality(cleaned);
          sections.push({
            id: `${docIdPrefix}-${sections.length + 1}`,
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
        throw new Error(
          'This PDF contains no readable text layer (it appears to be an image-only or un-OCR’d scan). Run OCR first or paste the text.'
        );
      }

      const resolvedTitle = overrides.title?.trim() || fallbackTitle || 'Imported PDF';
      // Every readable page is kept: the old 600-page cap silently dropped the end of long books.
      const cleanedSections = stripRepeatingHeadersFooters(sections, resolvedTitle);
      const charCount = cleanedSections.reduce((sum, s) => sum + s.content.length, 0);
      return {
        title: resolvedTitle,
        version: overrides.version?.trim() || 'Local copy',
        publicationDate: 'Local import',
        format: 'pdf',
        sha256,
        charCount,
        sections: cleanedSections,
        extraction: pageManifest(pages.length, cleanedSections, unreadablePages),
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

  // 2. DOCX — parsed locally via mammoth browser build
  if (
    ext === 'docx' ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    onStatus?.(`Extracting DOCX text locally in browser...`);
    const mammothMod = await import('mammoth');
    const extractRawText =
      mammothMod.extractRawText ??
      (mammothMod as unknown as { default?: { extractRawText?: typeof mammothMod.extractRawText } })
        .default?.extractRawText;
    if (!extractRawText) {
      throw new Error('DOCX browser parser unavailable.');
    }
    const res = await extractRawText({ arrayBuffer });
    const raw = (res.value || '').trim();
    if (!raw) {
      throw new Error('The DOCX file contained no extractable text.');
    }
    const sections = splitIntoSections(raw, docIdPrefix);
    return {
      title: overrides.title?.trim() || fallbackTitle || 'Imported DOCX',
      version: overrides.version?.trim() || 'Local copy',
      publicationDate: 'Local import',
      format: 'docx',
      sha256,
      charCount: raw.length,
      sections,
    };
  }

  // 3. Text-based formats (JSON / OSCAL JSON, HTML, RTF, MD, TXT, CSV, YAML, LOG)
  const rawUtf8 = new TextDecoder('utf-8', { fatal: false }).decode(arrayBuffer);

  if (ext === 'json' || file.type === 'application/json') {
    const oscal = parseOscalCatalogClient(rawUtf8, docIdPrefix);
    if (oscal) {
      const charCount = oscal.sections.reduce((sum, s) => sum + s.content.length, 0);
      return {
        title: overrides.title?.trim() || oscal.title || fallbackTitle || 'OSCAL Catalog',
        version: overrides.version?.trim() || oscal.version || 'Local copy',
        publicationDate: 'Local import',
        format: 'oscal-json',
        sha256,
        charCount,
        sections: oscal.sections,
      };
    }
    let pretty = rawUtf8;
    try {
      pretty = JSON.stringify(JSON.parse(rawUtf8), null, 2);
    } catch {
      // keep raw text if invalid JSON
    }
    const sections = splitIntoSections(pretty, docIdPrefix);
    return {
      title: overrides.title?.trim() || fallbackTitle || 'Imported JSON',
      version: overrides.version?.trim() || 'Local copy',
      publicationDate: 'Local import',
      format: 'json',
      sha256,
      charCount: pretty.length,
      sections,
    };
  }

  if (ext === 'html' || ext === 'htm' || file.type === 'text/html') {
    const stripped = stripHtmlClient(rawUtf8);
    if (!stripped) throw new Error('The HTML file contained no readable text.');
    const sections = splitIntoSections(stripped, docIdPrefix);
    return {
      title: overrides.title?.trim() || fallbackTitle || 'Imported HTML',
      version: overrides.version?.trim() || 'Local copy',
      publicationDate: 'Local import',
      format: 'html',
      sha256,
      charCount: stripped.length,
      sections,
    };
  }

  if (ext === 'rtf' || file.type === 'application/rtf') {
    const stripped = stripRtfClient(rawUtf8);
    if (!stripped) throw new Error('The RTF file contained no readable text.');
    const sections = splitIntoSections(stripped, docIdPrefix);
    return {
      title: overrides.title?.trim() || fallbackTitle || 'Imported RTF',
      version: overrides.version?.trim() || 'Local copy',
      publicationDate: 'Local import',
      format: 'rtf',
      sha256,
      charCount: stripped.length,
      sections,
    };
  }

  const trimmed = rawUtf8.trim();
  if (!trimmed) {
    throw new Error('The uploaded file appears to be empty.');
  }
  const sections = splitIntoSections(trimmed, docIdPrefix);
  return {
    title: overrides.title?.trim() || fallbackTitle || 'Imported Document',
    version: overrides.version?.trim() || 'Local copy',
    publicationDate: 'Local import',
    format: ext || 'txt',
    sha256,
    charCount: trimmed.length,
    sections,
  };
}
