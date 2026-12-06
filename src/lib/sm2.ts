import type { Flashcard, RetrievalLevel } from '../types';

export type ReviewRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export interface SM2Preview {
  rating: ReviewRating;
  label: string;
  intervalLabel: string;
  nextDueAt: number;
}

/**
 * Pure SM-2 spaced repetition calculation with realistic short-term relearning steps.
 */
export function calculateSM2(
  card: Flashcard,
  rating: ReviewRating,
  now: number = Date.now()
): {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  dueAt: number;
  intervalLabel: string;
} {
  let ease = card.easeFactor || 2.5;
  let reps = card.repetitions || 0;
  let interval = card.intervalDays || 0;
  let lapses = card.lapses || 0;

  if (rating === 1) {
    // Again: reset reps, record lapse, review in 10 minutes
    reps = 0;
    lapses += 1;
    ease = Math.max(1.3, Number((ease - 0.2).toFixed(2)));
    interval = 0;
    return {
      easeFactor: ease,
      intervalDays: interval,
      repetitions: reps,
      lapses,
      dueAt: now + 10 * MINUTE_MS,
      intervalLabel: '10m',
    };
  }

  if (rating === 2) {
    // Hard
    ease = Math.max(1.3, Number((ease - 0.15).toFixed(2)));
    if (reps === 0) {
      interval = 0.5; // 12 hours
      reps = 1;
      return {
        easeFactor: ease,
        intervalDays: interval,
        repetitions: reps,
        lapses,
        dueAt: now + 12 * 60 * MINUTE_MS,
        intervalLabel: '12h',
      };
    }
    interval = Math.max(1, Math.round(interval * 1.2));
    reps += 1;
  } else if (rating === 3) {
    // Good
    if (reps === 0) {
      interval = 1;
    } else if (reps === 1) {
      interval = 4;
    } else {
      interval = Math.max(interval + 1, Math.round(interval * ease));
    }
    reps += 1;
  } else {
    // Easy
    ease = Math.min(3.2, Number((ease + 0.15).toFixed(2)));
    if (reps === 0) {
      interval = 3;
    } else if (reps === 1) {
      interval = 7;
    } else {
      interval = Math.max(interval + 2, Math.round(interval * ease * 1.3));
    }
    reps += 1;
  }

  return {
    easeFactor: ease,
    intervalDays: interval,
    repetitions: reps,
    lapses,
    dueAt: now + interval * DAY_MS,
    intervalLabel: formatIntervalDays(interval),
  };
}

export function formatIntervalDays(days: number): string {
  if (days <= 0) return '10m';
  if (days < 1) return `${Math.round(days * 24)}h`;
  if (days < 30) return `${days}d`;
  if (days < 365) return `${(days / 30).toFixed(1).replace(/\.0$/, '')}mo`;
  return `${(days / 365).toFixed(1).replace(/\.0$/, '')}y`;
}

export function getSM2Previews(card: Flashcard, now: number = Date.now()): SM2Preview[] {
  const ratings: Array<{ rating: ReviewRating; label: string }> = [
    { rating: 1, label: 'Again' },
    { rating: 2, label: 'Hard' },
    { rating: 3, label: 'Good' },
    { rating: 4, label: 'Easy' },
  ];
  return ratings.map(({ rating, label }) => {
    const res = calculateSM2(card, rating, now);
    return {
      rating,
      label,
      intervalLabel: res.intervalLabel,
      nextDueAt: res.dueAt,
    };
  });
}

/**
 * Estimates current memory stability (0-100%) using an exponential forgetting curve
 * grounded in SM-2 intervalDays and elapsed time since last review.
 */
export function estimateRetentionPercent(card: Flashcard, now: number = Date.now()): number {
  if (!card.lastReviewedAt || card.repetitions === 0) {
    return 0;
  }
  const elapsedDays = Math.max(0, (now - card.lastReviewedAt) / DAY_MS);
  const stability = Math.max(0.5, card.intervalDays * 1.25);
  const retention = Math.exp(-elapsedDays / (stability * 1.6));
  return Math.max(5, Math.min(100, Math.round(retention * 100)));
}

/**
 * Builds an interleaved study queue (Dimension 4: Interleaving) so consecutive cards
 * alternate across different documents and retrieval levels (isolated -> integrated -> scenario)
 * rather than clustering identical topics together.
 */
export function buildInterleavedQueue(
  cards: Flashcard[],
  options: {
    documentId?: string | 'all';
    level?: RetrievalLevel | 'all';
    dueOnly?: boolean;
    interleave?: boolean;
    now?: number;
  } = {}
): Flashcard[] {
  const now = options.now ?? Date.now();
  let filtered = cards.filter((c) => {
    if (options.documentId && options.documentId !== 'all' && c.documentId !== options.documentId) {
      return false;
    }
    if (options.level && options.level !== 'all' && c.level !== options.level) {
      return false;
    }
    if (options.dueOnly && c.dueAt > now) {
      return false;
    }
    return true;
  });

  // Sort by urgency first (overdue first, then new cards)
  filtered.sort((a, b) => a.dueAt - b.dueAt);

  if (!options.interleave || filtered.length <= 2) {
    return filtered;
  }

  // Round-robin interleave across document buckets while mixing retrieval levels
  const buckets = new Map<string, Flashcard[]>();
  for (const card of filtered) {
    const list = buckets.get(card.documentId) ?? [];
    list.push(card);
    buckets.set(card.documentId, list);
  }

  // Within each bucket, rotate retrieval levels so isolated/integrated/scenario alternate
  const levelOrder: Record<RetrievalLevel, number> = {
    integrated: 0,
    scenario: 1,
    isolated: 2,
  };
  for (const [docId, list] of buckets.entries()) {
    list.sort((a, b) => {
      const dueDiff = (a.dueAt <= now ? 0 : 1) - (b.dueAt <= now ? 0 : 1);
      if (dueDiff !== 0) return dueDiff;
      return levelOrder[a.level] - levelOrder[b.level];
    });
    buckets.set(docId, list);
  }

  const result: Flashcard[] = [];
  const keys = Array.from(buckets.keys());
  let remaining = filtered.length;
  let cursor = 0;

  while (remaining > 0) {
    const key = keys[cursor % keys.length];
    const bucket = buckets.get(key);
    if (bucket && bucket.length > 0) {
      const next = bucket.shift()!;
      result.push(next);
      remaining -= 1;
    }
    cursor += 1;
  }

  return result;
}
