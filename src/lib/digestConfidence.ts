// Confidence wording that travels with a digest line wherever it goes: on screen, read
// aloud, and copied (review of 1.0.2, finding 4). The screen shows short badges; Listen
// and Copy use these full phrases so a warning is never lost off-screen.

export const CONFIDENCE_PHRASES = {
  unconfirmed: '(not confirmed: check the cited page before relying on this)',
  noSource: '(no source page: treat this as unsourced)',
  checkPage: '(poor text quality on the cited page: check the page)',
  interpretation: "(the digest's interpretation, not a statement from the book)",
  textRemoved: '(description removed: the page check did not support it)',
} as const;

export interface ConfidenceInfo {
  pages?: number[];
  ocrWarning?: boolean;
  verificationStatus?: 'supported' | 'fixed' | 'unverified';
}

/**
 * The qualifiers for one line, joined. `modelChecked` is true for AI-built digests, where
 * "unverified" means the page check could not confirm the line; offline digests carry
 * their own whole-digest notice instead. `requirePages` is false for lines that never
 * carry pages (chapter descriptions use the chapter's page range).
 */
export function confidenceNote(item: ConfidenceInfo, modelChecked: boolean, requirePages = true): string {
  const notes: string[] = [];
  if (requirePages && (!item.pages || item.pages.length === 0)) notes.push(CONFIDENCE_PHRASES.noSource);
  if (item.ocrWarning) notes.push(CONFIDENCE_PHRASES.checkPage);
  if (modelChecked && item.verificationStatus === 'unverified') notes.push(CONFIDENCE_PHRASES.unconfirmed);
  return notes.join(' ');
}

/**
 * The notice shown when chapter notes had to be condensed for synthesis. It gives the
 * chapter count as represented/total and names any chapter left out (review of 1.0.2, finding 1).
 */
export function describeSynthesisInput(report: {
  condensed: boolean;
  chaptersTotal: number;
  chaptersRepresented: number;
  notesTotal: number;
  notesIncluded: number;
  omittedChapters?: string[];
} | undefined): string | null {
  if (!report?.condensed) return null;
  const notes = `The book's notes were too long to send whole, so the digest was written from ${report.notesIncluded} of ${report.notesTotal} chapter notes`;
  const caveat = 'Exceptions, warnings and exact values in notes that were left out may be missing.';
  if (report.chaptersRepresented < report.chaptersTotal) {
    const left = (report.omittedChapters ?? []).join('; ') || 'not recorded';
    return `${notes}. Only ${report.chaptersRepresented} of ${report.chaptersTotal} chapters contributed notes. Left out: ${left}. ${caveat}`;
  }
  return `${notes}, with at least one note from each of the ${report.chaptersTotal} chapters. ${caveat}`;
}

/** Appends the qualifiers to a copied line (nothing when the line is confirmed). */
export function withConfidence(text: string, item: ConfidenceInfo, modelChecked: boolean, requirePages = true): string {
  const note = confidenceNote(item, modelChecked, requirePages);
  return note ? `${text} ${note}` : text;
}
