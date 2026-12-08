// Public edition (free download): everything stays on this device. No sign-in and no cloud sync.
import type { AppDatabaseSnapshot } from './types';

export const EDITION = 'public' as const;

export function SyncSettings(): null {
  return null;
}

export function useCloudSync(_opts: {
  hydrated: boolean;
  snapshot: () => AppDatabaseSnapshot | null;
  apply: (snapshot: AppDatabaseSnapshot) => void;
  changeToken: unknown;
}) {
  return { syncNow: async () => null };
}

export const EDITION_FAQ: ReadonlyArray<{ q: string; a: string }> = [];
