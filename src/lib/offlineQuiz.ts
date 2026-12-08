// Offline quiz questions from a book's own text (1.0.7). No AI and no network: the app reads
// the book's sections, picks sentences that carry a key term (an acronym, a named thing, a
// number, or a word the book keeps using), and builds multiple-choice questions from them.
// Wrong options are other terms from the same book, so they look plausible. Works on any
// document already in the library, and again for "+5 more" without repeating questions.
import type { QuizQuestion, StudyDocument } from '../types';
import { splitRealSentences } from './localExtract';

type TermKind = 'acronym' | 'phrase' | 'number' | 'word';

interface Term {
  text: string;
  kind: TermKind;
  count: number;
}

interface Candidate {
  sentence: string;
  sectionIdx: number;
  term: Term;
}

const STOP = new Set(
  `about above after again against all also although always among another any anyone are aren't
  because been before being below between both but cannot could did does doing done down during each
  either else enough even every first following from further given have having here however include
  includes including into itself just known later least less like made make makes making many might more
  most much must need needs never next often only other others otherwise over own part per perhaps
  rather really same section several should shown since some something still such than that their them
  then there these they thing things this those though through thus together under until upon used uses
  using very want well were what whatever when where whether which while whose will with within without
  would your chapter figure table page example examples following important however therefore another
  should`.split(/\s+/),
);

const ROMAN = /^(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)$/;

/** Small seeded random generator, so the same book and count give the same quiz. */
function rng(seedText: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) h = Math.imul(h ^ seedText.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

function shuffle<T>(arr: T[], rand: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Key terms in one sentence, by kind. Exported for tests. */
export function termsInSentence(sentence: string): Array<{ text: string; kind: TermKind }> {
  const out: Array<{ text: string; kind: TermKind }> = [];
  // Not the tail of a hyphenated name such as "0-RTT" (blanking "RTT" alone would give it away).
  for (const m of sentence.matchAll(/(?<![\w-])[A-Z][A-Z0-9&-]{1,7}s?\b/g)) {
    if (!ROMAN.test(m[0])) out.push({ text: m[0], kind: 'acronym' });
  }
  // Two to four capitalised words, not counting the sentence's first word.
  for (const m of sentence.matchAll(/(?<=\S\s)(?:[A-Z][a-z]+(?:\s+(?:of|and|for|the|de)\s+|\s+)){1,3}[A-Z][a-z]+\b/g)) {
    out.push({ text: m[0].trim(), kind: 'phrase' });
  }
  for (const m of sentence.matchAll(/\b\d+(?:[.,]\d+)?(?:\s?(?:%|percent|days|hours|minutes|seconds|years|months|bits|bytes|KB|MB|GB))?(?=[\s.,;:)]|$)/g)) {
    const n = Number(m[0].replace(/[^\d.]/g, ''));
    if (n >= 2) out.push({ text: m[0].trim(), kind: 'number' });
  }
  for (const m of sentence.matchAll(/\b[a-z][a-z-]{6,}\b/g)) {
    if (!STOP.has(m[0])) out.push({ text: m[0], kind: 'word' });
  }
  return out;
}

const KIND_RANK: Record<TermKind, number> = { acronym: 3, phrase: 3, number: 2, word: 1 };

function goodSentence(s: string): boolean {
  if (s.length < 50 || s.length > 260) return false;
  if (s.split(/\s+/).length < 8) return false;
  if (!/^[A-Z"“‘(]/.test(s) || !/[.!?]["”’)]?$/.test(s)) return false;
  if (/https?:|www\.|@|\.{3}|…|\|/.test(s)) return false;
  const letters = s.replace(/[^A-Za-z]/g, '').length;
  return letters / s.length > 0.6;
}

function sectionLabel(doc: StudyDocument, idx: number): string {
  const s = doc.sections[idx];
  if (!s) return 'the book';
  const title = s.title.trim();
  return title && title !== s.refLabel ? `${s.refLabel} · ${title}` : s.refLabel;
}

function pickDistractors(answer: Term, pool: Term[], sentence: string, rand: () => number): string[] {
  const lowAns = answer.text.toLowerCase();
  const lowSentence = sentence.toLowerCase();
  const same = pool.filter((t) => {
    if (t.kind !== answer.kind) return false;
    const low = t.text.toLowerCase();
    return low !== lowAns && !low.includes(lowAns) && !lowAns.includes(low) && !lowSentence.includes(low);
  });
  // Closest in length first, with some randomness so repeated quizzes differ.
  const ranked = shuffle(same, rand).sort(
    (a, b) => Math.abs(a.text.length - answer.text.length) - Math.abs(b.text.length - answer.text.length),
  );
  const out: string[] = [];
  for (const t of ranked.slice(0, 12)) {
    if (out.length === 3) break;
    if (!out.some((o) => o.toLowerCase() === t.text.toLowerCase())) out.push(t.text);
  }
  return out;
}

/**
 * Builds up to `count` multiple-choice questions from `doc` without AI. Questions already in
 * `existing` (same wording) are skipped, so asking again gives new ones while the book has them.
 */
