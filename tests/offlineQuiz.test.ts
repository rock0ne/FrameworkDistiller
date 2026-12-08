// 1.0.7: quiz questions picked from a book's own text, offline, for any book in the library.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildOfflineQuiz, termsInSentence } from '../src/lib/offlineQuiz.ts';
import type { StudyDocument } from '../src/types.ts';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

const SECTIONS: Array<[string, string]> = [
  ['Chapter 1', 'Asset Management. The SOC keeps an inventory of every endpoint before any alert tuning begins. Analysts use the CMDB to confirm which business owner is responsible for each server. Without an accurate inventory, the SIEM cannot tell a critical host from a test machine. A weekly reconciliation finds devices that were never enrolled in the EDR agent.'],
  ['Chapter 2', 'Detection Engineering. Every detection rule in the SIEM is written as code and stored in version control. Each rule maps to a MITRE ATT&CK technique so coverage gaps are visible to the team. Rules are tested against replayed telemetry for at least 14 days before they page anyone. Noisy rules are tuned with allow lists rather than switched off entirely.'],
  ['Chapter 3', 'Incident Response. When the EDR isolates a host, the analyst opens a ticket within 15 minutes and records the first evidence. Containment comes before eradication, and memory is captured before any reboot. The playbook names the Incident Commander who decides when to notify legal and the data owner. Every incident ends with a review that updates at least one detection rule.'],
  ['Chapter 4', 'Threat Intelligence. Indicators from the ISAC feed are enriched before they reach the SIEM watch lists. The team prefers behaviour over indicators because attackers rotate infrastructure within 48 hours. Intelligence reports are summarised for executives in plain language every Friday. Each report links to the ATT&CK techniques observed in recent incidents.'],
  ['Chapter 5', 'Vulnerability Management. Scanners run against every subnet each week and feed findings into the CMDB. Exploited flaws listed in the CISA KEV catalogue are patched within 7 days regardless of score. Compensating controls are recorded when a patch would break a production service. The backlog report shows owners which systems have stayed vulnerable for more than 30 days.'],
];

function book(sections = SECTIONS): StudyDocument {
  return {
    id: 'doc-soc',
    title: 'Running a Small SOC',
    shortCode: 'SOC',
    sections: sections.map(([refLabel, content], index) => ({ id: `s${index}`, index, title: content.split('.')[0], refLabel, content })),
  } as unknown as StudyDocument;
}

test('offline quiz: makes well-formed multiple-choice questions from the book itself', () => {
  const qs = buildOfflineQuiz(book(), { count: 8, now: 1 });
  assert.ok(qs.length >= 6, `expected at least 6 questions, got ${qs.length}`);
  for (const q of qs) {
    assert.equal(q.documentId, 'doc-soc');
    assert.equal(q.options.length, 4);
    assert.equal(new Set(q.options.map((o) => o.toLowerCase())).size, 4, `duplicate options in: ${q.question}`);
    assert.ok(q.correctIndex >= 0 && q.correctIndex < 4);
    assert.ok(SECTIONS.some(([ref]) => ref === q.sourceRef), `sourceRef ${q.sourceRef}`);
    const allText = SECTIONS.map(([, c]) => c).join(' ');
    assert.ok(allText.includes(q.schemaTakeaway), 'explanation sentence comes from the book');
    assert.match(q.explanation, /says: "/);
  }
  // A mix of question types.
  assert.ok(new Set(qs.map((q) => q.level)).size >= 2);
});

test('offline quiz: a fill-the-gap answer is the word that was removed, and it is not left in the question', () => {
  const qs = buildOfflineQuiz(book(), { count: 15, now: 1 }).filter((q) => q.question.startsWith('Fill the gap'));
  assert.ok(qs.length > 0);
  for (const q of qs) {
    const answer = q.options[q.correctIndex];
    const restored = q.question.replace(/^Fill the gap \([^)]*\): "/, '').replace(/"$/, '').replace('_____', answer);
    assert.equal(restored, q.schemaTakeaway, 'putting the answer back gives the book sentence');
  }
});

