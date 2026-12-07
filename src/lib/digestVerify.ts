// Page-grounded verification of digest items (review of 1.0.1, findings 1 and 2).
//
// Each item is sent as ALL of its reader-facing fields (claim + reasoning, text + exact,
// action + when, insight + why + apply). A correction must replace every field, and a
// corrected item is checked again before it may be shown as "fixed". Anything the
// verifier did not confirm stays visibly "unverified" and is never used as brief input.

export type VerifySection =
  | 'point'
  | 'core_ideas'
  | 'details'
  | 'do'
  | 'watch_out'
  | 'key_insights'
  | 'tldr'
  | 'start_with'
  | 'purpose'
  | 'approach'
  | 'limit'
  | 'chapter_map';

export interface VerifyUnit {
  id: string;
  section: VerifySection;
  /** Every reader-facing field of the item, by name. Empty optional fields are omitted. */
  fields: Record<string, string>;
  pages: number[];
  pageContext: string;
}

export interface VerifyVerdict {
  verdict: 'supported' | 'partly' | 'not_supported';
  /** Corrected values for the item's fields (must cover all of them to be usable). */
  fixedFields?: Record<string, string> | null;
}

export type VerifyFn = (units: VerifyUnit[]) => Promise<Map<string, VerifyVerdict>>;

export type VerifyOutcome =
  | { status: 'supported'; fields: Record<string, string> }
  | { status: 'fixed'; fields: Record<string, string> }
  | { status: 'unverified'; fields: Record<string, string>; reason: 'no_verdict' | 'no_page' | 'partly_without_fix' | 'fix_not_rechecked' }
  | { status: 'removed'; reason: 'not_supported' | 'fix_rejected' };

export interface VerifyCounts {
  modelChecked: number;
  supportedCount: number;
  fixedCount: number;
  removedCount: number;
  unverifiedCount: number;
  /** Of unverifiedCount: rejected by the check but still shown, marked (review of 1.0.2). */
  rejectedKeptCount: number;
}

/**
 * A correction is usable only if it supplies a non-empty value for every field. A single
 * character is a valid value (an exact value corrected from "1" to "0"; review of 1.0.2).
 */
export function isCompleteFix(original: Record<string, string>, fixed: Record<string, string> | null | undefined): boolean {
  if (!fixed) return false;
  return Object.keys(original).every((k) => typeof fixed[k] === 'string' && fixed[k].trim().length >= 1);
}

/**
 * Runs verification, then re-checks every corrected item against the same pages.
 * Outcomes:
 *  - supported               → kept as checked;
 *  - complete fix, recheck ✓ → all fields replaced, "fixed";
 *  - fix rejected on recheck → removed;
 *  - no complete fix         → not_supported: removed; partly: kept but "unverified";
 *  - no verdict / no page    → kept but "unverified".
 */
