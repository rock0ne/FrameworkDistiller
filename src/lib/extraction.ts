// Extraction manifest: records what the parser kept, so the app can say plainly which
// pages were never read instead of silently dropping them (review P0 item 1).
import type { ExtractionManifest } from '../types';

/** Pages of a PDF that did not end up as a section (no text layer, or emptied by cleaning). */
export function missingPageNumbers(
  totalPages: number,
  kept: Array<{ pageNumber?: number }>,
  knownUnreadable: number[] = []
): number[] {
  const keptSet = new Set(kept.map((s) => s.pageNumber));
  const out = new Set(knownUnreadable);
  for (let p = 1; p <= totalPages; p++) if (!keptSet.has(p)) out.add(p);
  return [...out].sort((a, b) => a - b);
}

export function pageManifest(
  totalPages: number,
  kept: Array<{ pageNumber?: number }>,
  knownUnreadable: number[] = []
): ExtractionManifest {
  return {
    unit: 'page',
    totalUnits: totalPages,
    extractedUnits: kept.length,
    unreadablePages: missingPageNumbers(totalPages, kept, knownUnreadable),
    builtAt: Date.now(),
  };
}

export function sectionManifest(sectionCount: number): ExtractionManifest {
  return {
    unit: 'section',
    totalUnits: sectionCount,
    extractedUnits: sectionCount,
    unreadablePages: [],
    builtAt: Date.now(),
  };
}

/** Compresses [3,4,5,9] to "3–5, 9" for display. */
export function formatPageRanges(pages: number[], max = 12): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    const p = sorted[i];
    if (p === prev + 1) {
      prev = p;
      continue;
    }
    if (start !== undefined) ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
    start = p;
    prev = p;
  }
  return ranges.length > max ? `${ranges.slice(0, max).join(', ')} and ${ranges.length - max} more` : ranges.join(', ');
}

/** One plain sentence for the reader, or null when every page was read. */
export function describeExtraction(m: ExtractionManifest | undefined): string | null {
  if (!m || m.unit !== 'page' || m.unreadablePages.length === 0) return null;
  return `Read ${m.extractedUnits} of ${m.totalUnits} pages. ${m.unreadablePages.length} page${
    m.unreadablePages.length === 1 ? ' has' : 's have'
  } no readable text and ${m.unreadablePages.length === 1 ? 'is' : 'are'} not in this digest: p. ${formatPageRanges(m.unreadablePages)}.`;
}