test('offline quiz: "which statement" has exactly one sentence that is in the book', () => {
  const qs = buildOfflineQuiz(book(), { count: 15, now: 1 }).filter((q) => q.question.startsWith('Which statement'));
  assert.ok(qs.length > 0);
  const allText = SECTIONS.map(([, c]) => c).join(' ');
  for (const q of qs) {
    const inBook = q.options.filter((o) => allText.includes(o));
    assert.equal(inBook.length, 1);
    assert.equal(q.options[q.correctIndex], inBook[0]);
  }
});

test('offline quiz: "which part" answers with the section the sentence came from', () => {
  const qs = buildOfflineQuiz(book(), { count: 15, now: 1 }).filter((q) => q.question.startsWith('Which part'));
  assert.ok(qs.length > 0);
  for (const q of qs) {
    const ref = q.options[q.correctIndex].split(' · ')[0];
    const section = SECTIONS.find(([r]) => r === ref);
    assert.ok(section && section[1].includes(q.schemaTakeaway));
  }
});

test('offline quiz: asking again gives new questions, never repeats', () => {
  const first = buildOfflineQuiz(book(), { count: 5, now: 1 });
  const second = buildOfflineQuiz(book(), { count: 5, existing: first, now: 2 });
  assert.ok(second.length > 0);
  for (const q of second) assert.ok(!first.some((f) => f.question === q.question));
  assert.equal(new Set(second.map((q) => q.id)).size, second.length);

  // Same seed both times, so only the "already asked" check can keep the first question out.
  const x = buildOfflineQuiz(book(), { count: 3, existing: [{ question: 'not a real question' }], now: 3 });
  const y = buildOfflineQuiz(book(), { count: 3, existing: [{ question: x[0].question }], now: 3 });
  assert.ok(!y.some((q) => q.question === x[0].question));
});

test('offline quiz: does not ask about a term its own short code or section name gives away', () => {
  const sections: Array<[string, string]> = SECTIONS.map(([r, c]) => [r, c]);
  sections[0] = ['Chapter 1', 'Asset Management. DETECT (DE) finds and analyzes possible attacks across networks, endpoints and identities every day.'];
  const qs = buildOfflineQuiz(book(sections), { count: 30, now: 1 });
  for (const q of qs) {
    if (q.question.startsWith('Which part')) continue;
    assert.ok(!(q.schemaTakeaway.includes('DETECT (DE)') && q.options[q.correctIndex].startsWith('DETECT')), q.question);
    const where = q.question.match(/what (.*) says\?$/)?.[1] ?? q.question;
    const answer = q.options[q.correctIndex];
    if (q.question.startsWith('Fill the gap')) assert.ok(!where.toLowerCase().includes(answer.toLowerCase()));
  }
});

test('offline quiz: never more questions than asked for', () => {
  for (const count of [1, 3, 5]) assert.ok(buildOfflineQuiz(book(), { count, now: 1 }).length <= count);
  assert.equal(buildOfflineQuiz(book(), { count: 3, now: 1 }).length, 3);
});

test('offline quiz: an empty or unreadable book gives no questions instead of junk', () => {
  assert.deepEqual(buildOfflineQuiz(book([]), { count: 5 }), []);
  const poor = book().sections.map((s) => ({ ...s, ocrPoor: true }));
  assert.deepEqual(buildOfflineQuiz({ ...book(), sections: poor } as StudyDocument, { count: 5 }), []);
});

test('offline quiz: key terms skip the tail of hyphenated names and roman numerals', () => {
  const terms = termsInSentence('In 0-RTT mode the client sends a PSK to Part IV of the Security Operations Center.').map((t) => t.text);
  assert.ok(terms.includes('PSK'));
  assert.ok(!terms.includes('RTT'));
  assert.ok(!terms.includes('IV'));
  assert.ok(terms.includes('Security Operations Center'));
});

test('offline quiz is wired in: offline imports get questions and the quiz page has the offline button', () => {
  assert.match(read('src/lib/localExtract.ts'), /quizzes: buildOfflineQuiz\(document/);
  const view = read('src/components/QuizView.tsx');
  assert.match(view, /\+5 from the book \(offline\)/);
  assert.match(view, /if \(!isOnline\) \{\s*handleGenerateOffline\(\);/);
  assert.match(view, /Used the book's own text instead/);
});