export function buildOfflineQuiz(
  doc: StudyDocument,
  opts: { count?: number; existing?: Array<Pick<QuizQuestion, 'question'>>; now?: number } = {},
): QuizQuestion[] {
  const count = opts.count ?? 5;
  const now = opts.now ?? Date.now();
  const existing = new Set((opts.existing ?? []).map((q) => q.question));
  const rand = rng(`${doc.id}|${existing.size}`);

  // 1. Sentences per section, and how often each term appears across the whole book.
  const perSection: string[][] = doc.sections.map((s) =>
    s.ocrPoor ? [] : splitRealSentences(s.content).filter(goodSentence),
  );
  const stats = new Map<string, Term>();
  const totalSentences = perSection.reduce((n, l) => n + l.length, 0);
  for (const list of perSection) {
    for (const sentence of list) {
      const seen = new Set<string>();
      for (const t of termsInSentence(sentence)) {
        const key = `${t.kind}|${t.text.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const prev = stats.get(key);
        if (prev) prev.count++;
        else stats.set(key, { text: t.text, kind: t.kind, count: 1 });
      }
    }
  }
  const tooCommon = Math.max(6, totalSentences * 0.25);
  const pool = [...stats.values()].filter(
    (t) => t.count <= tooCommon && (t.kind !== 'word' || t.count >= 2),
  );
  const poolKeys = new Set(pool.map((t) => `${t.kind}|${t.text.toLowerCase()}`));

  // 2. For each sentence, the term worth asking about (named things and numbers first).
  const bySection: Candidate[][] = perSection.map((list, sectionIdx) => {
    const cands: Candidate[] = [];
    for (const sentence of list) {
      const terms = termsInSentence(sentence)
        .map((t) => stats.get(`${t.kind}|${t.text.toLowerCase()}`))
        .filter((t): t is Term => !!t && poolKeys.has(`${t.kind}|${t.text.toLowerCase()}`));
      if (!terms.length) continue;
      terms.sort((a, b) => KIND_RANK[b.kind] - KIND_RANK[a.kind] || b.count - a.count);
      cands.push({ sentence, sectionIdx, term: terms[0] });
    }
    return shuffle(cands, rand);
  });

  // 3. Take sentences across sections in turn, so the quiz covers the whole book.
  const ordered: Candidate[] = [];
  const queues = shuffle(bySection.filter((q) => q.length), rand);
  for (let round = 0; queues.some((q) => q.length > round); round++) {
    for (const q of queues) if (q[round]) ordered.push(q[round]);
  }

  const sectionsWithText = perSection.map((l, i) => (l.length ? i : -1)).filter((i) => i >= 0);
  const out: QuizQuestion[] = [];
  const usedSentences = new Set<string>();
  let kind = Math.floor(rand() * 3);

  const finish = (c: Candidate, question: string, correct: string, wrong: string[], level: QuizQuestion['level'], explanation: string) => {
    if (existing.has(question) || wrong.length < 3) return false;
    const options = shuffle([correct, ...wrong.slice(0, 3)], rand);
    out.push({
      id: `qz-off-${doc.id}-${now}-${out.length}`,
      documentId: doc.id,
      sourceRef: doc.sections[c.sectionIdx]?.refLabel ?? 'Section 1',
      level,
      question,
      options,
      correctIndex: options.indexOf(correct),
      explanation,
      schemaTakeaway: c.sentence,
    });
    existing.add(question);
    usedSentences.add(c.sentence);
    return true;
  };

  for (const c of ordered) {
    if (out.length >= count) break;
    if (usedSentences.has(c.sentence)) continue;
    const where = sectionLabel(doc, c.sectionIdx);
    const distractors = pickDistractors(c.term, pool, c.sentence, rand);
    const blankRe = new RegExp(`(^|[^A-Za-z0-9-])${escapeRe(c.term.text)}(?![A-Za-z0-9])`);
    const explanation = `${where} says: "${c.sentence}"`;
    // The answer would show anyway: the section name contains the term, or the term is
    // followed by its own short code, as in "DETECT (DE)". Only "which part" is asked then.
    const givenAway =
      where.toLowerCase().includes(c.term.text.toLowerCase()) ||
      new RegExp(`${escapeRe(c.term.text)}\\s*\\([A-Z][A-Za-z0-9.&-]{0,7}\\)`).test(c.sentence);

    for (let tries = 0; tries < 3; tries++, kind++) {
      const type = kind % 3;
      if (type !== 2 && givenAway) continue;
      if (type === 0) {
        // Fill the gap with the key term.
        if (!blankRe.test(c.sentence)) continue;
        const gapped = c.sentence.replace(blankRe, '$1_____');
        if (finish(c, `Fill the gap (${doc.sections[c.sectionIdx]?.refLabel ?? 'the book'}): "${gapped}"`, c.term.text, distractors, 'isolated', explanation)) break;
      } else if (type === 1) {
        // Which statement matches the book? Wrong ones swap the key term for another one.
        if (!blankRe.test(c.sentence)) continue;
        const wrong = distractors.map((d) => c.sentence.replace(blankRe, `$1${d}`));
        if (finish(c, `Which statement matches what ${where} says?`, c.sentence, wrong, 'integrated', explanation)) break;
      } else {
        // Where in the book is this covered?
        if (sectionsWithText.length < 4) continue;
        const others = shuffle(sectionsWithText.filter((i) => i !== c.sectionIdx), rand)
          .map((i) => sectionLabel(doc, i))
          .filter((l, i, a) => l !== where && a.indexOf(l) === i);
        if (finish(c, `Which part of "${doc.title}" says this: "${c.sentence}"`, where, others, 'scenario', explanation)) break;
      }
    }
    kind++;
  }
  return out;
}