export async function verifyWithRecheck(
  units: VerifyUnit[],
  verify: VerifyFn
): Promise<{ outcomes: Map<string, VerifyOutcome>; counts: VerifyCounts }> {
  const outcomes = new Map<string, VerifyOutcome>();
  const checkable = units.filter((u) => u.pageContext.trim().length > 0 && u.pages.length > 0);
  for (const u of units) {
    if (!checkable.includes(u)) outcomes.set(u.id, { status: 'unverified', fields: u.fields, reason: 'no_page' });
  }

  const first = checkable.length > 0 ? await verify(checkable) : new Map<string, VerifyVerdict>();
  const recheck: VerifyUnit[] = [];
  for (const u of checkable) {
    const v = first.get(u.id);
    if (!v) {
      outcomes.set(u.id, { status: 'unverified', fields: u.fields, reason: 'no_verdict' });
    } else if (v.verdict === 'supported') {
      outcomes.set(u.id, { status: 'supported', fields: u.fields });
    } else if (isCompleteFix(u.fields, v.fixedFields)) {
      const fixed: Record<string, string> = {};
      for (const k of Object.keys(u.fields)) fixed[k] = v.fixedFields![k].replace(/\s+/g, ' ').trim();
      recheck.push({ ...u, fields: fixed });
    } else if (v.verdict === 'not_supported') {
      outcomes.set(u.id, { status: 'removed', reason: 'not_supported' });
    } else {
      outcomes.set(u.id, { status: 'unverified', fields: u.fields, reason: 'partly_without_fix' });
    }
  }

  const second = recheck.length > 0 ? await verify(recheck) : new Map<string, VerifyVerdict>();
  for (const u of recheck) {
    const v = second.get(u.id);
    if (v?.verdict === 'supported') outcomes.set(u.id, { status: 'fixed', fields: u.fields });
    else if (!v) outcomes.set(u.id, { status: 'unverified', fields: u.fields, reason: 'fix_not_rechecked' });
    else outcomes.set(u.id, { status: 'removed', reason: 'fix_rejected' });
  }

  const counts: VerifyCounts = { modelChecked: first.size, supportedCount: 0, fixedCount: 0, removedCount: 0, unverifiedCount: 0, rejectedKeptCount: 0 };
  for (const o of outcomes.values()) {
    if (o.status === 'supported') counts.supportedCount += 1;
    else if (o.status === 'fixed') counts.fixedCount += 1;
    else if (o.status === 'removed') counts.removedCount += 1;
    else counts.unverifiedCount += 1;
  }
  return { outcomes, counts };
}

/**
 * Applies outcomes to a list: removed items are dropped; other items get every field
 * from the outcome (so a correction can never leave the old value in another field)
 * and their verification status.
 */
export function applyOutcomes<T extends { verificationStatus?: 'supported' | 'fixed' | 'unverified' }>(
  list: T[],
  idOf: (item: T, index: number) => string,
  setFields: (item: T, fields: Record<string, string>) => T,
  outcomes: Map<string, VerifyOutcome>
): T[] {
  const out: T[] = [];
  list.forEach((item, idx) => {
    const o = outcomes.get(idOf(item, idx));
    if (!o) {
      out.push({ ...item, verificationStatus: 'unverified' });
      return;
    }
    if (o.status === 'removed') return;
    out.push({ ...setFields(item, o.fields), verificationStatus: o.status });
  });
  return out;
}

export const isChecked = (s: { verificationStatus?: string }) =>
  s.verificationStatus === 'supported' || s.verificationStatus === 'fixed';

export function addCounts(a: VerifyCounts, b: VerifyCounts): VerifyCounts {
  return {
    modelChecked: a.modelChecked + b.modelChecked,
    supportedCount: a.supportedCount + b.supportedCount,
    fixedCount: a.fixedCount + b.fixedCount,
    removedCount: a.removedCount + b.removedCount,
    unverifiedCount: a.unverifiedCount + b.unverifiedCount,
    rejectedKeptCount: a.rejectedKeptCount + b.rejectedKeptCount,
  };
}

/**
 * Records that an item the check removed is shown anyway, marked as not confirmed (the
 * point, or a purpose/start line with no checked fallback). The counts then match what
 * the reader sees: one fewer removed, one more shown-but-rejected (review of 1.0.2).
 */
export function keepRejected(counts: VerifyCounts): VerifyCounts {
  return {
    ...counts,
    removedCount: counts.removedCount - 1,
    unverifiedCount: counts.unverifiedCount + 1,
    rejectedKeptCount: counts.rejectedKeptCount + 1,
  };
}

/**
 * Builds the page excerpt sent with an item: up to 4 cited pages sharing one budget, so
 * later cited pages are not cut off (the server applies the same total limit).
 */
export const VERIFY_CONTEXT_BUDGET = 16_000;
export function buildPageContext(pageText: (n: number) => string | undefined, citedPages: number[]): string {
  const cited = citedPages.filter((p) => pageText(p) !== undefined).slice(0, 4);
  if (cited.length === 0) return '';
  const share = Math.floor(VERIFY_CONTEXT_BUDGET / cited.length) - 16;
  return cited.map((p) => `[[p.${p}]]\n${pageText(p)!.slice(0, share)}`).join('\n\n');
}
