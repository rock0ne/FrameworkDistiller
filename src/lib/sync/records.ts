// Turns the app's library into sync items and back (1.1.0). A book's text (documents) is kept
// apart from its reading place, notes, flags and Q&A (docstate), so moving through a book
// uploads a few hundred bytes, not the whole book again.
import type { AppDatabaseSnapshot, StudyDocument } from '../../types';
import type { SyncItem } from './engine';

export interface SyncedData {
  snapshot: AppDatabaseSnapshot;
  feedSettings: unknown;
  feedSources: unknown;
}

const LIST_COLS = [
  'nodes',
  'edges',
  'flashcards',
  'quizzes',
  'mistakes',
  'selfRegLogs',
  'distractionChains',
  'parkingLot',
  'alertRules',
  'notifications',
  'dailyStudyLogs',
  'feynmanLogs',
  'cveSolutions',
] as const;
type ListCol = (typeof LIST_COLS)[number];

const DOC_STATE_FIELDS = ['readerPosition', 'readerNotes', 'readerFlags', 'qaHistory'] as const;

const idOf = (col: ListCol, v: Record<string, unknown>): string | null => {
  const id = col === 'dailyStudyLogs' ? v.dateKey : v.id;
  return typeof id === 'string' && id ? id : null;
};

export function toSyncItems(data: SyncedData): SyncItem[] {
  const out: SyncItem[] = [];
  const snap = data.snapshot;
  for (const doc of snap.documents ?? []) {
    const body: Record<string, unknown> = { ...doc };
    const state: Record<string, unknown> = {};
    for (const f of DOC_STATE_FIELDS) {
      if (body[f] !== undefined) state[f] = body[f];
      delete body[f];
    }
    out.push({ col: 'documents', id: doc.id, value: body });
    if (Object.keys(state).length) out.push({ col: 'docstate', id: doc.id, value: state });
  }
  for (const col of LIST_COLS) {
    for (const v of (snap[col] as Array<Record<string, unknown>> | undefined) ?? []) {
      const id = idOf(col, v);
      if (id) out.push({ col, id, value: v });
    }
  }
  if (snap.dailyGoal) out.push({ col: 'single', id: 'dailyGoal', value: snap.dailyGoal });
  if (snap.diagnostic) out.push({ col: 'single', id: 'diagnostic', value: snap.diagnostic });
  if (data.feedSettings) out.push({ col: 'single', id: 'feedSettings', value: data.feedSettings });
  if (data.feedSources) out.push({ col: 'single', id: 'feedSources', value: data.feedSources });
  return out;
}

/** Keeps this device's order for items it already had; new ones go at the end. */
function ordered<T>(current: T[], incoming: Map<string, T>, idFn: (v: T) => string | null): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const v of current) {
    const id = idFn(v);
    if (id && incoming.has(id)) {
      out.push(incoming.get(id)!);
      seen.add(id);
    }
  }
  for (const [id, v] of incoming) if (!seen.has(id)) out.push(v);
  return out;
}

/**
 * Applies what a sync brought in to the library as it is now, so anything changed on this
 * device while the sync ran is kept (and goes up next time).
 */
export function applySyncPatch(
  current: SyncedData,
  patch: { set: SyncItem[]; del: Array<{ col: string; id: string }> },
): SyncedData {
  const items = new Map(toSyncItems(current).map((it) => [`${it.col}\u0001${it.id}`, it]));
  for (const d of patch.del) items.delete(`${d.col}\u0001${d.id}`);
  for (const s of patch.set) items.set(`${s.col}\u0001${s.id}`, s);
  return fromSyncItems([...items.values()], current);
}

export function fromSyncItems(items: SyncItem[], current: SyncedData): SyncedData {
  const byCol = new Map<string, Map<string, unknown>>();
  for (const it of items) {
    if (!byCol.has(it.col)) byCol.set(it.col, new Map());
    byCol.get(it.col)!.set(it.id, it.value);
  }
  const col = (name: string) => byCol.get(name) ?? new Map<string, unknown>();
  const states = col('docstate');
  const docs = new Map<string, StudyDocument>();
  for (const [id, body] of col('documents')) {
    docs.set(id, { ...(body as StudyDocument), ...((states.get(id) as object) ?? {}), id } as StudyDocument);
  }
  const snap = current.snapshot;
  const next: AppDatabaseSnapshot = {
    ...snap,
    exportedAt: Date.now(),
    documents: ordered(snap.documents ?? [], docs, (d) => d.id),
  };
  for (const name of LIST_COLS) {
    const incoming = col(name) as Map<string, Record<string, unknown>>;
    (next as unknown as Record<string, unknown>)[name] = ordered(
      ((snap[name] as Array<Record<string, unknown>> | undefined) ?? []),
      incoming,
      (v) => idOf(name, v),
    );
  }
  const single = col('single');
  next.dailyGoal = (single.get('dailyGoal') as AppDatabaseSnapshot['dailyGoal']) ?? snap.dailyGoal;
  next.diagnostic = (single.get('diagnostic') as AppDatabaseSnapshot['diagnostic']) ?? null;
  return {
    snapshot: next,
    feedSettings: single.get('feedSettings') ?? current.feedSettings,
    feedSources: single.get('feedSources') ?? current.feedSources,
  };
}
